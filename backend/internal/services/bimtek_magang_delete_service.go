package services

import (
	"errors"

	"si-bvet/internal/repositories"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

var ErrAdminReauthenticationFailed = errors.New("admin reauthentication failed")
var ErrAdminReauthenticationUnavailable = errors.New("admin session is no longer authorized")
var ErrBimtekMagangDeleteReauthenticationFailed = ErrAdminReauthenticationFailed

func ReauthenticateAdminAction(userID uint, claimedRole, password string) error {
	if password == "" {
		return ErrAdminReauthenticationFailed
	}
	if claimedRole != "admin" && claimedRole != "superadmin" {
		return ErrAdminReauthenticationUnavailable
	}

	user, err := repositories.GetUserByID(userID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrAdminReauthenticationUnavailable
	}
	if err != nil {
		return err
	}
	if user.Role != claimedRole || !user.IsActive {
		return ErrAdminReauthenticationUnavailable
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password)); err != nil {
		return ErrAdminReauthenticationFailed
	}
	return nil
}

func ReauthenticateBimtekMagangDeletion(userID uint, claimedRole, password string) error {
	return ReauthenticateAdminAction(userID, claimedRole, password)
}

func DeleteBimtekMagangApplicationWithAudit(
	applicationID, actorID uint,
	actorRole, reason, ipAddress, method, endpoint string,
) ([]string, error) {
	return repositories.DeleteBimtekMagangApplicationWithAudit(
		applicationID, actorID, actorRole, reason, ipAddress, method, endpoint,
	)
}
