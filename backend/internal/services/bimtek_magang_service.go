package services

import (
	"errors"
	"strings"
	"time"

	"si-bvet/internal/models"
	"si-bvet/internal/repositories"
)

var ErrBimtekMagangApplicationStateConflict = errors.New("status pengajuan tidak mendukung tindakan ini")
var ErrBimtekMagangReplyLetterRequired = errors.New("surat balasan wajib diunggah bersamaan dengan verifikasi")

type BimtekMagangApplicationInput struct {
	RequestType       string
	Topic             string
	StartDate         *time.Time
	EndDate           *time.Time
	IdentityDocument  string
	RequestLetter     string
	ProposalDocument  string
	ConsultationProof string
}

func CreateBimtekMagangApplication(userID uint, input BimtekMagangApplicationInput) (*models.BimtekMagangApplication, error) {
	application := &models.BimtekMagangApplication{
		UserID:            userID,
		RequestType:       input.RequestType,
		Topic:             input.Topic,
		StartDate:         input.StartDate,
		EndDate:           input.EndDate,
		IdentityDocument:  input.IdentityDocument,
		RequestLetter:     input.RequestLetter,
		ProposalDocument:  input.ProposalDocument,
		ConsultationProof: input.ConsultationProof,
		Status:            "Menunggu Verifikasi",
	}
	setBimtekMagangApplicationEstimate(application)
	if err := repositories.CreateBimtekMagangApplication(application); err != nil {
		return nil, err
	}
	return application, nil
}

func GetBimtekMagangApplicationsByUser(userID uint) ([]models.BimtekMagangApplication, error) {
	applications, err := repositories.GetBimtekMagangApplicationsByUser(userID)
	if err != nil {
		return nil, err
	}
	setBimtekMagangEstimates(applications)
	return applications, nil
}

func GetAllBimtekMagangApplications() ([]models.BimtekMagangApplication, error) {
	applications, err := repositories.GetAllBimtekMagangApplications()
	if err != nil {
		return nil, err
	}
	setBimtekMagangEstimates(applications)
	return applications, nil
}

func BimtekMagangDurationDays(startDate, endDate time.Time) int {
	start := time.Date(startDate.Year(), startDate.Month(), startDate.Day(), 0, 0, 0, 0, time.UTC)
	end := time.Date(endDate.Year(), endDate.Month(), endDate.Day(), 0, 0, 0, 0, time.UTC)
	durationDays := 0
	for day := start; !day.After(end); day = day.AddDate(0, 0, 1) {
		if day.Weekday() != time.Saturday && day.Weekday() != time.Sunday &&
			!isIndonesianPublicHoliday(day) {
			durationDays++
		}
	}
	return durationDays
}

func BimtekMagangTariff(durationDays int) (int64, error) {
	switch {
	case durationDays >= 1 && durationDays <= 7:
		return 200000, nil
	case durationDays <= 14 && durationDays >= 8:
		return 300000, nil
	case durationDays <= 30 && durationDays >= 15:
		return 500000, nil
	case durationDays <= 90 && durationDays >= 31:
		return 1000000, nil
	default:
		return 0, errors.New("durasi magang/penelitian harus antara 1 dan 90 hari")
	}
}

func setBimtekMagangEstimates(applications []models.BimtekMagangApplication) {
	for i := range applications {
		setBimtekMagangApplicationEstimate(&applications[i])
	}
}

func setBimtekMagangApplicationEstimate(application *models.BimtekMagangApplication) {
	if application.RequestType != "magang" || application.StartDate == nil || application.EndDate == nil {
		return
	}
	durationDays := BimtekMagangDurationDays(*application.StartDate, *application.EndDate)
	application.DurationDays = &durationDays
	if amount, err := BimtekMagangTariff(durationDays); err == nil {
		application.EstimatedAmount = &amount
	}
}

func GetBimtekMagangApplicationByID(id uint) (*models.BimtekMagangApplication, error) {
	return repositories.GetBimtekMagangApplicationByID(id)
}

func DeleteBimtekMagangApplication(id uint) error {
	return repositories.DeleteBimtekMagangApplication(id)
}

func ReviewBimtekMagangApplication(id uint, verified bool, note string) error {
	note = strings.TrimSpace(note)
	if verified {
		application, err := repositories.GetBimtekMagangApplicationByID(id)
		if err != nil {
			return err
		}
		if application.RequestType != "magang" {
			return ErrBimtekMagangReplyLetterRequired
		}
		if len(note) > 2000 {
			return errors.New("catatan verifikasi maksimal 2.000 karakter")
		}
	}
	if !verified && note == "" {
		return errors.New("alasan berkas tidak terverifikasi wajib diisi")
	}
	err := repositories.ReviewBimtekMagangApplication(id, verified, note, time.Now())
	if errors.Is(err, repositories.ErrBimtekMagangApplicationStateConflict) {
		return ErrBimtekMagangApplicationStateConflict
	}
	return err
}

func VerifyBimtekMagangApplicationWithReplyLetter(id uint, filePath string) error {
	err := repositories.VerifyBimtekMagangApplicationWithReplyLetter(id, filePath, time.Now())
	if errors.Is(err, repositories.ErrBimtekMagangApplicationStateConflict) {
		return ErrBimtekMagangApplicationStateConflict
	}
	return err
}

func SendBimtekMagangReplyLetter(id uint, filePath string) error {
	err := repositories.SendBimtekMagangReplyLetter(id, filePath, time.Now())
	if errors.Is(err, repositories.ErrBimtekMagangApplicationStateConflict) {
		return ErrBimtekMagangApplicationStateConflict
	}
	return err
}

func GetBimtekMagangReplyLetterByUser(id, userID uint) (*models.BimtekMagangApplication, error) {
	return repositories.GetBimtekMagangReplyLetterByUser(id, userID)
}
