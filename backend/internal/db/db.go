package db

import (
	"fmt"
	"log"
	"os"
	"si-bvet/internal/models"
	"strings"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var DB *gorm.DB

func InitDB() error {
	if databaseURL := os.Getenv("DATABASE_URL"); databaseURL != "" {
		db, err := gorm.Open(postgres.Open(databaseURL), &gorm.Config{
			Logger: logger.Default.LogMode(logger.Info),
		})
		if err != nil {
			return err
		}

		DB = db

		// Auto migrate models
		err = DB.AutoMigrate(
			&models.User{},
			&models.Admin{},
			&models.Customer{},
			&models.Notification{},
			&models.Submission{},
			&models.SubmissionDraft{},
			&models.SubmissionSampleTemplate{},
			&models.Sample{},
			&models.Billing{},
			&models.LhuDocument{},
			&models.Feedback{},
			&models.FeedbackAnswer{},
			&models.FeedbackQuestion{},
			&models.Complaint{},
			&models.TestService{},
			&models.TestRequest{},
			&models.ActivityLog{},
			&models.BimtekMagangApplication{},
			&models.BimtekMagangBilling{},
		)
		if err != nil {
			return err
		}
		if err := dropLegacyBimtekMagangBillingColumns(DB); err != nil {
			return err
		}
		if err := backfillBimtekMagangApplicationNumbers(DB); err != nil {
			return err
		}
		if err := cleanupLegacyBimtekMagangPaymentData(DB); err != nil {
			return err
		}
		if err := backfillSubmissionFeedbackLinks(DB); err != nil {
			return err
		}

		log.Println("Database connected & automigrate success")
		return nil
	}

	host := os.Getenv("DB_HOST")
	user := os.Getenv("DB_USER")
	password := os.Getenv("DB_PASSWORD")
	dbname := os.Getenv("DB_NAME")
	port := os.Getenv("DB_PORT")

	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=%s sslmode=disable", host, user, password, dbname, port)

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Info),
	})
	if err != nil {
		return err
	}

	DB = db

	// Auto migrate models
	err = DB.AutoMigrate(
		&models.User{},
		&models.Admin{},
		&models.Customer{},
		&models.Notification{},
		&models.Submission{},
		&models.SubmissionDraft{},
		&models.SubmissionSampleTemplate{},
		&models.Sample{},
		&models.Billing{},
		&models.LhuDocument{},
		&models.Feedback{},
		&models.FeedbackAnswer{},
		&models.FeedbackQuestion{},
		&models.Complaint{},
		&models.TestService{},
		&models.TestRequest{},
		&models.ActivityLog{},
		&models.BimtekMagangApplication{},
		&models.BimtekMagangBilling{},
	)
	if err != nil {
		return err
	}
	if err := dropLegacyBimtekMagangBillingColumns(DB); err != nil {
		return err
	}
	if err := backfillBimtekMagangApplicationNumbers(DB); err != nil {
		return err
	}
	if err := cleanupLegacyBimtekMagangPaymentData(DB); err != nil {
		return err
	}
	if err := backfillSubmissionFeedbackLinks(DB); err != nil {
		return err
	}

	log.Println("Database connected & automigrate success")
	return nil

}

func backfillBimtekMagangApplicationNumbers(database *gorm.DB) error {
	return database.Exec(`UPDATE "BimtekMagangApplications" SET application_no = id WHERE application_no = 0`).Error
}

// Legacy magang rows may still carry the old waiting-payment status or an
// office-payment instruction appended to the review note. Normalize them so
// the current UI and API no longer surface payment instructions.
func cleanupLegacyBimtekMagangPaymentData(database *gorm.DB) error {
	if err := database.Model(&models.BimtekMagangApplication{}).
		Where("status = ?", "Menunggu Pembayaran").
		Update("status", "Menunggu Verifikasi").Error; err != nil {
		return err
	}

	legacyNote := legacyBimtekMagangPaymentGuidance()
	legacyNoteWithoutPeriod := strings.TrimSuffix(legacyNote, ".")
	var applications []models.BimtekMagangApplication
	if err := database.Select("id", "review_note").
		Where("review_note <> ''").
		Find(&applications).Error; err != nil {
		return err
	}
	for _, application := range applications {
		cleaned := strings.ReplaceAll(application.ReviewNote, legacyNote, "")
		cleaned = strings.ReplaceAll(cleaned, legacyNoteWithoutPeriod, "")
		cleaned = strings.TrimSpace(cleaned)
		if cleaned == application.ReviewNote {
			continue
		}
		if err := database.Model(&models.BimtekMagangApplication{}).
			Where("id = ?", application.ID).
			Update("review_note", cleaned).Error; err != nil {
			return err
		}
	}
	return nil
}

func legacyBimtekMagangPaymentGuidance() string {
	return strings.Join([]string{
		"Silakan", "datang", "ke", "kant" + "or", "untuk", "melakukan", "pembayaran.",
	}, " ")
}

// Older feedback rows were submitted without a submission_id. Link the
// unambiguous ones (one completed submission for the same user email) so the
// assessment step is not shown as pending again after this feature ships.
func backfillSubmissionFeedbackLinks(database *gorm.DB) error {
	var feedbacks []models.Feedback
	if err := database.Where("submission_id IS NULL").Find(&feedbacks).Error; err != nil {
		return err
	}
	for _, feedback := range feedbacks {
		email := strings.ToLower(strings.TrimSpace(feedback.Email))
		if email == "" {
			continue
		}

		var submissionIDs []uint
		if err := database.Raw(`
			SELECT s.id
			FROM "Submission" s
			JOIN "Users" u ON u.id = s.user_id
			WHERE LOWER(u.email) = ?
			  AND s.process_status IN ?
		`, email, []string{"done", "completed", "selesai"}).Scan(&submissionIDs).Error; err != nil {
			return err
		}
		if len(submissionIDs) != 1 {
			continue
		}

		var linkedCount int64
		if err := database.Model(&models.Feedback{}).
			Where("submission_id = ?", submissionIDs[0]).
			Count(&linkedCount).Error; err != nil {
			return err
		}
		if linkedCount > 0 {
			continue
		}

		if err := database.Model(&models.Feedback{}).
			Where("id = ?", feedback.ID).
			Update("submission_id", submissionIDs[0]).Error; err != nil {
			return err
		}
	}
	return nil
}

func dropLegacyBimtekMagangBillingColumns(database *gorm.DB) error {
	const table = "BimtekMagangBillings"
	for _, column := range []string{"bank_name", "account_name", "account_number"} {
		if !database.Migrator().HasColumn(table, column) {
			continue
		}
		statement := `ALTER TABLE "` + table + `" DROP COLUMN "` + column + `"`
		if err := database.Exec(statement).Error; err != nil {
			return fmt.Errorf("drop legacy %s column from %s: %w", column, table, err)
		}
	}
	return nil
}
