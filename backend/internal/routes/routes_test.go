package routes

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"si-bvet/internal/handlers"

	"github.com/gin-gonic/gin"
)

func TestProtectedRoutesAndRemovedBimtekMagangPaymentEndpoints(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterRoutes(router, Dependencies{
		AuthHandler:         &handlers.AuthHandler{},
		SubmissionHandler:   &handlers.SubmissionHandler{},
		AdminHandler:        &handlers.AdminHandler{},
		ComplaintHandler:    &handlers.ComplaintHandler{},
		FeedbackHandler:     &handlers.FeedbackHandler{},
		NotificationHandler: &handlers.NotificationHandler{},
		UserHandler:         &handlers.UserHandler{},
		LHUHandler:          &handlers.LHUHandler{},
		TestServiceHandler:  &handlers.TestServiceHandler{},
		ActivityLogHandler:  &handlers.ActivityLogHandler{},
		BimtekMagangHandler: &handlers.BimtekMagangHandler{},
	})

	for _, test := range []struct {
		method     string
		path       string
		statusCode int
	}{
		{method: http.MethodPost, path: "/api/customer/complaints", statusCode: http.StatusUnauthorized},
		{method: http.MethodGet, path: "/api/customer/complaints", statusCode: http.StatusUnauthorized},
		{method: http.MethodPatch, path: "/api/customer/complaints/1/satisfaction", statusCode: http.StatusUnauthorized},
		{method: http.MethodPost, path: "/api/customer/bimtek-magang/1/payment-proof", statusCode: http.StatusNotFound},
		{method: http.MethodPost, path: "/api/admin/bimtek-magang/1/billing", statusCode: http.StatusNotFound},
		{method: http.MethodGet, path: "/api/admin/bimtek-magang/1/payment-proof", statusCode: http.StatusNotFound},
		{method: http.MethodPatch, path: "/api/admin/bimtek-magang/1/payment/verify", statusCode: http.StatusNotFound},
		{method: http.MethodPatch, path: "/api/admin/bimtek-magang/1/payment/reject", statusCode: http.StatusNotFound},
		{method: http.MethodGet, path: "/api/customer/billings/1", statusCode: http.StatusNotFound},
		{method: http.MethodPost, path: "/api/customer/billings/1/proof", statusCode: http.StatusNotFound},
		{method: http.MethodPost, path: "/api/admin/billings/1", statusCode: http.StatusNotFound},
		{method: http.MethodGet, path: "/api/admin/billings/1", statusCode: http.StatusNotFound},
		{method: http.MethodPatch, path: "/api/admin/billings/1", statusCode: http.StatusNotFound},
		{method: http.MethodPatch, path: "/api/admin/billings/1/verify", statusCode: http.StatusNotFound},
		{method: http.MethodPatch, path: "/api/admin/billings/1/reject", statusCode: http.StatusNotFound},
		{method: http.MethodGet, path: "/api/superadmin/submissions/paid", statusCode: http.StatusNotFound},
		{method: http.MethodDelete, path: "/api/superadmin/submissions/1/paid", statusCode: http.StatusNotFound},
		{method: http.MethodPost, path: "/api/complaints", statusCode: http.StatusNotFound},
	} {
		request := httptest.NewRequest(test.method, test.path, nil)
		response := httptest.NewRecorder()
		router.ServeHTTP(response, request)
		if response.Code != test.statusCode {
			t.Errorf("%s %s returned status %d, want %d", test.method, test.path, response.Code, test.statusCode)
		}
	}
}

func TestIsPrivateBillingProofPath(t *testing.T) {
	tests := []struct {
		path     string
		expected bool
	}{
		{path: "/uploads/bimtek-magang-payment-proofs/proof.png", expected: true},
		{path: "/api/uploads/bimtek-magang-payment-proofs/proof.png", expected: true},
		{path: "/uploads/bimtek-magang-payment-proofs", expected: true},
		{path: "/uploads/billing-proofs/sample-test-proof.png", expected: false},
		{path: "/uploads/bimtek-magang/document.pdf", expected: false},
		{path: "/uploads/billing-proofs-public/proof.png", expected: false},
	}

	for _, test := range tests {
		t.Run(test.path, func(t *testing.T) {
			if got := isPrivateBillingProofPath(test.path); got != test.expected {
				t.Fatalf("isPrivateBillingProofPath(%q) = %t, want %t", test.path, got, test.expected)
			}
		})
	}
}

func TestPrivateBillingProofGuardDoesNotBlockSampleBillingFiles(t *testing.T) {
	gin.SetMode(gin.TestMode)
	uploadDir := t.TempDir()
	for path, content := range map[string]string{
		filepath.Join("bimtek-magang-payment-proofs", "private.png"): "private proof",
		filepath.Join("billing-proofs", "sample.png"):                "sample proof",
	} {
		fullPath := filepath.Join(uploadDir, path)
		if err := os.MkdirAll(filepath.Dir(fullPath), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(fullPath, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	router := gin.New()
	router.Use(privateBillingProofGuard())
	router.Static("/uploads", uploadDir)

	for _, test := range []struct {
		path       string
		statusCode int
	}{
		{path: "/uploads/bimtek-magang-payment-proofs/private.png", statusCode: http.StatusNotFound},
		{path: "/uploads/billing-proofs/sample.png", statusCode: http.StatusOK},
	} {
		request := httptest.NewRequest(http.MethodGet, test.path, nil)
		response := httptest.NewRecorder()
		router.ServeHTTP(response, request)
		if response.Code != test.statusCode {
			t.Errorf("GET %s returned status %d, want %d", test.path, response.Code, test.statusCode)
		}
	}
}
