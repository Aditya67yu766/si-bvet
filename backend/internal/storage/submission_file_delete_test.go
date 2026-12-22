package storage

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalDocumentStorageDeletesOnlySubmissionFiles(t *testing.T) {
	baseDir := t.TempDir()
	documentStorage := NewLocalDocumentStorage(baseDir)
	locations := []string{
		"/uploads/submission-attachments/attachment.pdf",
		"uploads/billing-proofs/proof.png",
		"internal/uploads/lhu/result.pdf",
	}
	for _, location := range locations {
		relative := filepath.ToSlash(location)
		relative = strings.TrimPrefix(relative, "/uploads/")
		relative = strings.TrimPrefix(relative, "uploads/")
		relative = strings.TrimPrefix(relative, "internal/uploads/")
		file := filepath.Join(baseDir, filepath.FromSlash(relative))
		if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("test"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	failed, err := documentStorage.DeleteSubmissionFiles(context.Background(), locations)
	if err != nil {
		t.Fatalf("delete submission files: %v", err)
	}
	if failed != 0 {
		t.Fatalf("expected no pending file deletions, got %d", failed)
	}
	for _, location := range locations {
		relative := filepath.ToSlash(location)
		relative = strings.TrimPrefix(relative, "/uploads/")
		relative = strings.TrimPrefix(relative, "uploads/")
		relative = strings.TrimPrefix(relative, "internal/uploads/")
		if _, err := os.Stat(filepath.Join(baseDir, filepath.FromSlash(relative))); !os.IsNotExist(err) {
			t.Errorf("expected %q to be deleted, stat error = %v", location, err)
		}
	}
}

func TestLocalDocumentStorageRejectsFilesOutsideSubmissionDirectories(t *testing.T) {
	baseDir := t.TempDir()
	documentStorage := NewLocalDocumentStorage(baseDir)
	protectedFile := filepath.Join(baseDir, "complaints", "complaint.pdf")
	if err := os.MkdirAll(filepath.Dir(protectedFile), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(protectedFile, []byte("protected"), 0o600); err != nil {
		t.Fatal(err)
	}

	for _, location := range []string{
		"/uploads/complaints/complaint.pdf",
		"/uploads/submission-attachments/../../complaints/complaint.pdf",
		"/uploads/submission-attachments/../../lhu/result.pdf",
		"https://storage.example/file.pdf",
	} {
		if _, err := documentStorage.DeleteSubmissionFiles(context.Background(), []string{location}); err == nil {
			t.Errorf("expected unsafe location %q to be rejected", location)
		}
	}
	if _, err := os.Stat(protectedFile); err != nil {
		t.Fatalf("protected complaint file was removed: %v", err)
	}
}

func TestLocalDocumentStorageDeletesOnlyComplaintAttachments(t *testing.T) {
	baseDir := t.TempDir()
	documentStorage := NewLocalDocumentStorage(baseDir)
	complaintFile := filepath.Join(baseDir, "complaints", "complaint.pdf")
	if err := os.MkdirAll(filepath.Dir(complaintFile), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(complaintFile, []byte("complaint"), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := documentStorage.DeleteComplaintAttachment(context.Background(), "/uploads/complaints/complaint.pdf"); err != nil {
		t.Fatalf("delete complaint attachment: %v", err)
	}
	if _, err := os.Stat(complaintFile); !os.IsNotExist(err) {
		t.Fatalf("expected complaint attachment to be deleted, stat error = %v", err)
	}

	for _, location := range []string{
		"/uploads/submission-attachments/attachment.pdf",
		"/uploads/complaints/../submission-attachments/attachment.pdf",
		"https://storage.example/complaints/attachment.pdf",
	} {
		if err := documentStorage.DeleteComplaintAttachment(context.Background(), location); err == nil {
			t.Errorf("expected unsafe complaint attachment location %q to be rejected", location)
		}
	}
}

func TestIsComplaintObjectNameRestrictsStorageDirectory(t *testing.T) {
	if !isComplaintObjectName("complaints/attachment.pdf") {
		t.Fatal("expected complaint attachment path to be accepted")
	}
	for _, name := range []string{
		"submission-attachments/attachment.pdf",
		"complaints/../submission-attachments/attachment.pdf",
		"/complaints/attachment.pdf",
		"complaints/",
	} {
		if isComplaintObjectName(name) {
			t.Errorf("expected out-of-scope path %q to be rejected", name)
		}
	}
}

func TestIsSubmissionObjectNameRestrictsStorageDirectories(t *testing.T) {
	for _, name := range []string{
		"submission-attachments/customer.pdf",
		"billing-proofs/payment.png",
		"lhu/result.pdf",
	} {
		if !isSubmissionObjectName(name) {
			t.Errorf("expected submission file path %q to be accepted", name)
		}
	}
	for _, name := range []string{
		"complaints/complaint.pdf",
		"bimtek-magang/request.pdf",
		"submission-attachments/../complaints/complaint.pdf",
		"/submission-attachments/file.pdf",
	} {
		if isSubmissionObjectName(name) {
			t.Errorf("expected out-of-scope path %q to be rejected", name)
		}
	}
}
