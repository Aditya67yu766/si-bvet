package routes

import (
	"strings"

	"github.com/gin-gonic/gin"

	"si-bvet/internal/handlers"
	"si-bvet/internal/middleware"
)

type Dependencies struct {
	AuthHandler         *handlers.AuthHandler
	SubmissionHandler   *handlers.SubmissionHandler
	AdminHandler        *handlers.AdminHandler
	ComplaintHandler    *handlers.ComplaintHandler
	FeedbackHandler     *handlers.FeedbackHandler
	NotificationHandler *handlers.NotificationHandler
	UserHandler         *handlers.UserHandler
	LHUHandler          *handlers.LHUHandler
	TestServiceHandler  *handlers.TestServiceHandler
	BillingHandler      *handlers.BillingHandler
	ActivityLogHandler  *handlers.ActivityLogHandler
	BimtekMagangHandler *handlers.BimtekMagangHandler
}

func mustDependency[T any](name string, dep T) T {
	if any(dep) == nil {
		panic(name + " dependency is required")
	}
	return dep
}

func RegisterRoutes(r *gin.Engine, deps Dependencies) {
	authHandler := mustDependency("auth handler", deps.AuthHandler)
	submissionHandler := mustDependency("submission handler", deps.SubmissionHandler)
	adminHandler := mustDependency("admin handler", deps.AdminHandler)
	complaintHandler := mustDependency("complaint handler", deps.ComplaintHandler)
	feedbackHandler := mustDependency("feedback handler", deps.FeedbackHandler)
	notificationHandler := mustDependency("notification handler", deps.NotificationHandler)
	userHandler := mustDependency("user handler", deps.UserHandler)
	lhuHandler := mustDependency("lhu handler", deps.LHUHandler)
	testServiceHandler := mustDependency("test service handler", deps.TestServiceHandler)
	billingHandler := mustDependency("billing handler", deps.BillingHandler)
	activityLogHandler := mustDependency("activity log handler", deps.ActivityLogHandler)
	bimtekMagangHandler := mustDependency("bimtek/magang handler", deps.BimtekMagangHandler)

	// Serve uploaded files from the Docker volume mount point.
	// This path must match LOCAL_UPLOAD_DIR and the volume mount in docker-compose.yml.
	uploadDir := "/app/uploads"
	r.Use(privateBillingProofGuard())
	r.Static("/uploads", uploadDir)
	r.Static("/api/uploads", uploadDir)

	api := r.Group("/api")
	{

		// PUBLIC
		auth := api.Group("/auth")
		{
			auth.POST("/register", authHandler.RegisterCustomer)
			auth.POST("/login", authHandler.Login)
			auth.POST("/forgot-password", authHandler.ForgotPassword)
			auth.POST("/reset-password/:id/:token", authHandler.ResetPassword)
			auth.GET("/verify-email/:id/:token", authHandler.VerifyEmailLogin)
		}

		api.POST("/feedbacks", feedbackHandler.CreateFeedback)
		api.GET("/feedbacks/questions/active", handlers.GetActiveFeedbackQuestions)

		// PROTECTED
		protected := api.Group("/")
		protected.Use(middleware.AuthMiddleware())
		{
			protected.GET("/profile", userHandler.Profile)
			protected.PATCH("/profile", userHandler.UpdateProfile)

			protectedAuth := protected.Group("/auth")
			{
				protectedAuth.PATCH("/change-password", authHandler.ChangePassword)
			}

			// SUPERADMIN
			superAdminGroup := protected.Group("/superadmin")
			superAdminGroup.Use(middleware.RequireRole("superadmin"))
			{
				superAdminGroup.POST("/admin-accounts", adminHandler.CreateAdmin)
				superAdminGroup.GET("/admin-accounts", adminHandler.GetAllAdminAccounts)
				superAdminGroup.PATCH("/admin-accounts/:id", adminHandler.UpdateAdminAccount)
				superAdminGroup.DELETE("/admin-accounts/:id", adminHandler.DeleteAdminAccount)
				superAdminGroup.PATCH("/admin-accounts/:id/verify", adminHandler.VerifyUser)

				superAdminGroup.POST("/customers", adminHandler.CreateCustomerAccount)
				superAdminGroup.POST("/customers/import", adminHandler.ImportCustomerAccounts)
				superAdminGroup.PATCH("/customers/:id", adminHandler.UpdateCustomerAccount)
				superAdminGroup.DELETE("/customers/:id", adminHandler.DeleteCustomerAccount)

				superAdminGroup.POST("/test-services", testServiceHandler.CreateTestService)
				superAdminGroup.POST("/test-services/import", testServiceHandler.ImportTestServicesExcel)

				superAdminGroup.POST("/submissions/samples/template", submissionHandler.UploadSampleTemplate)
				superAdminGroup.GET("/submissions/paid", submissionHandler.GetPaidSubmissions)
				superAdminGroup.DELETE("/submissions/:id/paid", submissionHandler.DeletePaidSubmission)

				superAdminGroup.GET("/activity-logs", activityLogHandler.GetActivityLogs)
			}

			// ADMIN
			adminGroup := protected.Group("/admin")
			adminGroup.Use(middleware.RequireRole("superadmin", "admin"))
			{

				adminGroup.GET("/customers", adminHandler.GetAllCustomers)
				adminGroup.PATCH("/customers/:id/verify", adminHandler.VerifyUser)
				adminGroup.PATCH("/customers/:id/reject", adminHandler.RejectUser)

				adminGroup.GET("/submissions", submissionHandler.GetAllSubmissions)
				adminGroup.GET("/submissions/:id", submissionHandler.GetSubmissionByID)
				adminGroup.DELETE("/submissions/:id", submissionHandler.DeleteVerifiedSubmission)
				adminGroup.PATCH("/submissions/:id/approve", submissionHandler.ApproveSubmission)
				adminGroup.PATCH("/submissions/:id/reject", submissionHandler.RejectSubmission)
				adminGroup.POST("/submissions/export", submissionHandler.ExportSubmissionsExcel)

				adminGroup.GET("/test-services", testServiceHandler.GetAllTestServices)
				adminGroup.GET("/test-services/:id", testServiceHandler.GetTestServiceByID)
				adminGroup.PATCH("/test-services/:id", testServiceHandler.UpdateTestService)
				adminGroup.DELETE("/test-services/:id", testServiceHandler.DeleteTestService)

				adminGroup.POST("/billings/:submission_id", billingHandler.CreateBilling)
				adminGroup.GET("/billings/:submission_id", billingHandler.GetBillingBySubmissionID)
				adminGroup.PATCH("/billings/:submission_id", billingHandler.UpdateBilling)
				adminGroup.PATCH("/billings/:submission_id/verify", billingHandler.VerifyPayment)
				adminGroup.PATCH("/billings/:submission_id/reject", billingHandler.RejectPayment)

				adminGroup.GET("/submissions/:id/lhu", lhuHandler.GetLHU)
				adminGroup.POST("/submissions/:id/lhu", lhuHandler.UploadLHU)
				adminGroup.GET("/bimtek-magang", bimtekMagangHandler.GetAllApplications)
				adminGroup.GET("/bimtek-magang/:id/documents/:document", bimtekMagangHandler.GetDocument)
				adminGroup.PATCH("/bimtek-magang/:id/review", bimtekMagangHandler.Review)
				adminGroup.POST("/bimtek-magang/:id/verify-with-reply-letter", bimtekMagangHandler.VerifyWithReplyLetter)
				adminGroup.POST("/bimtek-magang/:id/billing", bimtekMagangHandler.CreateBilling)
				adminGroup.GET("/bimtek-magang/:id/payment-proof", bimtekMagangHandler.GetPaymentProof)
				adminGroup.PATCH("/bimtek-magang/:id/payment/verify", bimtekMagangHandler.VerifyPayment)
				adminGroup.PATCH("/bimtek-magang/:id/payment/reject", bimtekMagangHandler.RejectPayment)
				adminGroup.DELETE("/bimtek-magang/:id", bimtekMagangHandler.DeleteApplication)
				adminGroup.POST("/bimtek-magang/:id/reply-letter", bimtekMagangHandler.SendReplyLetter)

				adminGroup.GET("/feedbacks", feedbackHandler.GetAllFeedbacks)
				adminGroup.GET("/feedbacks/:id", feedbackHandler.GetFeedbackByID)
				adminGroup.GET("/feedbacks/questions", handlers.GetAllFeedbackQuestions)
				adminGroup.POST("/feedbacks/questions", feedbackHandler.CreateFeedbackQuestion)
				adminGroup.PATCH("/feedbacks/questions/:id", handlers.UpdateFeedbackQuestion)
				adminGroup.DELETE("/feedbacks/questions/:id", handlers.DeleteFeedbackQuestion)

				adminGroup.GET("/complaints", complaintHandler.GetAllComplaints)
				adminGroup.DELETE("/complaints/:id", complaintHandler.DeleteComplaint)
				adminGroup.PATCH("/complaints/:id/respond", complaintHandler.UpdateComplaintResponse)
			}

			// CUSTOMER
			customerGroup := protected.Group("/customer")
			customerGroup.Use(middleware.RequireRole("customer"))
			{
				customerGroup.POST("/complaints", complaintHandler.CreateComplaint)
				customerGroup.GET("/complaints", complaintHandler.GetMyComplaints)
				customerGroup.PATCH("/complaints/:id/satisfaction", complaintHandler.UpdateMyComplaintSatisfaction)
				customerGroup.GET("/notifications", notificationHandler.GetMyNotifications)
				customerGroup.PATCH("/notifications/:id/read", notificationHandler.MarkNotificationAsRead)
				customerGroup.PATCH("/notifications/read-all", notificationHandler.MarkAllNotificationsAsRead)

				customerGroup.POST("/submissions", submissionHandler.CreateSubmission)
				customerGroup.GET("/submissions/draft", submissionHandler.GetSubmissionDraft)
				customerGroup.PUT("/submissions/draft", submissionHandler.SaveSubmissionDraft)
				customerGroup.DELETE("/submissions/draft", submissionHandler.DeleteSubmissionDraft)
				customerGroup.POST("/bimtek-magang", bimtekMagangHandler.Create)
				customerGroup.GET("/bimtek-magang/my", bimtekMagangHandler.GetMyApplications)
				customerGroup.GET("/bimtek-magang/holidays", bimtekMagangHandler.GetIndonesianPublicHolidays)
				customerGroup.GET("/bimtek-magang/working-days", bimtekMagangHandler.EstimateDuration)
				customerGroup.POST("/bimtek-magang/:id/payment-proof", bimtekMagangHandler.UploadPaymentProof)
				customerGroup.GET("/bimtek-magang/:id/reply-letter", bimtekMagangHandler.GetMyReplyLetter)
				customerGroup.GET("/submissions/samples/template", submissionHandler.DownloadSampleTemplate)
				customerGroup.POST("/submissions/samples/template", submissionHandler.DownloadSampleTemplateWithDropdownOptions)
				customerGroup.POST("/submissions/:submission_id/samples/import", submissionHandler.ImportSampleTemplate)
				customerGroup.GET("/submissions/my", submissionHandler.GetMySubmissions)
				customerGroup.GET("/submissions/:id", submissionHandler.GetSubmissionByIDForCustomer)
				customerGroup.PATCH("/submissions/:id", submissionHandler.UpdateSubmission)
				customerGroup.GET("/submissions/:id/tracking", submissionHandler.GetSubmissionTrackingTimeline)

				customerGroup.GET("/test-services", testServiceHandler.GetAllTestServices)
				customerGroup.GET("/test-services/:id", testServiceHandler.GetTestServiceByID)

				customerGroup.GET("/billings/:submission_id", billingHandler.GetBillingBySubmissionID)
				customerGroup.POST("/billings/:submission_id/proof", billingHandler.UploadBillingProof)

				customerGroup.GET("/submissions/:id/lhu", lhuHandler.GetLHU)
				customerGroup.GET("/submissions/:id/lhu/download", lhuHandler.DownloadLHU)
			}

		}

		api.GET("/ping", handlers.PingHandler)
	}
}

func privateBillingProofGuard() gin.HandlerFunc {
	return func(c *gin.Context) {
		if isPrivateBillingProofPath(c.Request.URL.Path) {
			c.AbortWithStatus(404)
			return
		}
		c.Next()
	}
}

func isPrivateBillingProofPath(path string) bool {
	for _, prefix := range []string{"/uploads/bimtek-magang-payment-proofs/", "/api/uploads/bimtek-magang-payment-proofs/"} {
		if path == strings.TrimSuffix(prefix, "/") || strings.HasPrefix(path, prefix) {
			return true
		}
	}
	return false
}
