// Command mock-provider-plugin is a self-contained single-binary provider plugin
// for verify-box-e2e real dual-end E2E verification.
// Zero external dependencies; speaks eucli-box provider-plugin control protocol v1
// (line-delimited JSON on stdin/stdout) plus --data-migration.
package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const (
	protocolVersion         = 1
	pluginDataMigrationFlag = "--data-migration"
	authFileName            = "auth.json"
	defaultRegion           = "cn"
)

type modelEntry struct {
	ID                     string `json:"id"`
	Name                   string `json:"name,omitempty"`
	Protocol               string `json:"protocol,omitempty"`
	SupportsReasoning      bool   `json:"supportsReasoning,omitempty"`
	DefaultReasoningEffort string `json:"defaultReasoningEffort,omitempty"`
}

type authResult struct {
	Status          string `json:"status,omitempty"`
	AuthSessionID   string `json:"authSessionId,omitempty"`
	MethodID        string `json:"methodId,omitempty"`
	VerificationURL string `json:"verificationUrl,omitempty"`
	UserCode        string `json:"userCode,omitempty"`
	Instructions    string `json:"instructions,omitempty"`
	Authenticated   bool   `json:"authenticated,omitempty"`
	AccountLabel    string `json:"accountLabel,omitempty"`
	Message         string `json:"message,omitempty"`
}

type message struct {
	ProtocolVersion int                 `json:"protocolVersion"`
	Type            string              `json:"type"`
	RequestID       string              `json:"requestId,omitempty"`
	Sequence        uint64              `json:"sequence,omitempty"`
	PluginID        string              `json:"pluginId,omitempty"`
	InstanceID      string              `json:"instanceId,omitempty"`
	InstanceDataDir string              `json:"instanceDataDir,omitempty"`
	InstanceConfig  map[string]any      `json:"instanceConfig,omitempty"`
	ModelID         string              `json:"modelId,omitempty"`
	Protocol        string              `json:"protocol,omitempty"`
	Stream          bool                `json:"stream,omitempty"`
	BodyBase64      string              `json:"bodyBase64,omitempty"`
	StatusCode      int                 `json:"statusCode,omitempty"`
	ResponseHeaders map[string][]string `json:"responseHeaders,omitempty"`
	DataBase64      string              `json:"dataBase64,omitempty"`
	Status          string              `json:"status,omitempty"`
	Error           string              `json:"error,omitempty"`
	Models          []modelEntry        `json:"models,omitempty"`
	MethodID        string              `json:"methodId,omitempty"`
	AuthSessionID   string              `json:"authSessionId,omitempty"`
	Auth            *authResult         `json:"auth,omitempty"`
}

type persistedAuth struct {
	AccountLabel string `json:"accountLabel"`
	MethodID     string `json:"methodId"`
}

type authSession struct {
	region   string
	methodID string
}

type server struct {
	enc      *json.Encoder
	writeMu  sync.Mutex
	stateMu  sync.Mutex
	sessions map[string]authSession
}

func newServer() *server {
	return &server{
		enc:      json.NewEncoder(os.Stdout),
		sessions: make(map[string]authSession),
	}
}

