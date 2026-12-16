package storage

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestLocalDocumentStorageReadsSampleTemplateFromConfiguredDirectory(t *testing.T) {
	baseDir := t.TempDir()
	templateDir := filepath.Join(baseDir, "submission-sample-templates")
	if err := os.MkdirAll(templateDir, 0o700); err != nil {
		t.Fatal(err)
	}
	expected := []byte("sample-template-content")
	if err := os.WriteFile(filepath.Join(templateDir, "template.xlsx"), expected, 0o600); err != nil {
		t.Fatal(err)
	}

	documentStorage := NewLocalDocumentStorage(baseDir)
	for _, location := range []string{
		"/uploads/submission-sample-templates/template.xlsx",
		"uploads/submission-sample-templates/template.xlsx",
		"internal/uploads/submission-sample-templates/template.xlsx",
		"submission-sample-templates/template.xlsx",
	} {
		content, err := documentStorage.ReadSampleTemplateFile(context.Background(), location)
		if err != nil {
			t.Fatalf("read %q: %v", location, err)
		}
		if string(content) != string(expected) {
			t.Fatalf("unexpected content for %q: %q", location, content)
		}
	}
}

func TestLocalDocumentStorageRejectsUnsafeSampleTemplateLocations(t *testing.T) {
	baseDir := t.TempDir()
	templateDir := filepath.Join(baseDir, "submission-sample-templates")
	protectedDir := filepath.Join(baseDir, "complaints")
	for _, dir := range []string{templateDir, protectedDir} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(protectedDir, "secret.pdf"), []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(templateDir, "template.xlsx"), []byte("template"), 0o600); err != nil {
		t.Fatal(err)
	}

	documentStorage := NewLocalDocumentStorage(baseDir)
	for _, location := range []string{
		"",
		"/uploads/complaints/secret.pdf",
		"/uploads/submission-sample-templates/../../complaints/secret.pdf",
		"/uploads/submission-sample-templates/",
		"submission-sample-templates/../complaints/secret.pdf",
		"gs://bucket/submission-sample-templates/template.xlsx",
		"https://storage.example.test/submission-sample-templates/template.xlsx",
	} {
		if _, err := documentStorage.ReadSampleTemplateFile(context.Background(), location); err == nil {
			t.Errorf("expected unsafe location %q to be rejected", location)
		}
	}
}
