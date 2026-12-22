package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"si-bvet/internal/dto"
	"si-bvet/internal/models"
	"si-bvet/internal/repositories"
	"si-bvet/internal/services"
	"si-bvet/internal/storage"
	"si-bvet/internal/utils"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const maxSubmissionDraftPayloadSize = 5 * 1024 * 1024
const maxSampleTemplateOptionsPayloadSize = 2 * 1024 * 1024
const sampleTemplateDownloadTimeout = 8 * time.Second

var sampleTemplateHTTPClient = &http.Client{Timeout: sampleTemplateDownloadTimeout}

type SubmissionHandler struct {
	Service     services.SubmissionServiceInterface
	fileStorage storage.DocumentStorage
}

func NewSubmissionHandler(service services.SubmissionServiceInterface, fileStorage ...storage.DocumentStorage) *SubmissionHandler {
	var storageImpl storage.DocumentStorage
	if len(fileStorage) > 0 && fileStorage[0] != nil {
		storageImpl = fileStorage[0]
	} else {
		storageImpl = storage.NewLocalDocumentStorage("")
	}

	return &SubmissionHandler{Service: service, fileStorage: storageImpl}
}

func (h *SubmissionHandler) CreateSubmission(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	var req dto.SubmissionRequest
	contentType := strings.ToLower(c.GetHeader("Content-Type"))
	if strings.HasPrefix(contentType, "multipart/form-data") {
		if err := c.ShouldBind(&req); err != nil {
			if !strings.Contains(err.Error(), "unsupported field type") {
				utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
				return
			}
		}

		// Re-bind form fields without file to ensure all other data is captured
		if err := c.ShouldBind(&req); err != nil && !strings.Contains(err.Error(), "unsupported field type") {
			utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
			return
		}

		// Parse samples from multipart text field first.
		// If template file is also sent, template import will override this value.
		if samplesRaw := strings.TrimSpace(c.PostForm("samples")); samplesRaw != "" {
			var samples []dto.SampleInput
			if err := json.Unmarshal([]byte(samplesRaw), &samples); err != nil {
				utils.ErrorResponse(c, http.StatusBadRequest, "invalid samples payload")
				return
			}
			req.Samples = samples
		}

		// Handle bulk sample import file
		sampleFileHeader, err := c.FormFile("file")
		if err == nil && sampleFileHeader != nil {
			file, err := sampleFileHeader.Open()
			if err != nil {
				utils.ErrorResponse(c, http.StatusBadRequest, "failed to open uploaded sample template file")
				return
			}
			defer func() {
				_ = file.Close()
			}()

			importedSamples, err := h.Service.ImportSamplesFromTemplate(0, file)
			if err != nil {
				utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
				return
			}
			// File import has the highest priority when both are provided.
			req.Samples = importedSamples.Samples
		} else if err != nil && err != http.ErrMissingFile {
			utils.ErrorResponse(c, http.StatusBadRequest, "invalid sample template file")
			return
		}

		// Handle attachment_doc file
		attachmentFileHeader, err := c.FormFile("attachment_doc")
		if err == nil && attachmentFileHeader != nil {
			filePath, err := h.fileStorage.SaveSubmissionAttachment(c.Request.Context(), attachmentFileHeader)
			if err != nil {
				utils.ErrorResponse(c, http.StatusInternalServerError, "failed to save attachment document")
				return
			}
			req.AttachmentDoc = filePath
		} else if err != nil && err != http.ErrMissingFile {
			utils.ErrorResponse(c, http.StatusBadRequest, "invalid attachment document file")
			return
		}

	} else {
		if err := c.ShouldBindJSON(&req); err != nil {
			utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
			return
		}
	}

	submissionObj, err := h.Service.Create(userID, req)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	utils.DataResponse(c, http.StatusOK, "Submission created successfully", submissionObj)
}

func (h *SubmissionHandler) GetSubmissionDraft(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	draft, err := h.Service.GetDraft(userID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		utils.DataResponse(c, http.StatusOK, "No saved draft", nil)
		return
	}
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "failed to retrieve submission draft")
		return
	}

	utils.DataResponse(c, http.StatusOK, "Submission draft retrieved successfully", gin.H{
		"payload":    json.RawMessage(draft.Payload),
		"updated_at": draft.UpdatedAt,
	})
}

