package services

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestReviewBimtekMagangApplicationRequiresNoteWhenNotVerified(t *testing.T) {
	err := ReviewBimtekMagangApplication(1, false, "")
	if err == nil {
		t.Fatal("expected a note to be required when an application is not verified")
	}
}

func TestReviewBimtekMagangApplicationRequiresReplyLetterWhenVerified(t *testing.T) {
	err := ReviewBimtekMagangApplication(1, true, "")
	if !errors.Is(err, ErrBimtekMagangReplyLetterRequired) {
		t.Fatalf("expected reply letter requirement, got %v", err)
	}
}

func TestRejectBimtekMagangPaymentRequiresReason(t *testing.T) {
	for _, reason := range []string{"", "   "} {
		if err := RejectBimtekMagangPayment(1, reason); err == nil {
			t.Fatalf("expected reason %q to be rejected", reason)
		}
	}
	if err := RejectBimtekMagangPayment(1, strings.Repeat("x", 2001)); err == nil {
		t.Fatal("expected an overlong rejection reason to be rejected")
	}
}

func TestBimtekMagangTariff(t *testing.T) {
	tests := []struct {
		days     int
		expected int64
		valid    bool
	}{
		{days: 1, expected: 200000, valid: true},
		{days: 7, expected: 200000, valid: true},
		{days: 8, expected: 300000, valid: true},
		{days: 14, expected: 300000, valid: true},
		{days: 15, expected: 500000, valid: true},
		{days: 30, expected: 500000, valid: true},
		{days: 31, expected: 1000000, valid: true},
		{days: 90, expected: 1000000, valid: true},
		{days: 0, valid: false},
		{days: 91, valid: false},
	}

	for _, test := range tests {
		t.Run(fmt.Sprintf("%d_days", test.days), func(t *testing.T) {
			amount, err := BimtekMagangTariff(test.days)
			if test.valid && (err != nil || amount != test.expected) {
				t.Fatalf("expected tariff %d, got amount %d and error %v", test.expected, amount, err)
			}
			if !test.valid && err == nil {
				t.Fatalf("expected %d days to be rejected", test.days)
			}
		})
	}
}

func TestBimtekMagangDurationDaysExcludesWeekends(t *testing.T) {
	tests := []struct {
		name     string
		start    string
		end      string
		expected int
	}{
		{name: "weekday range spanning weekend", start: "2026-11-16", end: "2026-11-22", expected: 5},
		{name: "weekend only", start: "2026-11-21", end: "2026-11-22", expected: 0},
		{name: "single weekday", start: "2026-11-20", end: "2026-11-20", expected: 1},
		{name: "range ending before start", start: "2026-11-23", end: "2026-11-22", expected: 0},
		{name: "national holiday on a weekday", start: "2026-05-01", end: "2026-05-04", expected: 1},
		{name: "national holidays and joint leave", start: "2026-03-16", end: "2026-03-24", expected: 2},
		{name: "range containing only 2027 holidays and weekends", start: "2027-03-08", end: "2027-03-15", expected: 0},
		{name: "weekday after joint leave", start: "2027-03-16", end: "2027-03-17", expected: 2},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			start, err := time.Parse("2006-01-02", test.start)
			if err != nil {
				t.Fatal(err)
			}
			end, err := time.Parse("2006-01-02", test.end)
			if err != nil {
				t.Fatal(err)
			}
			if got := BimtekMagangDurationDays(start, end); got != test.expected {
				t.Fatalf("expected %d working days, got %d", test.expected, got)
			}
		})
	}
}

func TestCreateBimtekMagangBillingRequiresValidEbillingCode(t *testing.T) {
	tests := []struct {
		name string
		code string
	}{
		{name: "empty", code: ""},
		{name: "whitespace", code: " \t "},
		{name: "too long", code: strings.Repeat("x", 101)},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := CreateBimtekMagangBilling(1, test.code)
			if err == nil {
				t.Fatal("expected invalid e-billing code to be rejected")
			}
		})
	}
}
