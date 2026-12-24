package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"eucli-studio-backend/internal/ebcontract"
)

func TestProviderPluginRoundTripProjection(t *testing.T) {
	raw := map[string]any{
		"id":             "p-wb",
		"name":           "WorkBuddy 主号",
		"connectionMode": "provider_plugin",
		"pluginId":       "workbuddy",
		"pluginConfig":   map[string]any{"edition": "china"},
		"models": []any{
			map[string]any{"id": "deepseek-v3", "name": "DeepSeek V3", "protocol": "openai"},
			map[string]any{"id": "claude-sonnet", "name": "Claude Sonnet", "protocol": "anthropic_latest"},
		},
		"registeredModels": []any{
			map[string]any{"id": "ds", "sourceModelId": "deepseek-v3", "protocol": "openai"},
		},
	}

	ui := toUIProvider(raw)
	if ui["connectionMode"] != "provider_plugin" || ui["pluginId"] != "workbuddy" {
		t.Fatalf("toUIProvider = %#v", ui)
	}
	cfg := objectMap(ui["pluginConfig"])
	if cfg["edition"] != "china" {
		t.Fatalf("pluginConfig = %#v", cfg)
	}
	cache := objectMap(ui["modelsCache"])
	protos := objectMap(cache["protocols"])
	if protos["deepseek-v3"] != "openai" || protos["claude-sonnet"] != "anthropic_latest" {
		t.Fatalf("modelsCache.protocols = %#v", protos)
	}

	back := fromUIProvider(ui)
	if back["connectionMode"] != "provider_plugin" || back["pluginId"] != "workbuddy" {
		t.Fatalf("fromUIProvider = %#v", back)
	}
	backCfg := objectMap(back["pluginConfig"])
	if backCfg["edition"] != "china" {
		t.Fatalf("back pluginConfig = %#v", backCfg)
	}
	models := objectList(back["models"])
	if len(models) != 2 || stringField(models[0], "protocol") != "openai" || stringField(models[1], "protocol") != "anthropic_latest" {
		t.Fatalf("back models = %#v", models)
	}
	reg := objectList(back["registeredModels"])
	if len(reg) != 1 || stringField(reg[0], "protocol") != "openai" {
		t.Fatalf("back registeredModels = %#v", reg)
	}
}

func TestListReleaseCandidatesSupportsProviderPlugin(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("kind") != ebcontract.ReleaseArtifactKindProviderPlugin {
			t.Fatalf("unexpected kind = %q", r.URL.Query().Get("kind"))
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": ebcontract.ArtifactCandidateList{
			SourceKind: string(ebcontract.KindOfficial),
			Candidates: []ebcontract.ArtifactReleaseCandidate{{
				Artifact:      ebcontract.ReleaseArtifactIdentity{Kind: ebcontract.ReleaseArtifactKindProviderPlugin, ID: "opencode-zen-free"},
				LatestVersion: "0.1.0",
				Status:        ebcontract.ReleaseCandidateStatusCompleted,
			}},
		}})
	}))
	defer server.Close()

	svc, err := newService(configuredTestStore(t, server.URL), testClientRelease(), nil)
	if err != nil {
		t.Fatalf("newService() error = %v", err)
	}
	svc.setConnectionState(runtimeBootstrap{EucliBoxReachable: true})
	list, err := svc.listReleaseCandidates(context.Background(), ebcontract.ReleaseArtifactKindProviderPlugin)
	if err != nil {
		t.Fatalf("listReleaseCandidates() error = %v", err)
	}
	if len(list.Candidates) != 1 || list.Candidates[0].Artifact.ID != "opencode-zen-free" {
		t.Fatalf("list = %#v", list)
	}
}
