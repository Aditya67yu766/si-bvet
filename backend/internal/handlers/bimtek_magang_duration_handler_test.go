package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestEstimateBimtekMagangDurationUsesIndonesianHolidays(t *testing.T) {
	tests := []struct {
		name           string
		startDate      string
		endDate        string
		expectedStatus int
		expectedDays   int
		expectedAmount *int64
	}{
		{
			name:           "excludes national holidays and joint leave",
			startDate:      "2026-03-16",
			endDate:        "2026-03-24",
			expectedStatus: http.StatusOK,
			expectedDays:   2,
			expectedAmount: int64Pointer(200000),
		},
		{
			name:           "returns zero for only holidays and weekends",
			startDate:      "2027-03-08",
			endDate:        "2027-03-15",
			expectedStatus: http.StatusOK,
			expectedDays:   0,
		},
		{
			name:           "rejects reversed date ranges",
			startDate:      "2026-03-24",
			endDate:        "2026-03-16",
			expectedStatus: http.StatusBadRequest,
		},
	}

	gin.SetMode(gin.TestMode)
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			router := gin.New()
			router.GET("/working-days", (&BimtekMagangHandler{}).EstimateDuration)
			request := httptest.NewRequest(http.MethodGet,
				"/working-days?start_date="+test.startDate+"&end_date="+test.endDate, nil)
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, request)

			if recorder.Code != test.expectedStatus {
				t.Fatalf("expected status %d, got %d: %s", test.expectedStatus, recorder.Code, recorder.Body.String())
			}
			if test.expectedStatus != http.StatusOK {
				return
			}

			var response struct {
				Data struct {
					DurationDays int    `json:"duration_days"`
					TotalAmount  *int64 `json:"total_amount"`
				} `json:"data"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			if response.Data.DurationDays != test.expectedDays {
				t.Errorf("expected %d working days, got %d", test.expectedDays, response.Data.DurationDays)
			}
			if test.expectedAmount == nil {
				if response.Data.TotalAmount != nil {
					t.Errorf("expected no tariff for zero working days, got %d", *response.Data.TotalAmount)
				}
			} else if response.Data.TotalAmount == nil || *response.Data.TotalAmount != *test.expectedAmount {
				t.Errorf("expected tariff %d, got %v", *test.expectedAmount, response.Data.TotalAmount)
			}
		})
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

func int64Pointer(value int64) *int64 {
	return &value
}