func main() {
	if len(os.Args) >= 3 && os.Args[1] == pluginDataMigrationFlag {
		if err := runDataMigration(os.Args[2]); err != nil {
			_, _ = fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	newServer().serve(json.NewDecoder(os.Stdin))
}

func runDataMigration(dataDir string) error {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return err
	}
	_, err := fmt.Fprintln(os.Stdout, `{"status":"success","migrationState":"data-unchanged"}`)
	return err
}

func (s *server) send(msg message) {
	msg.ProtocolVersion = protocolVersion
	s.writeMu.Lock()
	_ = s.enc.Encode(msg)
	s.writeMu.Unlock()
}

func (s *server) serve(dec *json.Decoder) {
	for {
		var req message
		if err := dec.Decode(&req); err != nil {
			return
		}
		if s.dispatch(req) {
			return
		}
	}
}

func (s *server) dispatch(req message) bool {
	switch req.Type {
	case "hello":
		s.send(message{Type: "ready", PluginID: req.PluginID})
	case "ping":
		s.send(message{Type: "pong", Sequence: req.Sequence})
	case "stop":
		return true
	case "cancel":
		return false
	case "auth_status":
		s.handleAuthStatus(req)
	case "auth_start":
		s.handleAuthStart(req)
	case "auth_poll":
		s.handleAuthPoll(req)
	case "auth_logout":
		s.handleAuthLogout(req)
	case "list_models":
		s.handleListModels(req)
	case "http_request":
		go s.handleHTTPRequest(req)
	default:
		s.send(message{
			Type:      "event",
			RequestID: req.RequestID,
			Status:    "error",
			Error:     "unsupported message type: " + req.Type,
		})
	}
	return false
}

func (s *server) handleAuthStatus(req message) {
	saved, ok := readSavedAuth(req.InstanceDataDir)
	if !ok {
		s.send(message{
			Type:      "auth_result",
			RequestID: req.RequestID,
			Status:    "success",
			Auth:      &authResult{Authenticated: false, Message: "未登录"},
		})
		return
	}
	s.send(message{
		Type:      "auth_result",
		RequestID: req.RequestID,
		Status:    "success",
		Auth: &authResult{
			Authenticated: true,
			AccountLabel:  saved.AccountLabel,
			MethodID:      saved.MethodID,
		},
	})
}

func (s *server) handleAuthStart(req message) {
	region := regionFromConfig(req.InstanceConfig)
	methodID := strings.TrimSpace(req.MethodID)
	if methodID == "" {
		methodID = "browser"
	}
	sessionID := "e2e-plugin-auth-" + strings.TrimSpace(req.InstanceID) + "-" + methodID
	s.stateMu.Lock()
	s.sessions[sessionID] = authSession{region: region, methodID: methodID}
	s.stateMu.Unlock()

	s.send(message{
		Type:      "auth_result",
		RequestID: req.RequestID,
		Status:    "success",
		Auth: &authResult{
			Status:          "pending",
			AuthSessionID:   sessionID,
			MethodID:        methodID,
			VerificationURL: "https://e2e-mock-provider.local/auth?sid=" + sessionID,
			UserCode:        "E2E-MOCK",
			Instructions:    "Deterministic E2E mock browser login",
		},
	})
}

func (s *server) handleAuthPoll(req message) {
	s.stateMu.Lock()
	session, ok := s.sessions[req.AuthSessionID]
	s.stateMu.Unlock()
	if !ok {
		s.send(message{
			Type:      "auth_result",
			RequestID: req.RequestID,
			Status:    "error",
			Error:     "unknown auth session: " + req.AuthSessionID,
		})
		return
	}
	label := fmt.Sprintf("e2e-user@%s:%s", session.region, strings.TrimSpace(req.InstanceID))
	if err := writeSavedAuth(req.InstanceDataDir, persistedAuth{
		AccountLabel: label,
		MethodID:     session.methodID,
	}); err != nil {
		s.send(message{
			Type:      "auth_result",
			RequestID: req.RequestID,
			Status:    "error",
			Error:     "persist auth failed: " + err.Error(),
		})
		return
	}
	s.send(message{
		Type:      "auth_result",
		RequestID: req.RequestID,
		Status:    "success",
		Auth: &authResult{
			Status:        "completed",
			AuthSessionID: req.AuthSessionID,
			MethodID:      session.methodID,
			Authenticated: true,
			AccountLabel:  label,
		},
	})
}

func (s *server) handleAuthLogout(req message) {
	_ = os.Remove(filepath.Join(req.InstanceDataDir, authFileName))
	s.send(message{
		Type:      "auth_result",
		RequestID: req.RequestID,
		Status:    "success",
		Auth:      &authResult{Authenticated: false},
	})
}

func (s *server) handleListModels(req message) {
	s.send(message{
		Type:      "models_result",
		RequestID: req.RequestID,
		Status:    "success",
		Models: []modelEntry{
			{
				ID:                     "e2e-plugin-fast",
				Name:                   "E2E Plugin Fast",
				Protocol:               "openai",
				SupportsReasoning:      true,
				DefaultReasoningEffort: "medium",
			},
		},
	})
}

func (s *server) handleHTTPRequest(req message) {
	region := regionFromConfig(req.InstanceConfig)
	text := fmt.Sprintf("e2e-plugin-openai-ok:%s:%s", req.ModelID, region)
	if !req.Stream {
		payload, _ := json.Marshal(map[string]any{
			"id":     "chatcmpl-e2e-plugin-1",
			"object": "chat.completion",
			"model":  req.ModelID,
			"choices": []map[string]any{{
				"index":         0,
				"message":       map[string]any{"role": "assistant", "content": text},
				"finish_reason": "stop",
			}},
			"usage": map[string]any{"prompt_tokens": 8, "completion_tokens": 6, "total_tokens": 14},
		})
		s.send(message{
			Type:            "http_response",
			RequestID:       req.RequestID,
			Status:          "success",
			StatusCode:      200,
			ResponseHeaders: map[string][]string{"Content-Type": {"application/json"}},
			BodyBase64:      base64.StdEncoding.EncodeToString(payload),
		})
		return
	}

	s.send(message{
		Type:            "http_head",
		RequestID:       req.RequestID,
		StatusCode:      200,
		ResponseHeaders: map[string][]string{"Content-Type": {"text/event-stream"}},
	})
	chunkPayload, _ := json.Marshal(map[string]any{
		"id":     "chatcmpl-e2e-plugin-stream",
		"object": "chat.completion.chunk",
		"model":  req.ModelID,
		"choices": []map[string]any{{
			"index":         0,
			"delta":         map[string]any{"role": "assistant", "content": text},
			"finish_reason": "stop",
		}},
	})
	for _, frame := range []string{"data: " + string(chunkPayload) + "\n\n", "data: [DONE]\n\n"} {
		s.send(message{
			Type:       "http_chunk",
			RequestID:  req.RequestID,
			DataBase64: base64.StdEncoding.EncodeToString([]byte(frame)),
		})
	}
	s.send(message{
		Type:      "http_end",
		RequestID: req.RequestID,
		Status:    "success",
	})
}

func regionFromConfig(cfg map[string]any) string {
	if raw, ok := cfg["region"].(string); ok && strings.TrimSpace(raw) != "" {
		return strings.TrimSpace(raw)
	}
	return defaultRegion
}

func readSavedAuth(instanceDir string) (persistedAuth, bool) {
	if strings.TrimSpace(instanceDir) == "" {
		return persistedAuth{}, false
	}
	raw, err := os.ReadFile(filepath.Join(instanceDir, authFileName))
	if err != nil {
		return persistedAuth{}, false
	}
	var saved persistedAuth
	if err := json.Unmarshal(raw, &saved); err != nil {
		return persistedAuth{}, false
	}
	return saved, true
}

func writeSavedAuth(instanceDir string, saved persistedAuth) error {
	if err := os.MkdirAll(instanceDir, 0o755); err != nil {
		return err
	}
	payload, err := json.MarshalIndent(saved, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(instanceDir, authFileName), append(payload, '\n'), 0o600)
}
