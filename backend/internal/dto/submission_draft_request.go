package dto

import "encoding/json"

type SaveSubmissionDraftRequest struct {
	Payload json.RawMessage `json:"payload" binding:"required"`
}
