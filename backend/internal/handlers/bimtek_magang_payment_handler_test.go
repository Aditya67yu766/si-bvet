package handlers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRejectBimtekMagangPaymentRequiresReason(t *testing.T) {
	tests := []struct {
		name string
		body string
	}{
		{name: "empty object", body: `{}`},
		{name: "blank reason", body: `{"reason":"   "}`},
		{name: "overlong reason", body: `{"reason":"` + strings.Repeat("x", 2001) + `"}`},
	}

	gin.SetMode(gin.TestMode)
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			router := gin.New()
			router.PATCH("/bimtek-magang/:id/payment/reject", (&BimtekMagangHandler{}).RejectPayment)
			request := httptest.NewRequest(http.MethodPatch, "/bimtek-magang/1/payment/reject",
				strings.NewReader(test.body))
			request.Header.Set("Content-Type", "application/json")
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d: %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
		})
	}
}
