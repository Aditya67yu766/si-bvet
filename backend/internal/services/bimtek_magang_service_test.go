package services

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"si-bvet/internal/db"
	"si-bvet/internal/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func TestReviewBimtekMagangApplicationRequiresNoteWhenNotVerified(t *testing.T) {
	err := ReviewBimtekMagangApplication(1, false, "")
	if err == nil {
		t.Fatal("expected a note to be required when an application is not verified")
	}
}

func TestReviewBimtekMagangApplicationKeepsReviewNoteAsIs(t *testing.T) {
	previousDB := db.DB
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "bimtek-magang-review-service.db")), &gorm.Config{})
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
	if err := testDB.AutoMigrate(&models.User{}, &models.BimtekMagangApplication{}); err != nil {
		t.Fatal(err)
	}

	user := models.User{
		FullName:     "Pemohon",
		Email:        "pemohon-review@example.test",
		Phone:        "0814",
		PasswordHash: "hash",
		Role:         "customer",
	}
	if err := testDB.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	application := models.BimtekMagangApplication{
		UserID:      user.ID,
		RequestType: "magang",
		Topic:       "Pengajuan",
		Status:      "Menunggu Verifikasi",
	}
	if err := testDB.Create(&application).Error; err != nil {
		t.Fatal(err)
	}

	const note = "  Berkas lengkap dan memenuhi persyaratan.  "
	if err := ReviewBimtekMagangApplication(application.ID, true, note); err != nil {
		t.Fatalf("review application: %v", err)
	}
	if err := testDB.First(&application, application.ID).Error; err != nil {
		t.Fatal(err)
	}
	if application.Status != "Berkas Terverifikasi" {
		t.Fatalf("expected verified status, got %q", application.Status)
	}
	if want := strings.TrimSpace(note); application.ReviewNote != want {
		t.Fatalf("expected review note %q, got %q", want, application.ReviewNote)
	}
}

func TestBimtekMagangTariffTiers(t *testing.T) {
	tests := []struct {
		days  int
		price int64
		valid bool
	}{
		{days: 1, price: 200000, valid: true},
		{days: 7, price: 200000, valid: true},
		{days: 8, price: 300000, valid: true},
		{days: 14, price: 300000, valid: true},
		{days: 15, price: 500000, valid: true},
		{days: 30, price: 500000, valid: true},
		{days: 31, price: 1000000, valid: true},
		{days: 90, price: 1000000, valid: true},
		{days: 0, valid: false},
		{days: 91, valid: false},
	}
	for _, test := range tests {
		price, err := BimtekMagangTariff(test.days)
		if test.valid && (err != nil || price != test.price) {
			t.Errorf("%d days: expected tariff %d, got %d (%v)", test.days, test.price, price, err)
		}
		if !test.valid && err == nil {
			t.Errorf("%d days: expected unsupported duration", test.days)
		}
	}
}

func TestBimtekMagangDurationDaysExcludesWeekendsAndHolidays(t *testing.T) {
	start, err := time.Parse("2006-01-02", "2026-03-16")
	if err != nil {
		t.Fatal(err)
	}
	end, err := time.Parse("2006-01-02", "2026-03-24")
	if err != nil {
		t.Fatal(err)
	}
	if got := BimtekMagangDurationDays(start, end); got != 2 {
		t.Fatalf("expected 2 working days after weekends and holidays, got %d", got)
	}
}

func TestBimtekMagangApplicationEstimateFields(t *testing.T) {
	start, err := time.Parse("2006-01-02", "2026-03-16")
	if err != nil {
		t.Fatal(err)
	}
	end, err := time.Parse("2006-01-02", "2026-03-24")
	if err != nil {
		t.Fatal(err)
	}
	application := models.BimtekMagangApplication{
		RequestType: "magang",
		StartDate:   &start,
		EndDate:     &end,
	}

	setBimtekMagangApplicationEstimate(&application)

	if application.DurationDays == nil || *application.DurationDays != 2 {
		t.Fatalf("expected 2 estimated working days, got %v", application.DurationDays)
	}
	if application.EstimatedAmount == nil || *application.EstimatedAmount != 200000 {
		t.Fatalf("expected estimated tariff Rp200000, got %v", application.EstimatedAmount)
	}
}