func (h *SubmissionHandler) SaveSubmissionDraft(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxSubmissionDraftPayloadSize)
	var req dto.SaveSubmissionDraftRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid draft payload")
		return
	}
	if len(req.Payload) == 0 || len(req.Payload) > maxSubmissionDraftPayloadSize {
		utils.ErrorResponse(c, http.StatusBadRequest, "draft payload must be a JSON object up to 5 MB")
		return
	}

	var payload map[string]json.RawMessage
	if err := json.Unmarshal(req.Payload, &payload); err != nil || payload == nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "draft payload must be a JSON object")
		return
	}
	var draftData struct {
		Step    int                        `json:"step"`
		Step1   map[string]json.RawMessage `json:"step1"`
		Samples []json.RawMessage          `json:"samples"`
		Step3   map[string]json.RawMessage `json:"step3"`
	}
	if err := json.Unmarshal(req.Payload, &draftData); err != nil ||
		draftData.Step < 1 || draftData.Step > 3 ||
		draftData.Step1 == nil || draftData.Samples == nil || draftData.Step3 == nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "draft payload is missing valid form data")
		return
	}

	draft, err := h.Service.SaveDraft(userID, string(req.Payload))
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "failed to save submission draft")
		return
	}

	utils.DataResponse(c, http.StatusOK, "Submission draft saved successfully", gin.H{
		"updated_at": draft.UpdatedAt,
	})
}

func (h *SubmissionHandler) DeleteSubmissionDraft(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	if err := h.Service.DeleteDraft(userID); err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "failed to delete submission draft")
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Submission draft deleted successfully")
}

func (h *SubmissionHandler) GetMySubmissions(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	page, perPage, err := parsePaginationParams(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	submissions, total, err := h.Service.GetByUserPaginated(userID, page, perPage)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	// Resolve attachment doc URL
	if submissions != nil {
		for i := range submissions {
			if resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, submissions[i].AttachmentDoc); err == nil {
				submissions[i].AttachmentDoc = resolved
			}
		}
	}

	utils.DataResponse(c, http.StatusOK, "Submissions retrieved successfully", gin.H{
		"data": submissions,
		"meta": buildPaginationMeta(page, perPage, total),
	})
}

func (h *SubmissionHandler) GetAllSubmissions(c *gin.Context) {
	page, perPage, err := parsePaginationParams(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	submissions, total, err := h.Service.GetAllPaginated(page, perPage)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	// Resolve attachment doc URL
	if submissions != nil {
		for i := range submissions {
			if resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, submissions[i].AttachmentDoc); err == nil {
				submissions[i].AttachmentDoc = resolved
			}
		}
	}

	utils.DataResponse(c, http.StatusOK, "Submissions retrieved successfully", gin.H{
		"data": submissions,
		"meta": buildPaginationMeta(page, perPage, total),
	})
}

type submissionDeleteRequest struct {
	CurrentPassword string
	Reason          string
}

