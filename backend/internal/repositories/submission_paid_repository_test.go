package repositories

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"si-bvet/internal/models"

	"gorm.io/gorm"
)

func TestDeletePaidSubmissionWithAuditDeletesPaidRecords(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, _ := createSubmissionDeleteUsers(t, testDB)
	superadmin := createSubmissionDeleteSuperAdmin(t, testDB)

	submission := createSubmissionDeleteRecord(
		t, testDB, customer.ID, "processed", "/uploads/submission-attachments/paid-attachment.pdf",
	)
	sample := models.Sample{SubmissionID: submission.ID, SampleCodeCust: "PAID-SAMPLE-1", TotalSample: 1}
	if err := testDB.Create(&sample).Error; err != nil {
		t.Fatal(err)
	}
	service := models.TestService{TestName: "Paid Test", UnitLab: "Lab"}
	if err := testDB.Create(&service).Error; err != nil {
		t.Fatal(err)
	}
	if err := testDB.Create(&models.TestRequest{
		SampleID: sample.ID, TestServiceID: service.ID, PriceAtMoment: 250000,
	}).Error; err != nil {
		t.Fatal(err)
	}
	billing := models.Billing{
		SubmissionID:  submission.ID,
		PaymentStatus: "paid",
		TotalAmount:   250000,
		InvoiceDoc:    "/uploads/billing-invoices/paid-invoice.pdf",
		ProofPayment:  "/uploads/billing-proofs/paid-proof.png",
	}
	if err := testDB.Create(&billing).Error; err != nil {
		t.Fatal(err)
	}
	lhu := models.LhuDocument{SubmissionID: submission.ID, NoLhu: "LHU-PAID", FilePath: "/uploads/lhu/paid-result.pdf"}
	if err := testDB.Create(&lhu).Error; err != nil {
		t.Fatal(err)
	}

	locations, err := DeletePaidSubmissionWithAudit(
		submission.ID, superadmin.ID, superadmin.Role, "Pembersihan data lunas",
		"127.0.0.1", "DELETE", "/api/superadmin/submissions/:id/paid",
	)
	if err != nil {
		t.Fatalf("delete paid submission: %v", err)
	}
	if len(locations) != 4 {
		t.Fatalf("expected 4 related file locations, got %v", locations)
	}

	for _, model := range []interface{}{
		&models.Submission{}, &models.Sample{}, &models.TestRequest{},
		&models.Billing{}, &models.LhuDocument{},
	} {
		var count int64
		if err := testDB.Model(model).Count(&count).Error; err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Errorf("expected %T records to be deleted, got %d", model, count)
		}
	}

	var audit models.ActivityLog
	if err := testDB.First(&audit).Error; err != nil {
		t.Fatalf("read audit log: %v", err)
	}
	if audit.ActorID == nil || *audit.ActorID != superadmin.ID {
		t.Fatalf("audit actor mismatch: %+v", audit)
	}
	for _, expected := range []string{"pembayaran terverifikasi", "status_tagihan=paid", "nominal_tagihan=250000", "Alasan: Pembersihan data lunas"} {
		if !strings.Contains(audit.Activity, expected) {
			t.Errorf("audit log missing %q: %s", expected, audit.Activity)
		}
	}
}

func TestDeletePaidSubmissionWithAuditRequiresSuperAdminAndPaidBilling(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, admin := createSubmissionDeleteUsers(t, testDB)
	superadmin := createSubmissionDeleteSuperAdmin(t, testDB)

	paid := createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "")
	if err := testDB.Create(&models.Billing{SubmissionID: paid.ID, PaymentStatus: "paid"}).Error; err != nil {
		t.Fatal(err)
	}

	_, err := DeletePaidSubmissionWithAudit(
		paid.ID, admin.ID, admin.Role, "Test", "", "DELETE", "/api/superadmin/submissions/:id/paid",
	)
	if !errors.Is(err, ErrSubmissionDeleteSuperAdminOnly) {
		t.Fatalf("expected superadmin-only error, got %v", err)
	}

	unpaid := createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "")
	if err := testDB.Create(&models.Billing{SubmissionID: unpaid.ID, PaymentStatus: "unpaid"}).Error; err != nil {
		t.Fatal(err)
	}
	_, err = DeletePaidSubmissionWithAudit(
		unpaid.ID, superadmin.ID, superadmin.Role, "Test", "", "DELETE", "/api/superadmin/submissions/:id/paid",
	)
	if !errors.Is(err, ErrSubmissionPaymentNotVerified) {
		t.Fatalf("expected unpaid billing error, got %v", err)
	}

	for _, id := range []uint{paid.ID, unpaid.ID} {
		var count int64
		if err := testDB.Model(&models.Submission{}).Where("id = ?", id).Count(&count).Error; err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Errorf("submission %d should not be deleted", id)
		}
	}
}

func TestGetPaidSubmissionsPaginatedOnlyReturnsPaidBilling(t *testing.T) {
	testDB := setupSubmissionDeleteDB(t)
	customer, _ := createSubmissionDeleteUsers(t, testDB)

	paid := createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "")
	if err := testDB.Create(&models.Billing{
		SubmissionID: paid.ID, PaymentStatus: "PAID", TotalAmount: 125000,
	}).Error; err != nil {
		t.Fatal(err)
	}
	unpaid := createSubmissionDeleteRecord(t, testDB, customer.ID, "awaiting_payment", "")
	if err := testDB.Create(&models.Billing{
		SubmissionID: unpaid.ID, PaymentStatus: "unpaid", TotalAmount: 99000,
	}).Error; err != nil {
		t.Fatal(err)
	}
	createSubmissionDeleteRecord(t, testDB, customer.ID, "processed", "")
	unverifiedPaid := createSubmissionDeleteRecord(t, testDB, customer.ID, "pending_verification", "")
	if err := testDB.Create(&models.Billing{
		SubmissionID: unverifiedPaid.ID, PaymentStatus: "paid", TotalAmount: 50000,
	}).Error; err != nil {
		t.Fatal(err)
	}

	submissions, total, err := GetPaidSubmissionsPaginated(1, 10)
	if err != nil {
		t.Fatalf("get paid submissions: %v", err)
	}
	if total != 1 {
		t.Fatalf("expected total 1 paid submission, got %d", total)
	}
	if len(submissions) != 1 || submissions[0].ID != paid.ID {
		t.Fatalf("unexpected paid submissions: %+v", submissions)
	}
	if submissions[0].Billing == nil || submissions[0].Billing.PaymentStatus != "PAID" {
		t.Fatalf("expected preloaded paid billing, got %+v", submissions[0].Billing)
	}
	if submissions[0].User.ID != customer.ID {
		t.Fatalf("expected preloaded customer, got %+v", submissions[0].User)
	}
}

func createSubmissionDeleteSuperAdmin(t *testing.T, testDB *gorm.DB) models.User {
	t.Helper()
	superadmin := models.User{
		FullName: "Super Admin", Email: fmt.Sprintf("superadmin-delete-%d@example.test", time.Now().UnixNano()),
		Phone: "0800000009", PasswordHash: "hash", Role: "superadmin", IsActive: true,
	}
	if err := testDB.Create(&superadmin).Error; err != nil {
		t.Fatal(err)
	}
	return superadmin
}
