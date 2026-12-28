package services

import (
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
