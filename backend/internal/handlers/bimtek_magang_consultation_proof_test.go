package handlers

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRequiredConsultationProofAcceptsPdfAndImagesAndRejectsOtherFormats(t *testing.T) {
	tests := []struct {
		name     string
		filename string
		wantErr  bool
	}{
		{name: "PNG screenshot", filename: "consultation.png"},
		{name: "JPEG screenshot", filename: "consultation.jpg"},
		{name: "PDF document", filename: "consultation.pdf"},
		{name: "unsupported format", filename: "consultation.txt", wantErr: true},
		{name: "missing proof", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var body bytes.Buffer
			writer := multipart.NewWriter(&body)
			if tt.filename != "" {
				file, err := writer.CreateFormFile("consultation_proof", tt.filename)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := file.Write([]byte("screenshot")); err != nil {
					t.Fatal(err)
				}
			}
			if err := writer.Close(); err != nil {
				t.Fatal(err)
			}

			request := httptest.NewRequest(http.MethodPost, "/", &body)
			request.Header.Set("Content-Type", writer.FormDataContentType())
			context, _ := gin.CreateTestContext(httptest.NewRecorder())
			context.Request = request

			_, err := (&BimtekMagangHandler{}).requiredConsultationProof(context, "consultation_proof")
			if (err != nil) != tt.wantErr {
				t.Fatalf("requiredConsultationProof() error = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
