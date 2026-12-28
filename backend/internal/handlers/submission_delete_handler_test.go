package handlers_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"si-bvet/internal/db"
	"si-bvet/internal/handlers"
	"si-bvet/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

func TestDeleteVerifiedSubmissionPasswordErrorsDoNotLogOut(t *testing.T) {
	previousDB := db.DB
	testDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "submission-delete-password.db")), &gorm.Config{})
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
	if err := testDB.AutoMigrate(&models.User{}); err != nil {
		t.Fatal(err)
	}

	password := "correct-admin-password"
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	admin := models.User{
		FullName: "Admin", Email: "submission-delete-handler@example.test",
		Phone: "0800000010", PasswordHash: string(hash), Role: "admin", IsActive: true,
	}
	if err := testDB.Create(&admin).Error; err != nil {
		t.Fatal(err)
	}

	previousMode := gin.Mode()
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() { gin.SetMode(previousMode) })
	router := gin.New()
	router.DELETE("/submissions/:id", func(c *gin.Context) {
		c.Set("user_id", admin.ID)
		c.Set("role", admin.Role)
		c.Next()
	}, handlers.NewSubmissionHandler(nil).DeleteVerifiedSubmission)

	sendDelete := func(currentPassword string) *httptest.ResponseRecorder {
		t.Helper()
		body := fmt.Sprintf(`{"current_password":%q,"reason":"duplicate"}`, currentPassword)
		request := httptest.NewRequest(http.MethodDelete, "/submissions/1", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, request)
		return recorder
	}

	wrongPassword := sendDelete("incorrect-password")
	if wrongPassword.Code != http.StatusForbidden {
		t.Fatalf("wrong password status = %d, want %d; response: %s", wrongPassword.Code, http.StatusForbidden, wrongPassword.Body.String())
	}
	if !strings.Contains(wrongPassword.Body.String(), "Password akun salah") {
		t.Fatalf("wrong password response did not explain the error: %s", wrongPassword.Body.String())
	}

	if err := testDB.Model(&admin).Update("is_active", false).Error; err != nil {
		t.Fatal(err)
	}
	inactiveAdmin := sendDelete(password)
	if inactiveAdmin.Code != http.StatusUnauthorized {
		t.Fatalf("inactive admin status = %d, want %d; response: %s", inactiveAdmin.Code, http.StatusUnauthorized, inactiveAdmin.Body.String())
	}
}


