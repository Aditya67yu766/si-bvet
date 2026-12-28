package repositories

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"si-bvet/internal/db"
	"si-bvet/internal/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func TestDeleteVerifiedSubmissionWithAuditDeletesRelatedRecords(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)
	submission := createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "/uploads/submission-attachments/attachment.pdf")
	sample := models.Sample{SubmissionID: submission.ID, SampleCodeCust: "SAMPLE-1", TotalSample: 1}
	if err := testDB.Create(&sample).Error; err != nil {
		t.Fatal(err)
	}
	service := models.TestService{TestName: "Test", UnitLab: "Lab"}
	if err := testDB.Create(&service).Error; err != nil {
		t.Fatal(err)
	}
	if err := testDB.Create(&models.TestRequest{SampleID: sample.ID, TestServiceID: service.ID, PriceAtMoment: 100}).Error; err != nil {
		t.Fatal(err)
	}
	billing := models.Billing{
		SubmissionID:  submission.ID,
		PaymentStatus: "unpaid",
		ProofPayment:  "/uploads/billing-proofs/proof.png",
	}
	if err := testDB.Create(&billing).Error; err != nil {
		t.Fatal(err)
	}
	lhu := models.LhuDocument{SubmissionID: submission.ID, NoLhu: "LHU-1", FilePath: "/uploads/lhu/result.pdf"}
	if err := testDB.Create(&lhu).Error; err != nil {
		t.Fatal(err)
	}

	locations, err := DeleteVerifiedSubmissionWithAudit(
		submission.ID, admin.ID, admin.Role, "Data duplikat", "127.0.0.1", "DELETE", "/api/admin/submissions/:id",
	)
	if err != nil {
		t.Fatalf("delete verified submission: %v", err)
	}
	if len(locations) != 3 {
		t.Fatalf("expected 3 related file locations, got %v", locations)
	}

	for _, model := range []interface{}{
		&models.Submission{}, &models.Sample{}, &models.TestRequest{},
		&models.Billing{}, &models.LhuDocument{},
	} {
		var count int64
		if err := testDB.Model(model).Count(&count).Error; err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Errorf("expected %T records to be deleted, got %d", model, count)
		}
	}

	var audit models.ActivityLog
	if err := testDB.First(&audit).Error; err != nil {
		t.Fatalf("read audit log: %v", err)
	}
	if audit.ActorID == nil || *audit.ActorID != admin.ID ||
		!strings.Contains(audit.Activity, "TCK-delete") ||
		!strings.Contains(audit.Activity, "Alasan: Data duplikat") {
		t.Errorf("unexpected audit log: %+v", audit)
	}
}

func TestDeleteVerifiedSubmissionWithAuditAllowsRejectedSubmission(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)
	superadmin := createSubmissionDeleteSuperAdmin(t, testDB)

	for index, actor := range []models.User{admin, superadmin} {
		attachment := fmt.Sprintf("/uploads/submission-attachments/rejected-%d.pdf", index)
		submission := createSubmissionDeleteRecord(t, testDB, customer.ID, "rejected", attachment)
		sample := models.Sample{
			SubmissionID:   submission.ID,
			SampleCodeCust: fmt.Sprintf("REJECTED-%d", index),
			TotalSample:    1,
		}
		if err := testDB.Create(&sample).Error; err != nil {
			t.Fatal(err)
		}
		service := models.TestService{TestName: fmt.Sprintf("Rejected Test %d", index), UnitLab: "Lab"}
		if err := testDB.Create(&service).Error; err != nil {
			t.Fatal(err)
		}
		if err := testDB.Create(&models.TestRequest{
			SampleID: sample.ID, TestServiceID: service.ID, PriceAtMoment: 100,
		}).Error; err != nil {
			t.Fatal(err)
		}

		locations, err := DeleteVerifiedSubmissionWithAudit(
			submission.ID, actor.ID, actor.Role, "Bersihkan data ditolak",
			"127.0.0.1", "DELETE", "/api/admin/submissions/:id",
		)
		if err != nil {
			t.Fatalf("delete rejected submission by %s: %v", actor.Role, err)
		}
		if len(locations) != 1 || locations[0] != attachment {
			t.Fatalf("expected attachment location %q, got %v", attachment, locations)
		}

		var submissionCount int64
		if err := testDB.Model(&models.Submission{}).Where("id = ?", submission.ID).Count(&submissionCount).Error; err != nil {
			t.Fatal(err)
		}
		if submissionCount != 0 {
			t.Fatalf("rejected submission %d should be deleted (actor=%s)", submission.ID, actor.Role)
		}
		var sampleCount int64
		if err := testDB.Model(&models.Sample{}).Where("submission_id = ?", submission.ID).Count(&sampleCount).Error; err != nil {
			t.Fatal(err)
		}
		if sampleCount != 0 {
			t.Fatalf("samples for rejected submission %d should be deleted", submission.ID)
		}
	}
}

