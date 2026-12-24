package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"eucli-studio-backend/internal/ebcontract"
)

type runtimeBootstrap struct {
	ClientVersion               string                           `json:"clientVersion"`
	ClientEucliBoxCompatibility ebcontract.EucliBoxCompatibility `json:"clientEucliBoxCompatibility"`
	EucliBoxConfigured          bool                             `json:"eucliBoxConfigured"`
	EucliBoxReachable           bool                             `json:"eucliBoxReachable"`
	EucliBoxURL                 string                           `json:"eucliBoxUrl"`
	EucliBoxVersion             string                           `json:"eucliBoxVersion,omitempty"`
	EucliBoxCompatibility       *ebcontract.CompatibilityStatus  `json:"eucliBoxCompatibility,omitempty"`
	Startup                     *ebcontract.BoxStartupStatus     `json:"startup,omitempty"`
	BusinessAvailable           bool                             `json:"businessAvailable"`
	EucliBoxIssue               string                           `json:"eucliBoxIssue,omitempty"`
}

type fetchedBootstrap struct {
	info   runtimeBootstrap
	raw    any
	probed bool
}

func (s *service) bootstrap(ctx context.Context) (runtimeBootstrap, error) {
	fetched, err := s.fetchBootstrap(ctx)
	if err != nil {
		return runtimeBootstrap{}, err
	}
	s.commitBootstrap(ctx, fetched)
	return fetched.info, nil
}

func (s *service) fetchBootstrap(ctx context.Context) (fetchedBootstrap, error) {
	cfg, err := s.config.load()
	if err != nil {
		return fetchedBootstrap{}, err
	}
	info := runtimeBootstrap{
		ClientVersion:               s.release.Version,
		ClientEucliBoxCompatibility: s.release.EucliBoxCompatibility,
		EucliBoxURL:                 cfg.EucliBoxURL,
	}
	if strings.TrimSpace(cfg.EucliBoxURL) == "" {
		info.EucliBoxIssue = "EUCLI_BOX_NOT_CONFIGURED: 请先配置业务端地址与访问 Key"
		return fetchedBootstrap{info: info}, nil
	}
	info.EucliBoxConfigured = true
	if cfg.EucliBoxDisconnected {
		info.EucliBoxIssue = "已退出当前连接，地址与 Key 已保留，点「保存并连接」即可重连。"
		return fetchedBootstrap{info: info}, nil
	}
	return s.fetchBootstrapConnected(ctx, info), nil
}

func (s *service) commitBootstrap(ctx context.Context, fetched fetchedBootstrap) {
	// 能力探测必须发生在 setConnectionState 之前：
	// healthCheck.features 依赖「当前连接身份 → box 声明了什么」，
	// 先探测再落状态，前端第一次 healthCheck 就能拿到正确的灰度集合。
	// 迁移期间网关只放行 /api/release，不在此阶段缓存空能力集。
	if fetched.probed && !isBoxMigrating(&fetched.info) {
		s.probeBoxCapabilities(ctx, connectionIdentity(&fetched.info), fetched.raw)
	}
	s.setConnectionState(fetched.info)
}

func (s *service) bootstrapConnected(ctx context.Context, info runtimeBootstrap) (runtimeBootstrap, error) {
	fetched := s.fetchBootstrapConnected(ctx, info)
	s.commitBootstrap(ctx, fetched)
	return fetched.info, nil
}

func (s *service) fetchBootstrapConnected(ctx context.Context, info runtimeBootstrap) fetchedBootstrap {
	if connection, err := s.currentBoxConnection(); err == nil {
		info.EucliBoxConfigured = true
		info.EucliBoxURL = connection.BaseURL
	}
	raw, err := s.eb.request(ctx, ebRequest{Method: "GET", Path: "/api/release", Timeout: 8000})
	if err != nil {
		info.EucliBoxIssue = err.Error()
		return fetchedBootstrap{info: info}
	}
	info.EucliBoxReachable = true
	boxRelease, err := decodeBoxRelease(raw)
	if err != nil {
		info.EucliBoxIssue = err.Error()
		return fetchedBootstrap{info: info}
	}
	info.EucliBoxVersion = boxRelease.Version
	info.EucliBoxCompatibility = boxRelease.ClientCompatibility
	info.Startup = cloneBoxStartupStatus(boxRelease.Startup)
	applyBoxReleaseAvailability(&info, boxRelease, s.release.EucliBoxCompatibility)
	return fetchedBootstrap{info: info, raw: raw, probed: true}
}

func applyBoxReleaseAvailability(info *runtimeBootstrap, boxRelease ebcontract.EucliBoxReleaseInfo, required ebcontract.EucliBoxCompatibility) {
	switch {
	case boxRelease.ClientCompatibility == nil:
		info.EucliBoxIssue = "eucli-box 未返回客户端适用判断"
	case !boxRelease.ClientCompatibility.Compatible:
		info.EucliBoxIssue = strings.TrimSpace(boxRelease.ClientCompatibility.Reason)
		if info.EucliBoxIssue == "" {
			info.EucliBoxIssue = "eucli-box 返回了不适用状态，但未提供原因"
		}
	case !sameCompatibility(boxRelease.ClientCompatibility.RequiredEucliBoxCompatibility, required):
		info.EucliBoxIssue = "eucli-box 返回的客户端适用范围与客户端发布资料不一致"
	case boxRelease.Startup != nil && !boxRelease.Startup.Ready:
		info.EucliBoxIssue = strings.TrimSpace(boxRelease.Startup.Message)
		if info.EucliBoxIssue == "" {
			info.EucliBoxIssue = "eucli-box 正在升级数据，请稍候…"
		}
	default:
		info.BusinessAvailable = true
	}
}

