package services

import (
	"si-bvet/internal/models"
	"si-bvet/internal/repositories"
)

func DeleteVerifiedSubmissionWithAudit(
	submissionID, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
) ([]string, error) {
	return repositories.DeleteVerifiedSubmissionWithAudit(
		submissionID, actorID, actorRole, reason, ipAddress, method, endpoint,
	)
}

// DeletePaidSubmissionWithAudit hanya boleh dipanggil untuk aktor superadmin
// dan hanya menghapus pengajuan yang pembayarannya sudah terverifikasi.
func DeletePaidSubmissionWithAudit(
	submissionID, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
) ([]string, error) {
	return repositories.DeletePaidSubmissionWithAudit(
		submissionID, actorID, actorRole, reason, ipAddress, method, endpoint,
	)
}

func GetPaidSubmissionsPaginated(page, perPage int) ([]models.Submission, int64, error) {
	return repositories.GetPaidSubmissionsPaginated(page, perPage)
}
