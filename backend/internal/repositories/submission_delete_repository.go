package repositories

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"si-bvet/internal/db"
	"si-bvet/internal/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrSubmissionNotVerified          = errors.New("submission has not been verified")
	ErrSubmissionHasPaidBilling       = errors.New("submission has a paid billing")
	ErrSubmissionPaymentNotVerified   = errors.New("submission payment has not been verified")
	ErrSubmissionFilesShared          = errors.New("submission files are referenced by other records")
	ErrSubmissionDeleteActorDenied    = errors.New("actor is not authorized to delete submissions")
	ErrSubmissionDeleteSuperAdminOnly = errors.New("only superadmin can delete paid submissions")
)

type submissionDeletePolicy struct {
	allowedRoles map[string]struct{}
	requirePaid  bool
	allowPaid    bool
	auditLabel   string
}

func DeleteVerifiedSubmissionWithAudit(
	id, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
) ([]string, error) {
	return deleteSubmissionWithAudit(
		id, actorID, actorRole, reason, ipAddress, method, endpoint,
		submissionDeletePolicy{
			allowedRoles: map[string]struct{}{"admin": {}, "superadmin": {}},
			allowPaid:    false,
			auditLabel:   "Penghapusan permanen pengajuan sampel",
		},
	)
}

// DeletePaidSubmissionWithAudit menghapus pengajuan sampel yang pembayarannya
// sudah terverifikasi. Kebijakan ini hanya berlaku untuk superadmin dan tetap
// mencatat jejak audit lengkap sebelum data keuangan dihapus.
func DeletePaidSubmissionWithAudit(
	id, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
) ([]string, error) {
	return deleteSubmissionWithAudit(
		id, actorID, actorRole, reason, ipAddress, method, endpoint,
		submissionDeletePolicy{
			allowedRoles: map[string]struct{}{"superadmin": {}},
			requirePaid:  true,
			allowPaid:    true,
			auditLabel:   "Penghapusan permanen pengajuan sampel dengan pembayaran terverifikasi",
		},
	)
}

func deleteSubmissionWithAudit(
	id, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
	policy submissionDeletePolicy,
) ([]string, error) {
	var fileLocations []string
	err := db.DB.Transaction(func(tx *gorm.DB) error {
		var submission models.Submission
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&submission, id).Error; err != nil {
			return err
		}
		if !isVerifiedSubmissionStatus(submission.ProcessStatus) {
			return ErrSubmissionNotVerified
		}

		var actor models.User
		if err := tx.First(&actor, actorID).Error; err != nil {
			return err
		}
		if actor.Role != actorRole || !actor.IsActive {
			return ErrSubmissionDeleteActorDenied
		}
		if _, allowed := policy.allowedRoles[strings.TrimSpace(actorRole)]; !allowed {
			if policy.requirePaid {
				return ErrSubmissionDeleteSuperAdminOnly
			}
			return ErrSubmissionDeleteActorDenied
		}

		var billing models.Billing
		billingErr := tx.Where("submission_id = ?", id).First(&billing).Error
		if billingErr != nil && !errors.Is(billingErr, gorm.ErrRecordNotFound) {
			return billingErr
		}
		billingPaid := billingErr == nil && strings.EqualFold(strings.TrimSpace(billing.PaymentStatus), "paid")
		if policy.requirePaid && !billingPaid {
			return ErrSubmissionPaymentNotVerified
		}
		if !policy.allowPaid && billingPaid {
			return ErrSubmissionHasPaidBilling
		}

		var lhu models.LhuDocument
		lhuErr := tx.Where("submission_id = ?", id).First(&lhu).Error
		if lhuErr != nil && !errors.Is(lhuErr, gorm.ErrRecordNotFound) {
			return lhuErr
		}

		fileLocations = uniqueSubmissionFileLocations(submission, billing, billingErr == nil, lhu, lhuErr == nil)
		if err := ensureSubmissionFilesAreUnshared(tx, id, fileLocations); err != nil {
			return err
		}

		if err := DeleteTestRequestsBySubmissionIDTx(tx, id); err != nil {
			return err
		}
		if err := DeleteSamplesBySubmissionIDTx(tx, id); err != nil {
			return err
		}
		if billingErr == nil {
			if err := tx.Delete(&billing).Error; err != nil {
				return err
			}
		}
		if lhuErr == nil {
			if err := tx.Delete(&lhu).Error; err != nil {
				return err
			}
		}

		result := tx.Delete(&submission)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}

		billingStatus := "none"
		billingAmount := float64(0)
		if billingErr == nil {
			billingStatus = billing.PaymentStatus
			billingAmount = billing.TotalAmount
		}
		activity := fmt.Sprintf(
			"%s #%d (tiket=%s, pelanggan_id=%d, status=%s, jumlah_sampel=%d, status_tagihan=%s, nominal_tagihan=%.2f). Alasan: %s",
			policy.auditLabel, submission.ID, submission.NoTicket, submission.UserID, submission.ProcessStatus,
			submission.SamplesCount, billingStatus, billingAmount, strings.Join(strings.Fields(reason), " "),
		)
		actorName := strings.TrimSpace(actor.FullName)
		if actorName == "" {
			actorName = actor.Email
		}
		return tx.Create(&models.ActivityLog{
			Timestamp: time.Now(),
			Actor:     actorName,
			ActorID:   &actor.ID,
			Role:      actor.Role,
			Activity:  activity,
			IPAddress: ipAddress,
			Method:    method,
			Endpoint:  endpoint,
		}).Error
	})
	if err != nil {
		return nil, err
	}
	return fileLocations, nil
}

func isVerifiedSubmissionStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "approved", "awaiting_payment", "waiting_payment", "menunggu_pembayaran",
		"in_process", "processed", "diproses", "payment_rejected",
		"done", "completed", "selesai",
		"rejected", "ditolak":
		return true
	default:
		return false
	}
}

func uniqueSubmissionFileLocations(
	submission models.Submission,
	billing models.Billing,
	hasBilling bool,
	lhu models.LhuDocument,
	hasLHU bool,
) []string {
	locations := make([]string, 0, 4)
	seen := make(map[string]struct{}, 4)
	add := func(location string) {
		location = strings.TrimSpace(location)
		if location == "" {
			return
		}
		if _, exists := seen[location]; exists {
			return
		}
		seen[location] = struct{}{}
		locations = append(locations, location)
	}
	add(submission.AttachmentDoc)
	if hasBilling {
		add(billing.InvoiceDoc)
		add(billing.ProofPayment)
	}
	if hasLHU {
		add(lhu.FilePath)
	}
	return locations
}

func ensureSubmissionFilesAreUnshared(tx *gorm.DB, submissionID uint, locations []string) error {
	if len(locations) == 0 {
		return nil
	}

	var shared int64
	queries := []func() error{
		func() error {
			return tx.Model(&models.Submission{}).
				Where("id <> ? AND attachment_doc IN ?", submissionID, locations).
				Count(&shared).Error
		},
		func() error {
			return tx.Model(&models.Billing{}).
				Where("submission_id <> ? AND (invoice_doc IN ? OR proof_payment IN ?)", submissionID, locations, locations).
				Count(&shared).Error
		},
		func() error {
			return tx.Model(&models.LhuDocument{}).
				Where("submission_id <> ? AND file_path IN ?", submissionID, locations).
				Count(&shared).Error
		},
	}
	for _, query := range queries {
		if err := query(); err != nil {
			return err
		}
		if shared > 0 {
			return ErrSubmissionFilesShared
		}
	}
	return nil
}
