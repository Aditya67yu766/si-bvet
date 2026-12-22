package repositories

import (
	"errors"
	"strings"

	"si-bvet/internal/db"
	"si-bvet/internal/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrComplaintNotReadyForDeletion = errors.New("complaint has not been answered and rated")

func CreateComplaint(complaint *models.Complaint) error {
	return db.DB.Create(complaint).Error
}

func GetAllComplaint() ([]models.Complaint, error) {
	var complaints []models.Complaint
	err := db.DB.Order("id desc").Find(&complaints).Error
	return complaints, err
}

func GetComplaintsByUserID(userID uint) ([]models.Complaint, error) {
	var complaints []models.Complaint
	err := db.DB.Where("user_id = ?", userID).Order("id desc").Find(&complaints).Error
	return complaints, err
}

func UpdateComplaintResponse(id uint, response string) error {
	result := db.DB.Model(&models.Complaint{}).
		Where("id = ?", id).
		Updates(map[string]interface{}{
			"admin_response": response,
			"status":         "responded",
		})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func UpdateComplaintSatisfaction(id, userID uint, satisfaction string) error {
	result := db.DB.Model(&models.Complaint{}).
		Where("id = ? AND user_id = ? AND admin_response IS NOT NULL AND admin_response <> '' AND (customer_satisfaction IS NULL OR customer_satisfaction = '')", id, userID).
		Update("customer_satisfaction", satisfaction)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func DeleteComplaint(id uint) (string, error) {
	var attachmentPath string
	err := db.DB.Transaction(func(tx *gorm.DB) error {
		var complaint models.Complaint
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&complaint, id).Error; err != nil {
			return err
		}
		if strings.TrimSpace(complaint.AdminResponse) == "" ||
			(complaint.CustomerSatisfaction != "puas" && complaint.CustomerSatisfaction != "tidak_puas") {
			return ErrComplaintNotReadyForDeletion
		}
		if err := tx.Delete(&complaint).Error; err != nil {
			return err
		}
		attachmentPath = complaint.AttachmentPath
		return nil
	})
	return attachmentPath, err
}

func GetComplaintByID(id uint) (*models.Complaint, error) {
	var complaint models.Complaint
	err := db.DB.First(&complaint, id).Error
	if err != nil {
		return nil, err
	}
	return &complaint, nil
}