func TestDeleteVerifiedSubmissionWithAuditRejectsUnverifiedAndPaid(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)

	for index, status := range []string{"pending_verification", "pending", "draft"} {
		submission := createSubmissionDeleteRecord(t, testDB, customer.ID, status, "")
		_, err := DeleteVerifiedSubmissionWithAudit(
			submission.ID, admin.ID, admin.Role, "Test", "", "DELETE", "/api/admin/submissions/:id",
		)
		if !errors.Is(err, ErrSubmissionNotVerified) {
			t.Errorf("case %d status %q: expected unverified status error, got %v", index, status, err)
		}
	}

	paidNonCompleted := createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "")
	if err := testDB.Create(&models.Billing{SubmissionID: paidNonCompleted.ID, PaymentStatus: "paid"}).Error; err != nil {
		t.Fatal(err)
	}
	_, err := DeleteVerifiedSubmissionWithAudit(
		paidNonCompleted.ID, admin.ID, admin.Role, "Test", "", "DELETE", "/api/admin/submissions/:id",
	)
	if !errors.Is(err, ErrSubmissionHasPaidBilling) {
		t.Fatalf("expected paid billing error for non-completed submission, got %v", err)
	}

	var count int64
	if err := testDB.Model(&models.Submission{}).Where("id = ?", paidNonCompleted.ID).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatal("paid non-completed submission was unexpectedly deleted")
	}
}

func TestDeleteVerifiedSubmissionWithAuditAllowsCompletedPaidSubmission(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)

	for _, status := range []string{"done", "completed", "selesai"} {
		submission := createSubmissionDeleteRecord(t, testDB, customer.ID, status, "")
		submission.NoTicket = fmt.Sprintf("TCK-completed-%s", status)
		if err := testDB.Model(&submission).Update("no_ticket", submission.NoTicket).Error; err != nil {
			t.Fatal(err)
		}
		if err := testDB.Create(&models.Billing{
			SubmissionID:  submission.ID,
			PaymentStatus: "paid",
			TotalAmount:   250000,
		}).Error; err != nil {
			t.Fatal(err)
		}

		locations, err := DeleteVerifiedSubmissionWithAudit(
			submission.ID, admin.ID, admin.Role, "Pembersihan data selesai", "127.0.0.1", "DELETE", "/api/admin/submissions/:id",
		)
		if err != nil {
			t.Fatalf("delete completed paid submission with status %q: %v", status, err)
		}
		if len(locations) != 0 {
			t.Fatalf("expected no file locations, got %v", locations)
		}

		var submissionCount, billingCount int64
		if err := testDB.Model(&models.Submission{}).Where("id = ?", submission.ID).Count(&submissionCount).Error; err != nil {
			t.Fatal(err)
		}
		if err := testDB.Model(&models.Billing{}).Where("submission_id = ?", submission.ID).Count(&billingCount).Error; err != nil {
			t.Fatal(err)
		}
		if submissionCount != 0 || billingCount != 0 {
			t.Fatalf("completed submission %q was not fully deleted (submission=%d, billing=%d)", status, submissionCount, billingCount)
		}

		var audit models.ActivityLog
		if err := testDB.Where("activity LIKE ?", "%"+submission.NoTicket+"%").First(&audit).Error; err != nil {
			t.Fatalf("read audit log for status %q: %v", status, err)
		}
		if !strings.Contains(audit.Activity, "status_tagihan=paid") ||
			!strings.Contains(audit.Activity, "nominal_tagihan=250000.00") {
			t.Errorf("audit log for completed paid submission does not record billing: %+v", audit)
		}
	}
}

