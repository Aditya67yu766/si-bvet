package handlers

import (
	"errors"
	"log"
	"net/http"
	"si-bvet/internal/dto"
	"si-bvet/internal/models"
	"si-bvet/internal/repositories"
	"si-bvet/internal/services"
	"si-bvet/internal/storage"
	"si-bvet/internal/utils"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type ComplaintServiceInterface interface {
	CreateComplaint(req dto.ComplaintRequest, filePath string) error
	GetAllComplaints() ([]models.Complaint, error)
	GetComplaintsByUserID(userID uint) ([]models.Complaint, error)
	UpdateComplaintSatisfaction(id, userID uint, satisfaction string) error
	DeleteComplaint(id uint) (string, error)
	UpdateComplaintResponse(id uint, response string) error
}

type defaultComplaintService struct{}

// UpdateComplaintResponse implements ComplaintServiceInterface.
func (d defaultComplaintService) UpdateComplaintResponse(id uint, response string) error {
	return services.UpdateComplaintResponse(id, response)
}

func (defaultComplaintService) CreateComplaint(req dto.ComplaintRequest, filePath string) error {
	return services.CreateComplaint(req, filePath)
}

func (defaultComplaintService) GetAllComplaints() ([]models.Complaint, error) {
	return services.GetAllComplaints()
}

func (defaultComplaintService) GetComplaintsByUserID(userID uint) ([]models.Complaint, error) {
	return services.GetComplaintsByUserID(userID)
}

func (defaultComplaintService) UpdateComplaintSatisfaction(id, userID uint, satisfaction string) error {
	return services.UpdateComplaintSatisfaction(id, userID, satisfaction)
}

func (defaultComplaintService) DeleteComplaint(id uint) (string, error) {
	return services.DeleteComplaint(id)
}

type ComplaintHandler struct {
	Service     ComplaintServiceInterface
	fileStorage storage.DocumentStorage
}

func NewComplaintHandler(service ComplaintServiceInterface, fileStorage ...storage.DocumentStorage) *ComplaintHandler {
	var storageImpl storage.DocumentStorage
	if len(fileStorage) > 0 && fileStorage[0] != nil {
		storageImpl = fileStorage[0]
	} else {
		storageImpl = storage.NewLocalDocumentStorage("")
	}

	return &ComplaintHandler{Service: service, fileStorage: storageImpl}
}

var defaultComplaintHandler = NewComplaintHandler(defaultComplaintService{})

func NewComplaintHandlerWithDefault() *ComplaintHandler {
	return defaultComplaintHandler
}

func NewComplaintHandlerWithStorage(fileStorage storage.DocumentStorage) *ComplaintHandler {
	return NewComplaintHandler(defaultComplaintService{}, fileStorage)
}

func CreateComplaint(c *gin.Context) {
	defaultComplaintHandler.CreateComplaint(c)
}

func (h *ComplaintHandler) CreateComplaint(c *gin.Context) {
	var req dto.ComplaintRequest
	if err := c.ShouldBind(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}
	userID, ok := complaintUserID(c)
	if !ok {
		utils.ErrorResponse(c, http.StatusUnauthorized, "customer authentication is required")
		return
	}
	req.UserID = userID

	filePath := ""
	file, err := c.FormFile("attachment")
	if err != nil && err != http.ErrMissingFile {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid file upload")
		return
	}

	if file != nil {
		if file.Size > 10*1024*1024 {
			utils.ErrorResponse(c, http.StatusBadRequest, "attachment exceeds the maximum allowed size of 10MB")
			return
		}

		filePath, err = h.fileStorage.SaveComplaintAttachment(c.Request.Context(), file)
		if err != nil {
			utils.ErrorResponse(c, http.StatusInternalServerError, "failed to securely save the attachment")
			return
		}
	}

	// validate date_of_complaint when provided (accept RFC3339 or YYYY-MM-DD)
	if req.DateOfComplaint != "" {
		if _, err := time.Parse(time.RFC3339, req.DateOfComplaint); err != nil {
			if _, err2 := time.Parse("2006-01-02", req.DateOfComplaint); err2 != nil {
				utils.ErrorResponse(c, http.StatusBadRequest, "invalid date_of_complaint format; expected RFC3339 or YYYY-MM-DD")
				return
			}
		}
	}

	err = h.Service.CreateComplaint(req, filePath)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "an error occurred while submitting your complaint")
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Complaint submitted successfully")

}

func GetAllComplaints(c *gin.Context) {
	defaultComplaintHandler.GetAllComplaints(c)
}

