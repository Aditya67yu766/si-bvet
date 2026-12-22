package repositories

import (
	"si-bvet/internal/db"
	"si-bvet/internal/models"
)

// paidSubmissionDeletableStatuses selaras dengan isVerifiedSubmissionStatus agar
// pengajuan yang tampil di menu pembersihan pasti memenuhi syarat hapus.
var paidSubmissionDeletableStatuses = []string{
	"approved", "awaiting_payment", "waiting_payment", "menunggu_pembayaran",
	"in_process", "processed", "diproses", "payment_rejected",
	"done", "completed", "selesai",
	"rejected", "ditolak",
}

// GetPaidSubmissionsPaginated mengambil pengajuan sampel yang pembayarannya
// sudah terverifikasi (status tagihan "paid") untuk kebutuhan pembersihan data
// oleh superadmin. Pengajuan tanpa tagihan atau dengan tagihan belum lunas
// tidak ikut ditampilkan.
func GetPaidSubmissionsPaginated(page, perPage int) ([]models.Submission, int64, error) {
	var total int64
	countQuery := db.DB.Model(&models.Submission{}).
		Joins(`JOIN "Billing" ON "Billing"."submission_id" = "Submission"."id"`).
		Where(`LOWER("Billing"."payment_status") = ?`, "paid").
		Where(`LOWER("Submission"."process_status") IN ?`, paidSubmissionDeletableStatuses)
	if err := countQuery.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var submissions []models.Submission
	offset := (page - 1) * perPage
	err := db.DB.
		Joins(`JOIN "Billing" ON "Billing"."submission_id" = "Submission"."id"`).
		Where(`LOWER("Billing"."payment_status") = ?`, "paid").
		Where(`LOWER("Submission"."process_status") IN ?`, paidSubmissionDeletableStatuses).
		Preload("User").Preload("User.Customer").Preload("Billing").
		Order(`"Submission"."id" DESC`).
		Limit(perPage).
		Offset(offset).
		Find(&submissions).Error

	return submissions, total, err
}