func decodeBoxRelease(raw any) (ebcontract.EucliBoxReleaseInfo, error) {
	payload, err := json.Marshal(raw)
	if err != nil {
		return ebcontract.EucliBoxReleaseInfo{}, fmt.Errorf("读取 eucli-box 发布结果失败：%w", err)
	}
	var info ebcontract.EucliBoxReleaseInfo
	if err := json.Unmarshal(payload, &info); err != nil {
		return ebcontract.EucliBoxReleaseInfo{}, fmt.Errorf("读取 eucli-box 发布结果失败：%w", err)
	}
	if err := ebcontract.ValidateVersion(info.Version); err != nil {
		return ebcontract.EucliBoxReleaseInfo{}, fmt.Errorf("eucli-box 返回了无效版本：%w", err)
	}
	return info, nil
}

func sameCompatibility(left ebcontract.EucliBoxCompatibility, right ebcontract.EucliBoxCompatibility) bool {
	return left.MinimumVersion == right.MinimumVersion && left.MaximumVersionExclusive == right.MaximumVersionExclusive
}

func (s *service) requireBusinessConnection() error {
	s.connectionMu.RLock()
	state := s.connectionState
	s.connectionMu.RUnlock()
	if state == nil {
		return newError("EUCLI_BOX_CONNECTION_REQUIRED", "请先检查 eucli-box 连接和版本适用状态")
	}
	if !state.BusinessAvailable {
		message := strings.TrimSpace(state.EucliBoxIssue)
		if state.Startup != nil && !state.Startup.Ready {
			if message == "" {
				message = "eucli-box 正在升级数据，请稍候完成后再操作"
			}
			return newErrorWithDetails("EUCLI_BOX_MIGRATING", message, *state)
		}
		if message == "" {
			message = "当前连接不可用于正常业务，但连接状态未提供原因"
		}
		return newErrorWithDetails("EUCLI_BOX_INCOMPATIBLE", message, *state)
	}
	return nil
}

// setConnectionState 只在「连接身份」真正变化时才重置读模型：
// bootstrap 会被反复调用，若无条件清空快照，读模型就退化成每次都重算。
func (s *service) setConnectionState(state runtimeBootstrap) {
	stored := cloneRuntimeBootstrap(state)
	s.connectionMu.Lock()
	previous := s.connectionState
	s.connectionState = &stored
	s.connectionMu.Unlock()
	identityChanged := connectionIdentityChanged(previous, &stored)
	if identityChanged {
		// 连接身份变化意味着读模型的「业务端事实」整体换代：
		// 清空所有快照并推进 epoch，避免旧连接的数据被当成新连接的事实。
		s.projection.resetReadModel()
	}
	if previous == nil || identityChanged || isBoxMigrating(previous) != isBoxMigrating(&stored) {
		s.signalConnectionChanged()
	}
}

func (s *service) clearConnectionState() {
	s.connectionMu.Lock()
	previous := s.connectionState
	s.connectionState = nil
	s.connectionMu.Unlock()
	if previous != nil {
		s.projection.resetReadModel()
	}
	s.signalConnectionChanged()
}

// connectionIdentity 只取「事实来源」的标识：地址 + 业务可用性 + 业务端版本。
// 版本号变化意味着 box 换代，缓存的实体与会话快照必须作废。
func connectionIdentity(state *runtimeBootstrap) string {
	if state == nil {
		return ""
	}
	return strings.Join([]string{
		state.EucliBoxURL,
		state.EucliBoxVersion,
		strconv.FormatBool(state.BusinessAvailable),
	}, "\x00")
}

func connectionIdentityChanged(previous *runtimeBootstrap, next *runtimeBootstrap) bool {
	return connectionIdentity(previous) != connectionIdentity(next)
}

func isBoxMigrating(state *runtimeBootstrap) bool {
	return state != nil && state.EucliBoxReachable && !state.BusinessAvailable && state.Startup != nil && !state.Startup.Ready
}

func cloneBoxStartupStatus(status *ebcontract.BoxStartupStatus) *ebcontract.BoxStartupStatus {
	if status == nil {
		return nil
	}
	copied := *status
	return &copied
}

func cloneRuntimeBootstrap(state runtimeBootstrap) runtimeBootstrap {
	state.Startup = cloneBoxStartupStatus(state.Startup)
	return state
}

func sameBoxStartupStatus(left *ebcontract.BoxStartupStatus, right *ebcontract.BoxStartupStatus) bool {
	if left == nil || right == nil {
		return left == right
	}
	return *left == *right
}

func (s *service) connectionSnapshot() *runtimeBootstrap {
	s.connectionMu.RLock()
	defer s.connectionMu.RUnlock()
	if s.connectionState == nil {
		return nil
	}
	copied := cloneRuntimeBootstrap(*s.connectionState)
	return &copied
}

func (s *service) signalConnectionChanged() {
	select {
	case s.connectionChanged <- struct{}{}:
	default:
	}
}
