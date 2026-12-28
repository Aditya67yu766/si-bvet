package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestEstimateBimtekMagangDurationReturnsWorkingDaysAndTariff(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/working-days", (&BimtekMagangHandler{}).EstimateDuration)
	request := httptest.NewRequest(http.MethodGet,
		"/working-days?start_date=2026-03-16&end_date=2026-03-24", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d: %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var response struct {
		Data struct {
			DurationDays int   `json:"duration_days"`
			TotalAmount  int64 `json:"total_amount"`
		} `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if response.Data.DurationDays != 2 || response.Data.TotalAmount != 200000 {
		t.Fatalf("expected 2 working days and Rp200000, got %d days and Rp%d",
			response.Data.DurationDays, response.Data.TotalAmount)
	}
}

func TestGetIndonesianPublicHolidays(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/holidays", (&BimtekMagangHandler{}).GetIndonesianPublicHolidays)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/holidays", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d: %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var response struct {
		Data []string `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Data) == 0 {
		t.Fatal("expected holiday dates")
	}
	if response.Data[0] != "2026-01-01" {
		t.Errorf("expected sorted holiday dates to start with 2026-01-01, got %q", response.Data[0])
	}
	foundChristmasJointLeave := false
	for _, date := range response.Data {
		if date == "2027-12-24" {
			foundChristmasJointLeave = true
			break
		}
	}
	if !foundChristmasJointLeave {
		t.Error("expected 2027-12-24 in holiday dates")
	}
}
