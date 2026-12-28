package db

import (
	"path/filepath"
	"testing"

	"si-bvet/internal/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func TestDropLegacyBimtekMagangBillingColumns(t *testing.T) {
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "billing-migration.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := testDB.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := sqlDB.Close(); err != nil {
			t.Errorf("close migration test database: %v", err)
		}
	})
	if err := testDB.AutoMigrate(&models.BimtekMagangBilling{}, &models.Billing{}); err != nil {
		t.Fatal(err)
	}
	for _, column := range []string{"bank_name", "account_name", "account_number"} {
		if err := testDB.Exec("ALTER TABLE \"BimtekMagangBillings\" ADD COLUMN \"" + column + "\" TEXT NOT NULL DEFAULT ''").Error; err != nil {
			t.Fatal(err)
		}
	}

	if err := dropLegacyBimtekMagangBillingColumns(testDB); err != nil {
		t.Fatal(err)
	}
	if err := dropLegacyBimtekMagangBillingColumns(testDB); err != nil {
		t.Fatalf("migration should be safe to run more than once: %v", err)
	}
	for _, column := range []string{"bank_name", "account_name", "account_number"} {
		if testDB.Migrator().HasColumn("BimtekMagangBillings", column) {
			t.Errorf("legacy column %q remains", column)
		}
	}
	if !testDB.Migrator().HasColumn(models.BimtekMagangBilling{}.TableName(), "e_billing_code") {
		t.Error("e-billing code column was removed")
	}
	if !testDB.Migrator().HasColumn(models.Billing{}.TableName(), "ebilling_code") {
		t.Error("sample testing billing was changed")
	}
}

func TestBackfillSubmissionFeedbackLinks(t *testing.T) {
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "feedback-backfill.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := testDB.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := sqlDB.Close(); err != nil {
			t.Errorf("close backfill test database: %v", err)
		}
	})
	if err := testDB.AutoMigrate(&models.User{}, &models.Submission{}, &models.Feedback{}); err != nil {
		t.Fatal(err)
	}

	user := models.User{
		FullName:     "Budi",
		Email:        "Budi@Example.com",
		Phone:        "0812",
		PasswordHash: "hash",
		Role:         "customer",
	}
	if err := testDB.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	submission := models.Submission{
		UserID:        user.ID,
		NoTicket:      "TCK-backfill-1",
		TypeService:   "Aktif",
		PurposeOfTest: "diagnosis",
		ProcessStatus: "done",
	}
	if err := testDB.Create(&submission).Error; err != nil {
		t.Fatal(err)
	}
	feedback := models.Feedback{
		Fullname:    "Budi",
		Email:       "budi@example.com",
		TypeService: "Aktif",
	}
	if err := testDB.Create(&feedback).Error; err != nil {
		t.Fatal(err)
	}

	if err := backfillSubmissionFeedbackLinks(testDB); err != nil {
		t.Fatal(err)
	}
	if err := backfillSubmissionFeedbackLinks(testDB); err != nil {
		t.Fatalf("backfill should be safe to run more than once: %v", err)
	}

	var linked models.Feedback
	if err := testDB.First(&linked, feedback.ID).Error; err != nil {
		t.Fatal(err)
	}
	if linked.SubmissionID == nil || *linked.SubmissionID != submission.ID {
		t.Fatalf("expected feedback %d to link to submission %d, got %v", feedback.ID, submission.ID, linked.SubmissionID)
	}
}

func TestCleanupLegacyBimtekMagangPaymentData(t *testing.T) {
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "bimtek-magang-cleanup.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := testDB.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := sqlDB.Close(); err != nil {
			t.Errorf("close cleanup test database: %v", err)
		}
	})
	if err := testDB.AutoMigrate(&models.User{}, &models.BimtekMagangApplication{}); err != nil {
		t.Fatal(err)
	}

	user := models.User{
		FullName:     "Pemohon",
		Email:        "pemohon@example.com",
		Phone:        "0813",
		PasswordHash: "hash",
		Role:         "customer",
	}
	if err := testDB.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	legacyApplication := models.BimtekMagangApplication{
		UserID:      user.ID,
		RequestType: "magang",
		Topic:       "Pengajuan lama",
		Status:      "Menunggu Pembayaran",
		ReviewNote:  "Berkas lengkap. " + legacyBimtekMagangPaymentGuidance(),
	}
	activeApplication := models.BimtekMagangApplication{
		UserID:      user.ID,
		RequestType: "magang",
		Topic:       "Pengajuan aktif",
		Status:      "Berkas Terverifikasi",
		ReviewNote:  "Catatan biasa.",
	}
	if err := testDB.Create(&legacyApplication).Error; err != nil {
		t.Fatal(err)
	}
	if err := testDB.Create(&activeApplication).Error; err != nil {
		t.Fatal(err)
	}

	if err := cleanupLegacyBimtekMagangPaymentData(testDB); err != nil {
		t.Fatal(err)
	}
	if err := cleanupLegacyBimtekMagangPaymentData(testDB); err != nil {
		t.Fatalf("cleanup should be safe to run more than once: %v", err)
	}

	if err := testDB.First(&legacyApplication, legacyApplication.ID).Error; err != nil {
		t.Fatal(err)
	}
	if legacyApplication.Status != "Menunggu Verifikasi" {
		t.Fatalf("expected legacy status to be normalized, got %q", legacyApplication.Status)
	}
	if legacyApplication.ReviewNote != "Berkas lengkap." {
		t.Fatalf("expected legacy note to be cleaned, got %q", legacyApplication.ReviewNote)
	}

	if err := testDB.First(&activeApplication, activeApplication.ID).Error; err != nil {
		t.Fatal(err)
	}
	if activeApplication.Status != "Berkas Terverifikasi" || activeApplication.ReviewNote != "Catatan biasa." {
		t.Fatalf("expected unrelated application to remain unchanged, got status=%q note=%q", activeApplication.Status, activeApplication.ReviewNote)
	}
}
