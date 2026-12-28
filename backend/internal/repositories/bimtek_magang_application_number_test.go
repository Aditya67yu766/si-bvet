package repositories

import (
	"path/filepath"
	"testing"

	"si-bvet/internal/db"
	"si-bvet/internal/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func TestCreateBimtekMagangApplicationReusesDeletedNumbers(t *testing.T) {
	previousDB := db.DB
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "bimtek-magang-number.db")), &gorm.Config{})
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
		&models.User{},
		&models.BimtekMagangApplication{},
		&models.BimtekMagangBilling{},
	); err != nil {
		t.Fatal(err)
	}
	customer := models.User{
		FullName:     "Customer Test",
		Email:        "customer-number@example.test",
		Phone:        "0800000000",
		PasswordHash: "test",
		Role:         "customer",
	}
	if err := testDB.Create(&customer).Error; err != nil {
		t.Fatal(err)
	}

	create := func(topic string) *models.BimtekMagangApplication {
		t.Helper()
		application := &models.BimtekMagangApplication{
			UserID:      customer.ID,
			RequestType: "bimtek",
			Topic:       topic,
			Status:      "Menunggu Verifikasi",
		}
		if err := CreateBimtekMagangApplication(application); err != nil {
			t.Fatalf("create application %q: %v", topic, err)
		}
		return application
	}

	first := create("Pertama")
	second := create("Kedua")
	third := create("Ketiga")
	if first.ApplicationNo != 1 || second.ApplicationNo != 2 || third.ApplicationNo != 3 {
		t.Fatalf("expected numbers 1,2,3, got %d,%d,%d", first.ApplicationNo, second.ApplicationNo, third.ApplicationNo)
	}

	if err := DeleteBimtekMagangApplication(second.ID); err != nil {
		t.Fatalf("delete second application: %v", err)
	}
	replacement := create("Pengganti")
	if replacement.ApplicationNo != 2 {
		t.Fatalf("expected deleted number 2 to be reused, got %d", replacement.ApplicationNo)
	}

	for _, application := range []*models.BimtekMagangApplication{first, third, replacement} {
		if err := DeleteBimtekMagangApplication(application.ID); err != nil {
			t.Fatalf("delete application #%d: %v", application.ApplicationNo, err)
		}
	}
	fresh := create("Baru")
	if fresh.ApplicationNo != 1 {
		t.Fatalf("expected numbering to restart at 1 after all applications are deleted, got %d", fresh.ApplicationNo)
	}
}