func (h *ComplaintHandler) GetAllComplaints(c *gin.Context) {
	complaints, err := h.Service.GetAllComplaints()
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	for i := range complaints {
		if resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, complaints[i].AttachmentPath); err != nil {
			utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
			return
		} else {
			complaints[i].AttachmentPath = resolved
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"complaints": complaints,
	})
}

func (h *ComplaintHandler) GetMyComplaints(c *gin.Context) {
	userID, ok := complaintUserID(c)
	if !ok {
		utils.ErrorResponse(c, http.StatusUnauthorized, "customer authentication is required")
		return
	}

	complaints, err := h.Service.GetComplaintsByUserID(userID)
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
		return
	}

	for i := range complaints {
		resolved, err := ResolveDocumentLocation(c.Request.Context(), h.fileStorage, complaints[i].AttachmentPath)
		if err != nil {
			utils.ErrorResponse(c, http.StatusInternalServerError, err.Error())
			return
		}
		complaints[i].AttachmentPath = resolved
	}

	c.JSON(http.StatusOK, gin.H{
		"complaints": complaints,
	})
}

func (h *ComplaintHandler) UpdateMyComplaintSatisfaction(c *gin.Context) {
	complaintID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid complaint ID")
		return
	}

	userID, ok := complaintUserID(c)
	if !ok {
		utils.ErrorResponse(c, http.StatusUnauthorized, "customer authentication is required")
		return
	}

	var req dto.ComplaintSatisfactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	err = h.Service.UpdateComplaintSatisfaction(uint(complaintID), userID, req.Satisfaction)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		utils.ErrorResponse(c, http.StatusNotFound, "complaint not found or has not been answered")
		return
	}
	if err != nil {
		utils.ErrorResponse(c, http.StatusInternalServerError, "failed to save complaint satisfaction")
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Complaint satisfaction saved successfully")
}

func complaintUserID(c *gin.Context) (uint, bool) {
	value, exists := c.Get("user_id")
	if !exists {
		return 0, false
	}
	userID, ok := value.(uint)
	return userID, ok && userID > 0
}

func UpdateComplaintResponse(c *gin.Context) {
	defaultComplaintHandler.UpdateComplaintResponse(c)
}

func DeleteComplaint(c *gin.Context) {
	defaultComplaintHandler.DeleteComplaint(c)
}

func (h *ComplaintHandler) DeleteComplaint(c *gin.Context) {
	complaintID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || complaintID == 0 {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid complaint ID")
		return
	}

	attachmentPath, err := h.Service.DeleteComplaint(uint(complaintID))
	switch {
	case errors.Is(err, gorm.ErrRecordNotFound):
		utils.ErrorResponse(c, http.StatusNotFound, "complaint not found")
		return
	case errors.Is(err, repositories.ErrComplaintNotReadyForDeletion):
		utils.ErrorResponse(c, http.StatusConflict, "only answered complaints with a customer satisfaction choice can be deleted")
		return
	case err != nil:
		utils.ErrorResponse(c, http.StatusInternalServerError, "failed to delete complaint")
		return
	}

	if attachmentPath != "" {
		deleter, ok := h.fileStorage.(storage.ComplaintAttachmentDeleter)
		if !ok {
			log.Printf("[ERROR] complaint %d deleted, but attachment storage does not support deletion", complaintID)
			utils.DataResponse(c, http.StatusOK, "Complaint deleted, but its attachment could not be cleaned up.", gin.H{"file_cleanup_pending": true})
			return
		}
		if err := deleter.DeleteComplaintAttachment(c.Request.Context(), attachmentPath); err != nil {
			log.Printf("[ERROR] complaint %d deleted, but its attachment could not be removed: %v", complaintID, err)
			utils.DataResponse(c, http.StatusOK, "Complaint deleted, but its attachment could not be cleaned up.", gin.H{"file_cleanup_pending": true})
			return
		}
	}

	utils.MessageResponse(c, http.StatusOK, "Complaint deleted successfully")
}

func (h *ComplaintHandler) UpdateComplaintResponse(c *gin.Context) {
	complaintID := c.Param("id")

	idUint, err := strconv.ParseUint(complaintID, 10, 64)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, "invalid complaint ID")
		return
	}

	var req dto.ComplaintResponseRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, err.Error())
		return
	}

	err = h.Service.UpdateComplaintResponse(uint(idUint), req.AdminResponse)
	if err != nil {
		utils.ErrorResponse(c, http.StatusNotFound, "complaint not found")
		return
	}

	utils.MessageResponse(c, http.StatusOK, "Complaint response updated successfully")
}