func bindSubmissionDeleteRequest(c *gin.Context) (submissionDeleteRequest, bool) {
	var request struct {
		CurrentPassword string `json:"current_password"`
		Reason          string `json:"reason"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4*1024)
	if err := c.ShouldBindJSON(&request); err != nil {
		var maxBytesError *http.MaxBytesError
		if errors.As(err, &maxBytesError) {
			utils.ErrorResponse(c, http.StatusRequestEntityTooLarge, "Ukuran permintaan penghapusan terlalu besar.")
			return submissionDeleteRequest{}, false
		}
		utils.ErrorResponse(c, http.StatusBadRequest, "Password akun dan alasan penghapusan wajib diisi.")
		return submissionDeleteRequest{}, false
	}
	request.Reason = strings.TrimSpace(request.Reason)
	if strings.TrimSpace(request.CurrentPassword) == "" || request.Reason == "" {
		utils.ErrorResponse(c, http.StatusBadRequest, "Password akun dan alasan penghapusan wajib diisi.")
		return submissionDeleteRequest{}, false
	}
	if len(request.Reason) > 500 {
		utils.ErrorResponse(c, http.StatusBadRequest, "Alasan penghapusan maksimal 500 karakter.")
		return submissionDeleteRequest{}, false
	}
	return submissionDeleteRequest{CurrentPassword: request.CurrentPassword, Reason: request.Reason}, true
}

func (h *SubmissionHandler) DeleteVerifiedSubmission(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id == 0 {
		utils.ErrorResponse(c, http.StatusBadRequest, "ID pengajuan tidak valid.")
		return
	}

	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}
	role, err := GetRole(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusUnauthorized, "Sesi admin tidak valid.")
		return
	}

	request, ok := bindSubmissionDeleteRequest(c)
	if !ok {
		return
	}
	if err := services.ReauthenticateAdminAction(userID, role, request.CurrentPassword); err != nil {
		if errors.Is(err, services.ErrAdminReauthenticationFailed) {
			utils.ErrorResponse(c, http.StatusForbidden, "Password akun salah. Silakan coba lagi.")
		} else if errors.Is(err, services.ErrAdminReauthenticationUnavailable) {
			utils.ErrorResponse(c, http.StatusUnauthorized, "Sesi admin sudah tidak aktif. Silakan masuk kembali.")
		} else {
			utils.ErrorResponse(c, http.StatusInternalServerError, "Gagal memverifikasi ulang akun admin.")
		}
		return
	}

	fileLocations, err := services.DeleteVerifiedSubmissionWithAudit(
		uint(id), userID, role, request.Reason, c.ClientIP(), c.Request.Method, c.FullPath(),
	)
	if err != nil {
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			utils.ErrorResponse(c, http.StatusNotFound, "Pengajuan tidak ditemukan.")
		case errors.Is(err, repositories.ErrSubmissionNotVerified):
			utils.ErrorResponse(c, http.StatusConflict, "Hanya pengajuan yang sudah diverifikasi atau ditolak yang dapat dihapus.")
		case errors.Is(err, repositories.ErrSubmissionHasPaidBilling):
			utils.ErrorResponse(c, http.StatusConflict, "Pengajuan memiliki tagihan yang sudah dibayar sehingga tidak dapat dihapus.")
		case errors.Is(err, repositories.ErrSubmissionFilesShared):
			utils.ErrorResponse(c, http.StatusConflict, "Berkas pengajuan digunakan oleh data lain sehingga tidak dapat dihapus dengan aman.")
		case errors.Is(err, repositories.ErrSubmissionDeleteActorDenied):
			utils.ErrorResponse(c, http.StatusUnauthorized, "Sesi admin sudah tidak aktif. Silakan masuk kembali.")
		default:
			utils.ErrorResponse(c, http.StatusInternalServerError, "Gagal menghapus pengajuan sampel.")
		}
		return
	}

	pendingFiles, cleanupErr := h.fileStorage.DeleteSubmissionFiles(c.Request.Context(), fileLocations)
	if cleanupErr != nil || pendingFiles > 0 {
		log.Printf("[ERROR] sample submission %d deleted, but %d associated file(s) could not be removed: %v", id, pendingFiles, cleanupErr)
		utils.DataResponse(
			c,
			http.StatusOK,
			"Pengajuan berhasil dihapus, tetapi sebagian berkas belum berhasil dibersihkan. Hubungi administrator.",
			gin.H{"file_cleanup_pending": pendingFiles},
		)
		return
	}
	utils.MessageResponse(c, http.StatusOK, "Pengajuan sampel dan seluruh berkas terkait berhasil dihapus.")
}

// GetPaidSubmissions menampilkan pengajuan sampel yang pembayarannya sudah
// terverifikasi. Endpoint ini hanya terdaftar pada grup route superadmin.
func (h *SubmissionHandler) GetPaidSubmissions(c *gin.Context) {
	page, perPage, err := parsePaginationParams(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	submissions, total, err := services.GetPaidSubmissionsPaginated(page, perPage)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "Gagal memuat data pengajuan berpembayaran terverifikasi.")
		return
	}

	utils.DataResponse(c, http.StatusOK, "Paid submissions retrieved successfully", gin.H{
		"data": submissions,
		"meta": buildPaginationMeta(page, perPage, total),
	})
}

// DeletePaidSubmission menghapus permanen pengajuan sampel yang pembayarannya
// sudah terverifikasi. Hanya superadmin yang boleh mengakses aksi ini.
func (h *SubmissionHandler) DeletePaidSubmission(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id == 0 {
		utils.ErrorResponse(c, http.StatusBadRequest, "ID pengajuan tidak valid.")
		return
	}

	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}
	role, err := GetRole(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusUnauthorized, "Sesi admin tidak valid.")
		return
	}
	if role != "superadmin" {
		utils.ErrorResponse(c, http.StatusForbidden, "Hanya superadmin yang dapat menghapus pengajuan dengan pembayaran terverifikasi.")
		return
	}

	request, ok := bindSubmissionDeleteRequest(c)
	if !ok {
		return
	}
	if err := services.ReauthenticateAdminAction(userID, role, request.CurrentPassword); err != nil {
		if errors.Is(err, services.ErrAdminReauthenticationFailed) {
			utils.ErrorResponse(c, http.StatusForbidden, "Password akun salah. Silakan coba lagi.")
		} else if errors.Is(err, services.ErrAdminReauthenticationUnavailable) {
			utils.ErrorResponse(c, http.StatusUnauthorized, "Sesi admin sudah tidak aktif. Silakan masuk kembali.")
		} else {
			utils.ErrorResponse(c, http.StatusInternalServerError, "Gagal memverifikasi ulang akun admin.")
		}
		return
	}

	fileLocations, err := services.DeletePaidSubmissionWithAudit(
		uint(id), userID, role, request.Reason, c.ClientIP(), c.Request.Method, c.FullPath(),
	)
	if err != nil {
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			utils.ErrorResponse(c, http.StatusNotFound, "Pengajuan tidak ditemukan.")
		case errors.Is(err, repositories.ErrSubmissionNotVerified):
			utils.ErrorResponse(c, http.StatusConflict, "Hanya pengajuan yang sudah diverifikasi atau ditolak yang dapat dihapus.")
		case errors.Is(err, repositories.ErrSubmissionPaymentNotVerified):
			utils.ErrorResponse(c, http.StatusConflict, "Pengajuan belum memiliki pembayaran yang terverifikasi sehingga tidak dapat dihapus dari menu ini.")
		case errors.Is(err, repositories.ErrSubmissionFilesShared):
			utils.ErrorResponse(c, http.StatusConflict, "Berkas pengajuan digunakan oleh data lain sehingga tidak dapat dihapus dengan aman.")
		case errors.Is(err, repositories.ErrSubmissionDeleteActorDenied), errors.Is(err, repositories.ErrSubmissionDeleteSuperAdminOnly):
			utils.ErrorResponse(c, http.StatusForbidden, "Hanya superadmin yang dapat menghapus pengajuan dengan pembayaran terverifikasi.")
		default:
			utils.ErrorResponse(c, http.StatusInternalServerError, "Gagal menghapus pengajuan sampel.")
		}
		return
	}

	pendingFiles, cleanupErr := h.fileStorage.DeleteSubmissionFiles(c.Request.Context(), fileLocations)
	if cleanupErr != nil || pendingFiles > 0 {
		log.Printf("[ERROR] paid sample submission %d deleted, but %d associated file(s) could not be removed: %v", id, pendingFiles, cleanupErr)
		utils.DataResponse(
			c,
			http.StatusOK,
			"Pengajuan berhasil dihapus, tetapi sebagian berkas belum berhasil dibersihkan. Hubungi administrator.",
			gin.H{"file_cleanup_pending": pendingFiles},
		)
		return
	}
	utils.MessageResponse(c, http.StatusOK, "Pengajuan sampel berpembayaran terverifikasi dan seluruh berkas terkait berhasil dihapus.")
}

func (h *SubmissionHandler) ApproveSubmission(c *gin.Context) {
	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission ID")
		return
	}

	err = h.Service.Approve(id)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Submission approved")

}

func (h *SubmissionHandler) GetSubmissionByIDForCustomer(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission id")
		return
	}

	submission, err := h.Service.GetSubmissionByIDForUser(id, userID)
	if err != nil {
		if err.Error() == "unauthorized" {
			utils.ErrorResponse(c, http.StatusForbidden, err.Error())
			return
		}

		if strings.Contains(strings.ToLower(err.Error()), "record not found") {
			utils.ErrorResponse(c, http.StatusNotFound, err.Error())
			return
		}

		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	// Resolve attachment doc URL
	if resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, submission.AttachmentDoc); err == nil {
		submission.AttachmentDoc = resolved
	}

	utils.DataResponse(c, http.StatusOK, "Submission retrieved successfully", buildCustomerSubmissionDetailResponse(submission))
}

func buildCustomerSubmissionDetailResponse(submission models.Submission) dto.SubmissionCustomerDetailResponse {
	resp := dto.SubmissionCustomerDetailResponse{
		ID:                submission.ID,
		NoRegistration:    submission.NoRegistration,
		NoEpi:             submission.NoEpi,
		NoTicket:          submission.NoTicket,
		TypeService:       submission.TypeService,
		PurposeOfTest:     submission.PurposeOfTest,
		DateOfSend:        submission.DateOfSend,
		DateOfReceive:     submission.DateOfReceive,
		SampleTaker:       submission.SampleTaker,
		IDIsikhnas:        submission.IDIsikhnas,
		DiagnosisRequired: submission.DiagnosisRequired,
		AgendaNo:          submission.AgendaNo,
		CustLetterNo:      submission.CustLetterNo,
		CourierName:       submission.CourierName,
		CourierContact:    submission.CourierContact,
		Notes:             submission.Notes,
		SamplesCount:      submission.SamplesCount,
		ProcessStatus:     submission.ProcessStatus,
		AttachmentDoc:     submission.AttachmentDoc,
		CreatedAt:         submission.CreatedAt,
		UpdatedAt:         submission.UpdatedAt,
	}

	if len(submission.Samples) > 0 {
		resp.Samples = make([]dto.SubmissionCustomerSampleResponse, 0, len(submission.Samples))
		for _, sample := range submission.Samples {
			resp.Samples = append(resp.Samples, buildCustomerSampleResponse(sample))
		}
	}

	if submission.Billing != nil {
		resp.Billing = &dto.SubmissionCustomerBillingResponse{
			ID:            submission.Billing.ID,
			EBillingCode:  submission.Billing.EBillingCode,
			TotalAmount:   submission.Billing.TotalAmount,
			PaymentStatus: submission.Billing.PaymentStatus,
			PaidAt:        submission.Billing.PaidAt,
			IssuedAt:      submission.Billing.IssuedAt,
			InvoiceDoc:    submission.Billing.InvoiceDoc,
			ProofPayment:  submission.Billing.ProofPayment,
		}
	}

	if submission.LHU != nil {
		resp.LHUDocument = &dto.SubmissionCustomerLHUResponse{
			ID:        submission.LHU.ID,
			NoLhu:     submission.LHU.NoLhu,
			FilePath:  submission.LHU.FilePath,
			DateOfPub: submission.LHU.DateOfPub,
		}
	}

	return resp
}

func buildCustomerSampleResponse(sample models.Sample) dto.SubmissionCustomerSampleResponse {
	resp := dto.SubmissionCustomerSampleResponse{
		ID:             sample.ID,
		SampleModel:    sample.SampleModel,
		SampleCodeCust: sample.SampleCodeCust,
		SpecimenGroup:  sample.SpecimenGroup,
		SpecimenType:   sample.SpecimenType,
		Species:        sample.Species,
		Preservative:   sample.Preservative,
		Packaging:      sample.Packaging,
		ProductionDate: sample.ProductionDate,
		ExpiredDate:    sample.ExpiredDate,
		Sex:            sample.Sex,
		Age:            sample.Age,
		UnitAge:        sample.UnitAge,
		Owner:          sample.Owner,
		TestType:       sample.TestType,
		LocationType:   sample.LocationType,
		LocationSmpl:   sample.LocationSmpl,
		IsVaccinated:   sample.IsVaccinated,
		Volume:         sample.Volume,
		Condition:      sample.Condition,
		TotalSample:    sample.TotalSample,
	}

	if len(sample.TestRequests) > 0 {
		resp.TestRequests = make([]dto.SubmissionCustomerTestRequestResponse, 0, len(sample.TestRequests))
		for _, testRequest := range sample.TestRequests {
			resp.TestRequests = append(resp.TestRequests, buildCustomerTestRequestResponse(testRequest))
		}
	}

	return resp
}

func buildCustomerTestRequestResponse(testRequest models.TestRequest) dto.SubmissionCustomerTestRequestResponse {
	resp := dto.SubmissionCustomerTestRequestResponse{
		ID:            testRequest.ID,
		TestServiceID: testRequest.TestServiceID,
		PriceAtMoment: testRequest.PriceAtMoment,
	}

	resp.TestService = &dto.SubmissionCustomerTestServiceResponse{
		ID:            testRequest.TestService.ID,
		TestName:      testRequest.TestService.TestName,
		UnitLab:       testRequest.TestService.UnitLab,
		Target:        testRequest.TestService.Target,
		Method:        testRequest.TestService.Method,
		ResultType:    testRequest.TestService.ResultType,
		TestReference: testRequest.TestService.TestReference,
		Price:         testRequest.TestService.Price,
		Duration:      testRequest.TestService.Duration,
		Description:   testRequest.TestService.Description,
	}

	return resp
}

func (h *SubmissionHandler) RejectSubmission(c *gin.Context) {
	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission ID")
		return
	}

	err = h.Service.Reject(id)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Submission rejected")
}

func (h *SubmissionHandler) UpdateSubmission(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission id")
		return
	}

	var req dto.UpdateSubmissionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	err = h.Service.Update(
		id,
		userID,
		req,
	)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Submission updated successfully")
}

func (h *SubmissionHandler) GetSubmissionTrackingTimeline(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission id")
		return
	}

	resp, err := h.Service.GetTrackingTimeline(
		id,
		userID,
	)
	if err != nil {
		utils.ErrorResponse(c, http.StatusForbidden, err.Error())
		return
	}

	utils.DataResponse(c, http.StatusOK, "Tracking timeline retrieved successfully", resp)
}

func (h *SubmissionHandler) ExportSubmissionsExcel(c *gin.Context) {
	var req dto.ExportSubmissionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": err.Error(),
		})
		return
	}

	fullname, _ := c.Get("fullname")
	exportedBy := "Admin"
	if fullname != nil {
		exportedBy = fullname.(string)
	}

	fileBuffer, err := services.ExportSubmissionsExcel(req, exportedBy)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.Header(
		"Content-Disposition",
		"attachment; filename=submission_export.xlsx",
	)
	c.Data(
		http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		fileBuffer.Bytes(),
	)
}

func (h *SubmissionHandler) DownloadSampleTemplate(c *gin.Context) {
	testServiceIDs, err := parseUintListQueryParam(c, "test_service_ids")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	uploadedTemplate, err := h.Service.GetUploadedSampleTemplate()
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	if uploadedTemplate != nil {
		templateBytes, readErr := h.readUploadedTemplateBytes(c, uploadedTemplate.FilePath)
		if readErr != nil {
			log.Printf(
				"[WARN] gagal membaca template sampel unggahan %d (%s): %v; menggunakan template default",
				uploadedTemplate.ID,
				uploadedTemplate.FilePath,
				readErr,
			)
		} else {
			fileBuffer, err := h.Service.ApplyTestServicesToUploadedTemplate(templateBytes, testServiceIDs)
			if err != nil {
				utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
				return
			}

			fileName := uploadedTemplate.FileName
			if strings.TrimSpace(fileName) == "" {
				fileName = "sample_template.xlsx"
			}

			c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s", fileName))
			c.Data(
				http.StatusOK,
				"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
				fileBuffer.Bytes(),
			)
			return
		}
	}

	// Jika tidak ada template yang diupload atau file template tidak dapat dibaca,
	// gunakan template default agar pengguna tetap bisa mengunduh formulir.
	if len(testServiceIDs) > 0 {
		fileBuffer, err := h.Service.GetSampleTemplateWithTestServices(testServiceIDs)
		if err != nil {
			utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
			return
		}

		c.Header("Content-Disposition", "attachment; filename=sample_template.xlsx")
		c.Data(
			http.StatusOK,
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			fileBuffer.Bytes(),
		)
		return
	}

	fileBuffer, err := h.Service.GetSampleTemplate()
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	c.Header("Content-Disposition", "attachment; filename=sample_template.xlsx")
	c.Data(
		http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		fileBuffer.Bytes(),
	)

}

func (h *SubmissionHandler) DownloadSampleTemplateWithDropdownOptions(c *gin.Context) {
	requestStartedAt := time.Now()
	defer func() {
		log.Printf("[INFO] sample template request completed in %s", time.Since(requestStartedAt))
	}()

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxSampleTemplateOptionsPayloadSize)
	var req dto.SampleTemplateDropdownRequest
	decoder := json.NewDecoder(c.Request.Body)
	if err := decoder.Decode(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid sample template options payload")
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid sample template options payload")
		return
	}

	stageStartedAt := time.Now()
	log.Printf("[INFO] sample template: generating built-in template")
	fileBuffer, err := h.Service.GetSampleTemplateWithDropdownOptions(req.TestServiceIDs, req.DropdownOptions)
	generatedBytes := 0
	if fileBuffer != nil {
		generatedBytes = fileBuffer.Len()
	}
	log.Printf(
		"[INFO] sample template: built-in template generation completed in %s (bytes=%d)",
		time.Since(stageStartedAt),
		generatedBytes,
	)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	c.Header("Content-Disposition", "attachment; filename=sample_template.xlsx")
	c.Data(
		http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		fileBuffer.Bytes(),
	)
}

func (h *SubmissionHandler) readUploadedTemplateBytes(c *gin.Context, filePath string) ([]byte, error) {
	readCtx, cancel := context.WithTimeout(c.Request.Context(), sampleTemplateDownloadTimeout)
	defer cancel()

	trimmedLocation := strings.TrimSpace(filePath)
	if trimmedLocation == "" {
		return nil, fmt.Errorf("uploaded template location is empty")
	}

	lowerLocation := strings.ToLower(trimmedLocation)
	if strings.HasPrefix(lowerLocation, "http://") || strings.HasPrefix(lowerLocation, "https://") {
		return downloadSampleTemplateBytes(readCtx, trimmedLocation)
	}

	// Utamakan pembacaan langsung dari backend storage (lokal, GCS, atau S3).
	// Ini menghindari pembuatan presigned URL dan round-trip HTTP tambahan yang
	// lambat atau bisa gagal di lingkungan produksi.
	if reader, ok := h.fileStorage.(storage.SampleTemplateReader); ok {
		content, err := reader.ReadSampleTemplateFile(readCtx, trimmedLocation)
		if err != nil {
			return nil, err
		}
		if len(content) == 0 {
			return nil, fmt.Errorf("uploaded template is empty")
		}
		return content, nil
	}

	resolvedLocation, err := ResolveDocumentLocation(readCtx, h.fileStorage, trimmedLocation)
	if err != nil {
		return nil, err
	}
	resolvedLocation = strings.TrimSpace(resolvedLocation)
	if resolvedLocation == "" {
		return nil, fmt.Errorf("resolved template location is empty")
	}

	lowerResolved := strings.ToLower(resolvedLocation)
	if strings.HasPrefix(lowerResolved, "http://") || strings.HasPrefix(lowerResolved, "https://") {
		return downloadSampleTemplateBytes(readCtx, resolvedLocation)
	}

	if strings.HasPrefix(resolvedLocation, "/uploads/") {
		localUploadDir := strings.TrimSpace(os.Getenv("LOCAL_UPLOAD_DIR"))
		localStorage := storage.NewLocalDocumentStorage(localUploadDir)
		return localStorage.ReadSampleTemplateFile(readCtx, resolvedLocation)
	}

	if !filepath.IsAbs(resolvedLocation) {
		return nil, fmt.Errorf("unsupported uploaded template location")
	}

	file, err := os.Open(resolvedLocation)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("uploaded template is not a regular file")
	}
	if info.Size() > storage.MaxSampleTemplateFileSize {
		return nil, fmt.Errorf("uploaded template exceeds maximum size")
	}

	content, err := io.ReadAll(io.LimitReader(file, storage.MaxSampleTemplateFileSize+1))
	if err != nil {
		return nil, err
	}
	if len(content) > storage.MaxSampleTemplateFileSize {
		return nil, fmt.Errorf("uploaded template exceeds maximum size")
	}
	return content, nil
}

func downloadSampleTemplateBytes(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}

	resp, err := sampleTemplateHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return nil, fmt.Errorf("failed to download uploaded template: http %d", resp.StatusCode)
	}

	content, err := io.ReadAll(io.LimitReader(resp.Body, storage.MaxSampleTemplateFileSize+1))
	if err != nil {
		return nil, err
	}
	if len(content) > storage.MaxSampleTemplateFileSize {
		return nil, fmt.Errorf("uploaded template exceeds maximum size")
	}
	if len(content) == 0 {
		return nil, fmt.Errorf("uploaded template is empty")
	}
	return content, nil
}

func parseUintListQueryParam(c *gin.Context, key string) ([]uint, error) {
	raw := strings.TrimSpace(c.Query(key))
	if raw == "" {
		return nil, nil
	}

	parts := strings.Split(raw, ",")
	ids := make([]uint, 0, len(parts))
	seen := make(map[uint]struct{}, len(parts))

	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			continue
		}

		value, err := strconv.ParseUint(trimmed, 10, 64)
		if err != nil || value == 0 {
			return nil, fmt.Errorf("invalid %s parameter", key)
		}

		id := uint(value)
		if _, exists := seen[id]; exists {
			continue
		}

		seen[id] = struct{}{}
		ids = append(ids, id)
	}

	return ids, nil
}

func (h *SubmissionHandler) UploadSampleTemplate(c *gin.Context) {
	userID, err := GetUserID(c)
	if err != nil {
		RespondUserIDError(c, err)
		return
	}

	fileHeader, err := c.FormFile("file")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "file is required")
		return
	}

	filePath, err := h.fileStorage.SaveSampleTemplateFile(c.Request.Context(), fileHeader)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	if err := h.Service.SaveUploadedSampleTemplate(userID, filePath, fileHeader.Filename); err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Sample template uploaded successfully")
}

func (h *SubmissionHandler) ImportSampleTemplate(c *gin.Context) {
	submissionID, err := GetUintParam(c, "submission_id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission id")
		return
	}

	fileHeader, err := c.FormFile("file")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "file is required")
		return
	}

	file, err := fileHeader.Open()
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "failed to open uploaded file")
		return
	}
	defer func() {
		_ = file.Close()
	}()

	result, err := h.Service.ImportSamplesFromTemplate(submissionID, file)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": fmt.Sprintf("Successfully parsed %d sample rows", result.TotalSamples),
		"data":    result,
	})
}

func parsePaginationParams(c *gin.Context) (int, int, error) {
	page := 1
	perPage := 25

	if rawPage := c.Query("page"); rawPage != "" {
		parsedPage, err := strconv.Atoi(rawPage)
		if err != nil {
			return 0, 0, fmt.Errorf("invalid page parameter")
		}
		page = parsedPage
	}
	if rawPerPage := c.Query("per_page"); rawPerPage != "" {
		parsedPerPage, err := strconv.Atoi(rawPerPage)
		if err != nil {
			return 0, 0, fmt.Errorf("invalid per_page parameter")
		}
		perPage = parsedPerPage
	}

	if page < 1 {
		page = 1
	}
	if perPage < 1 {
		perPage = 25
	}
	if perPage > 100 {
		perPage = 100
	}

	return page, perPage, nil
}

func buildPaginationMeta(page, perPage int, total int64) gin.H {
	totalPages := int64(0)
	if perPage > 0 {
		totalPages = (total + int64(perPage) - 1) / int64(perPage)
	}

	return gin.H{
		"page":        page,
		"per_page":    perPage,
		"total":       total,
		"total_pages": totalPages,
	}
}

func (h *SubmissionHandler) GetSubmissionByID(c *gin.Context) {
	id, err := GetUintParam(c, "id")
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid submission id")
		return
	}

	submission, err := h.Service.GetSubmissionByID(id)
	if err != nil {
		utils.ErrorResponse(c, http.StatusNotFound, err.Error())
		return
	}

	// Resolve attachment doc URL
	if resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, submission.AttachmentDoc); err == nil {
		submission.AttachmentDoc = resolved
	}

	utils.DataResponse(c, http.StatusOK, "Submission retrieved successfully", submission)
}