func TestDeleteVerifiedSubmissionWithAuditRejectsUnauthorizedAndSharedFiles(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)
	unauthorized := models.User{
		FullName: "Other Customer", Email: "other-customer@example.test",
		Phone: "0800000003", PasswordHash: "hash", Role: "customer", IsActive: true,
	}
	if err := testDB.Create(&unauthorized).Error; err != nil {
		t.Fatal(err)
	}

	submission := createSubmissionDeleteRecord(t, testDB, customer.ID, "approved", "/uploads/submission-attachments/shared.pdf")
	_, err := DeleteVerifiedSubmissionWithAudit(
		submission.ID, unauthorized.ID, unauthorized.Role, "Test", "", "DELETE", "/api/admin/submissions/:id",
	)
	if !errors.Is(err, ErrSubmissionDeleteActorDenied) {
		t.Fatalf("expected unauthorized actor error, got %v", err)
	}

	createSubmissionDeleteRecord(t, testDB, unauthorized.ID, "approved", "/uploads/submission-attachments/shared.pdf")
	_, err = DeleteVerifiedSubmissionWithAudit(
		submission.ID, admin.ID, admin.Role, "Test", "", "DELETE", "/api/admin/submissions/:id",
	)
	if !errors.Is(err, ErrSubmissionFilesShared) {
		t.Fatalf("expected shared file error, got %v", err)
	}
	var count int64
	if err := testDB.Model(&models.Submission{}).Where("attachment_doc = ?", submission.AttachmentDoc).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("expected both submissions to remain, got %d", count)
	}
}

func setupSubmissionDeleteDB(t *testing.T) *gorm.DB {
	t.Helper()
	previousDB := db.DB
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), fmt.Sprintf("submission-delete-%d.db", time.Now().UnixNano()))), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	db.DB = testDB
	t.Cleanup(func() {
		db.DB = previousDB
		sqlDB, err := testDB.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})
	if err := testDB.AutoMigrate(
		&models.User{}, &models.Customer{}, &models.Submission{}, &models.Sample{}, &models.TestService{},
		&models.TestRequest{}, &models.Billing{}, &models.LhuDocument{}, &models.ActivityLog{},
	); err != nil {
		t.Fatal(err)
	}
	return testDB
}

func createSubmissionDeleteUsers(t *testing.T, testDB *gorm.DB) (models.User, models.User) {
	t.Helper()
	customer := models.User{
		FullName: "Customer", Email: "customer-delete@example.test",
		Phone: "0800000001", PasswordHash: "hash", Role: "customer", IsActive: true,
	}
	admin := models.User{
		FullName: "Admin", Email: "admin-delete@example.test",
		Phone: "0800000002", PasswordHash: "hash", Role: "admin", IsActive: true,
	}
	if err := testDB.Create(&customer).Error; err != nil {
		t.Fatal(err)
	}
	if err := testDB.Create(&admin).Error; err != nil {
		t.Fatal(err)
	}
	return customer, admin
}

func createSubmissionDeleteRecord(t *testing.T, testDB *gorm.DB, userID uint, status, attachment string) models.Submission {
	t.Helper()
	submission := models.Submission{
		UserID: userID, NoTicket: fmt.Sprintf("TCK-delete-%d", time.Now().UnixNano()),
		TypeService: "Test", PurposeOfTest: "Test", SamplesCount: 1,
		ProcessStatus: status, AttachmentDoc: attachment,
	}
	if err := testDB.Create(&submission).Error; err != nil {
		t.Fatal(err)
	}
	return submission
}

func createSubmissionDeleteSuperAdmin(t *testing.T, testDB *gorm.DB) models.User {
	t.Helper()
	superadmin := models.User{
		FullName: "Superadmin", Email: "superadmin-delete@example.test",
		Phone: "0800000004", PasswordHash: "hash", Role: "superadmin", IsActive: true,
	}
	if err := testDB.Create(&superadmin).Error; err != nil {
		t.Fatal(err)
	}
	return superadmin
}
