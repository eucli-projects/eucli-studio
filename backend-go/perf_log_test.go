package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// perfLogFileNames 直接读磁盘，不复用 store 的扫描逻辑：
// 测试要验证的是「磁盘上真实剩了什么」，不是 store 自己以为剩了什么。
func perfLogFileNames(t *testing.T, dataDir string) []string {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(dataDir, perfLogDirName))
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		t.Fatalf("ReadDir(%s) error = %v", perfLogDirName, err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() && isPerfLogFileName(entry.Name()) {
			names = append(names, entry.Name())
		}
	}
	return names
}

func mustAppendPerfLog(t *testing.T, store *perfLogStore, lines []string, limits perfLogLimits) perfLogAppendResult {
	t.Helper()
	result, err := store.append(lines, limits)
	if err != nil {
		t.Fatalf("perfLogStore.append() error = %v", err)
	}
	return result
}

// perfLogPaddedLine 造一条长度正好为 lineBytes 的合法观测行：
// 内容没有意义，只用来把文件推到轮转 / 淘汰的配额边界上。
func perfLogPaddedLine(lineBytes int) string {
	return `{"pad":"` + strings.Repeat("x", lineBytes-len(`{"pad":""}`)) + `"}`
}

// perfLogBulkLines 造出总量约 totalBytes 的合法行序列。
func perfLogBulkLines(totalBytes int, lineBytes int) []string {
	count := totalBytes / lineBytes
	lines := make([]string, 0, count)
	for index := 0; index < count; index++ {
		lines = append(lines, perfLogPaddedLine(lineBytes))
	}
	return lines
}

// writePerfLogSeeds 直接往目录里放「上一次运行留下的日志」：
// 淘汰要看的是磁盘上的既有事实，不能靠 store 自己写出来才作数。
func writePerfLogSeeds(t *testing.T, dataDir string, names []string, content []byte) {
	t.Helper()
	perfDir := filepath.Join(dataDir, perfLogDirName)
	if err := os.MkdirAll(perfDir, 0o755); err != nil {
		t.Fatalf("MkdirAll(%s) error = %v", perfDir, err)
	}
	now := time.Now()
	for index, name := range names {
		path := filepath.Join(perfDir, name)
		if err := os.WriteFile(path, content, 0o600); err != nil {
			t.Fatalf("WriteFile(%s) error = %v", name, err)
		}
		// modtime 依次变新：淘汰顺序完全由它决定。
		modTime := now.Add(-time.Duration(len(names)-index) * time.Hour)
		if err := os.Chtimes(path, modTime, modTime); err != nil {
			t.Fatalf("Chtimes(%s) error = %v", name, err)
		}
	}
}

func TestPerfLogAppendWritesLinesVerbatim(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	lines := []string{`{"event":"first","ms":1}`, `{"event":"second","ms":2}`}

	result := mustAppendPerfLog(t, store, lines, defaultPerfLogLimits())
	if result.Written != 2 || result.Dropped != 0 {
		t.Fatalf("append result = %+v, want written=2 dropped=0", result)
	}
	// 回执只给文件名，前端不该从 append 里学到磁盘布局。
	if strings.ContainsAny(result.File, `/\`) {
		t.Fatalf("append result file = %q, want bare file name", result.File)
	}
	payload, err := os.ReadFile(filepath.Join(dataDir, perfLogDirName, result.File))
	if err != nil {
		t.Fatalf("ReadFile(perf log) error = %v", err)
	}
	want := strings.Join(lines, "\n") + "\n"
	if string(payload) != want {
		t.Fatalf("perf log content = %q, want %q", string(payload), want)
	}
	if result.Bytes != len(want) {
		t.Fatalf("append result bytes = %d, want %d", result.Bytes, len(want))
	}
}

// TestPerfLogRotationFollowsQuota 验证单文件上限由总配额推导：
// 同样写 1.2MB，小配额（总量 4MB → 单文件 1MB）已经换过文件，
// 默认配额（总量 256MB → 单文件 16MB）连一次轮转都用不着。
// 两条分支必须在同一个用例里对比，否则「更早」这件事无从断言。
func TestPerfLogRotationFollowsQuota(t *testing.T) {
	if got := perfLogFileLimitFor(defaultPerfLogLimits()); got != perfLogMaxFileBytes {
		t.Fatalf("默认配额的轮转大小 = %d, want 夹取上限 %d", got, perfLogMaxFileBytes)
	}
	smallLimits := defaultPerfLogLimits()
	smallLimits.maxTotalBytes = 4 << 20
	if got := perfLogFileLimitFor(smallLimits); got != perfLogMinFileBytes {
		t.Fatalf("4MB 配额的轮转大小 = %d, want 夹取下限 %d", got, perfLogMinFileBytes)
	}

	totalWritten := 400 << 10
	lines := perfLogBulkLines(totalWritten, 4000)
	appendThrice := func(store *perfLogStore, limits perfLogLimits) []string {
		files := make([]string, 0, 3)
		for index := 0; index < 3; index++ {
			files = append(files, mustAppendPerfLog(t, store, lines, limits).File)
		}
		return files
	}

	smallDir := t.TempDir()
	smallFiles := appendThrice(newPerfLogStore(smallDir), smallLimits)
	if smallFiles[0] != smallFiles[1] {
		t.Fatalf("1MB 上限内两次写入应落在同一个文件: %v", smallFiles)
	}
	if smallFiles[2] == smallFiles[1] {
		t.Fatalf("写满 1MB 后必须换新文件: %v", smallFiles)
	}
	if names := perfLogFileNames(t, smallDir); len(names) != 2 {
		t.Fatalf("小配额下文件数 = %v, want 2（轮转已发生）", names)
	}

	defaultDir := t.TempDir()
	defaultFiles := appendThrice(newPerfLogStore(defaultDir), defaultPerfLogLimits())
	if defaultFiles[0] != defaultFiles[2] {
		t.Fatalf("默认 16MB 上限下同样字节数不该轮转: %v", defaultFiles)
	}
	if names := perfLogFileNames(t, defaultDir); len(names) != 1 {
		t.Fatalf("默认配额下文件数 = %v, want 1（还没到 16MB）", names)
	}
}

// TestPerfLogAppendPrunesByFileCount 验证淘汰：从最旧开始删，
// 直到同时满足三维策略。当前文件是「最后候选」——只要还有更旧的可以删，
// 就不该动它（本用例里当前文件最新，因此会稳稳活下来）。
func TestPerfLogAppendPrunesByFileCount(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	perfDir := filepath.Join(dataDir, perfLogDirName)
	seeds := []string{
		"perf-20240101-000000-0.jsonl",
		"perf-20240101-000001-0.jsonl",
		"perf-20240101-000002-0.jsonl",
		"perf-20240101-000003-0.jsonl",
	}
	writePerfLogSeeds(t, dataDir, seeds, []byte("{\"seed\":true}\n"))

	limits := defaultPerfLogLimits()
	limits.maxFiles = 2
	result := mustAppendPerfLog(t, store, []string{`{"event":"append"}`}, limits)

	names := perfLogFileNames(t, dataDir)
	if len(names) != limits.maxFiles {
		t.Fatalf("perf log files = %v, want %d files after prune", names, limits.maxFiles)
	}
	if _, err := os.Stat(filepath.Join(perfDir, result.File)); err != nil {
		t.Fatalf("current file %q must survive prune: %v", result.File, err)
	}
	for _, removed := range seeds[:3] {
		if _, err := os.Stat(filepath.Join(perfDir, removed)); !os.IsNotExist(err) {
			t.Fatalf("oldest file %q still on disk, stat error = %v", removed, err)
		}
	}
	if _, err := os.Stat(filepath.Join(perfDir, seeds[3])); err != nil {
		t.Fatalf("newest seed %q should be kept: %v", seeds[3], err)
	}
}

// TestPerfLogStatusPrunesWithoutAppend 验证「只调 status 也能收敛」：
// 用户关掉记录之后不再有 append，打开面板（status）是唯一还可能清理磁盘的时机，
// 而且它必须按最后一次写入用的那份配额收敛，不能另取一套默认值。
func TestPerfLogStatusPrunesWithoutAppend(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	perfDir := filepath.Join(dataDir, perfLogDirName)
	limits := defaultPerfLogLimits()
	limits.maxTotalBytes = 1 << 20
	current := mustAppendPerfLog(t, store, []string{`{"event":"policy-seed"}`}, limits)

	// 三个 400KB 的旧文件：连同当前文件一起超过 1MB 总量。
	seeds := []string{
		"perf-20240101-000000-0.jsonl",
		"perf-20240101-000001-0.jsonl",
		"perf-20240101-000002-0.jsonl",
	}
	writePerfLogSeeds(t, dataDir, seeds, []byte(strings.Join(perfLogBulkLines(400<<10, 4000), "\n")+"\n"))

	status, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(perfDir, seeds[0])); !os.IsNotExist(err) {
		t.Fatalf("最旧的 %q 应被 status 淘汰掉, stat error = %v", seeds[0], err)
	}
	for _, kept := range seeds[1:] {
		if _, err := os.Stat(filepath.Join(perfDir, kept)); err != nil {
			t.Fatalf("较新的 %q 不该被删: %v", kept, err)
		}
	}
	if status.Files != 3 {
		t.Fatalf("status.files = %d, want 3（两个旧文件 + 当前文件）", status.Files)
	}
	if status.Bytes > limits.maxTotalBytes {
		t.Fatalf("status.bytes = %d, want <= %d（淘汰后必须回到配额内）", status.Bytes, limits.maxTotalBytes)
	}
	if status.CurrentFile != current.File {
		t.Fatalf("status.currentFile = %q, want %q", status.CurrentFile, current.File)
	}
}

// TestPerfLogPruneDeletesCurrentFileWhenAloneOverQuota 验证「允许删当前文件」：
// 删到只剩它仍然超限时，留着它就等于让总量长期超限。
func TestPerfLogPruneDeletesCurrentFileWhenAloneOverQuota(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	perfDir := filepath.Join(dataDir, perfLogDirName)
	// 单文件上限被夹到 1MB，而总量只有 512KB：一个文件就能顶穿总量。
	limits := defaultPerfLogLimits()
	limits.maxTotalBytes = 512 << 10
	lines := perfLogBulkLines(300<<10, 4000)

	first := mustAppendPerfLog(t, store, lines, limits)
	second := mustAppendPerfLog(t, store, lines, limits)
	if second.File != first.File {
		t.Fatalf("1MB 单文件上限内两次写入应落在同一个文件: %q vs %q", second.File, first.File)
	}

	// 磁盘上此时只有这一个文件（600KB）且已超过 512KB 总量：它必须被删掉。
	status, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if status.Files != 0 || status.Bytes != 0 || status.CurrentFile != "" {
		t.Fatalf("status = %+v, want 空（当前文件已被淘汰）", status)
	}
	if names := perfLogFileNames(t, dataDir); len(names) != 0 {
		t.Fatalf("磁盘上不该再有日志文件, got %v", names)
	}

	// 当前文件名字已被清空：下一次 append 必须能新建文件，而不是继续往那个被删掉的名字里写。
	third := mustAppendPerfLog(t, store, []string{`{"event":"after-delete"}`}, limits)
	if third.File == "" {
		t.Fatal("淘汰掉当前文件后，append 必须新建文件")
	}
	payload, err := os.ReadFile(filepath.Join(perfDir, third.File))
	if err != nil {
		t.Fatalf("ReadFile(%s) error = %v", third.File, err)
	}
	if string(payload) != "{\"event\":\"after-delete\"}\n" {
		t.Fatalf("新文件内容 = %q, want 只有这一条", string(payload))
	}
	recovered, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if recovered.Files != 1 || recovered.CurrentFile != third.File {
		t.Fatalf("status = %+v, want 1 file 且 currentFile = %q", recovered, third.File)
	}
}

// blockPerfLogWrite 用一个「和当前文件同名的目录」占住落点：
// 目录在任何平台都能建出来，而把它当文件打开在任何平台都会失败。
// 这样「写盘失败」是可复现的事实，而不是靠权限位去撞运气。
func blockPerfLogWrite(t *testing.T, store *perfLogStore) {
	t.Helper()
	if err := os.MkdirAll(store.dir, 0o755); err != nil {
		t.Fatalf("MkdirAll(%s) error = %v", store.dir, err)
	}
	const blocked = "perf-blocked.jsonl"
	if err := os.MkdirAll(filepath.Join(store.dir, blocked), 0o755); err != nil {
		t.Fatalf("MkdirAll(%s) error = %v", blocked, err)
	}
	store.currentName = blocked
}

// TestPerfLogLastErrorCarriesTimestamp 验证面板上的错误带「什么时候发生的」：
// 只有原因没有时间，早已不再复现的旧错误会一直挂着像是新问题。
func TestPerfLogLastErrorCarriesTimestamp(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	blockPerfLogWrite(t, store)

	startedAt := time.Now().UnixMilli()
	if _, err := store.append([]string{`{"event":"fail"}`}, defaultPerfLogLimits()); err == nil {
		t.Fatal("写入落在目录上必须失败")
	}
	failed, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if failed.LastError == "" {
		t.Fatal("写盘失败必须留在 lastError 里，而不是只回给调用方")
	}
	if failed.LastErrorAt < startedAt || failed.LastErrorAt > time.Now().UnixMilli() {
		t.Fatalf("status.lastErrorAt = %d, want 落在 [%d, now] 之间", failed.LastErrorAt, startedAt)
	}

	// 恢复可写：下一次写成功必须把错误与时间一起清掉。
	if err := os.Remove(filepath.Join(store.dir, store.currentName)); err != nil {
		t.Fatalf("Remove(blocked) error = %v", err)
	}
	store.currentName = ""
	mustAppendPerfLog(t, store, []string{`{"event":"ok"}`}, defaultPerfLogLimits())
	recovered, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if recovered.LastError != "" || recovered.LastErrorAt != 0 {
		t.Fatalf("写成功之后 lastError = %q / lastErrorAt = %d, want 两者一起清空", recovered.LastError, recovered.LastErrorAt)
	}
}

// TestPerfLogStatusFailureDoesNotPolluteLastError 验证「查不动」不会被伪装成「写失败」：
// lastError 只描述写盘 / 淘汰，查询自身的问题必须原样回给调用方。
func TestPerfLogStatusFailureDoesNotPolluteLastError(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	blockPerfLogWrite(t, store)
	if _, err := store.append([]string{`{"event":"fail"}`}, defaultPerfLogLimits()); err == nil {
		t.Fatal("写入落在目录上必须失败")
	}
	failed, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if failed.LastError == "" {
		t.Fatal("写盘失败必须留在 lastError 里")
	}

	// 把落点换成一个必然扫描失败的路径：Windows 下「把目录换成普通文件」会被当成「不存在」，
	// 只有非法路径能稳定造出 ENOENT 以外的扫描错误，所以这里直接换掉路径本身。
	realDir := store.dir
	store.dir = "bad\x00perf-logs"
	if _, err := store.status(); err == nil {
		t.Fatal("扫描失败时 status 必须失败，而不是假装目录是空的")
	}

	// 恢复路径：刚才那次查询失败不该覆盖写盘失败的原因与时间。
	store.dir = realDir
	restored, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if restored.LastError != failed.LastError || restored.LastErrorAt != failed.LastErrorAt {
		t.Fatalf("status 查询失败污染了 lastError: %+v, want %+v", restored, failed)
	}
}

func TestPerfLogClearRemovesOnlyOwnFiles(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	perfDir := filepath.Join(dataDir, perfLogDirName)
	if err := os.MkdirAll(perfDir, 0o755); err != nil {
		t.Fatalf("MkdirAll(%s) error = %v", perfDir, err)
	}
	// 同目录下别人的文件：清空日志不该连带删掉。
	foreign := filepath.Join(perfDir, "keep-me.txt")
	if err := os.WriteFile(foreign, []byte("x"), 0o600); err != nil {
		t.Fatalf("WriteFile(%s) error = %v", foreign, err)
	}
	mustAppendPerfLog(t, store, []string{`{"event":"before-clear"}`}, defaultPerfLogLimits())
	before, err := store.status()
	if err != nil {
		t.Fatalf("status() error = %v", err)
	}
	if before.Files != 1 {
		t.Fatalf("status.files before clear = %d, want 1", before.Files)
	}

	cleared, err := store.clear()
	if err != nil {
		t.Fatalf("clear() error = %v", err)
	}
	if cleared.Removed != before.Files || cleared.Bytes != before.Bytes {
		t.Fatalf("clear result = %+v, want %d files / %d bytes", cleared, before.Files, before.Bytes)
	}
	after, err := store.status()
	if err != nil {
		t.Fatalf("status() after clear error = %v", err)
	}
	if after.Files != 0 || after.Bytes != 0 || after.CurrentFile != "" || after.LastError != "" {
		t.Fatalf("status after clear = %+v, want empty", after)
	}
	if _, err := os.Stat(foreign); err != nil {
		t.Fatalf("foreign file must survive clear: %v", err)
	}
	// 清空之后还能继续写：当前文件名已重置。
	if result := mustAppendPerfLog(t, store, []string{`{"event":"after-clear"}`}, defaultPerfLogLimits()); result.File == "" {
		t.Fatal("append after clear must create a fresh file")
	}
}

// TestPerfLogAppendSkipsInvalidLines 验证单行脏数据只丢自己：
// 整批失败会让同批的健康样本一起丢失。
func TestPerfLogAppendSkipsInvalidLines(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	lines := []string{
		`{"event":"ok"}`,
		"not-json",
		"",
		"{\"event\":\"newline\"}\n",
		`{"pad":"` + strings.Repeat("x", perfLogMaxLineBytes) + `"}`,
	}

	result := mustAppendPerfLog(t, store, lines, defaultPerfLogLimits())
	if result.Written != 1 || result.Dropped != 4 {
		t.Fatalf("append result = %+v, want written=1 dropped=4", result)
	}
	payload, err := os.ReadFile(filepath.Join(dataDir, perfLogDirName, result.File))
	if err != nil {
		t.Fatalf("ReadFile(perf log) error = %v", err)
	}
	if string(payload) != "{\"event\":\"ok\"}\n" {
		t.Fatalf("perf log content = %q, want only the valid line", string(payload))
	}
}

// TestPerfLogEmptyBatchIsRejectedAtHandler 钉住「空批次」的判定点：
// 请求契约（至少一条）由 handler 负责拒绝，store 只保证「没有内容就不创建空文件」。
func TestPerfLogEmptyBatchIsRejectedAtHandler(t *testing.T) {
	dataDir := t.TempDir()
	store := newPerfLogStore(dataDir)
	result, err := store.append(nil, defaultPerfLogLimits())
	if err != nil {
		t.Fatalf("store.append(nil) error = %v", err)
	}
	if result.File != "" || result.Written != 0 {
		t.Fatalf("store.append(nil) = %+v, want no file", result)
	}
	if names := perfLogFileNames(t, dataDir); len(names) != 0 {
		t.Fatalf("empty batch must not create files, got %v", names)
	}

	config, err := newConfigStore(t.TempDir())
	if err != nil {
		t.Fatalf("newConfigStore() error = %v", err)
	}
	svc, err := newService(config, testClientRelease(), nil)
	if err != nil {
		t.Fatalf("newService() error = %v", err)
	}
	if _, err := svc.appendPerfLog(nil); err == nil {
		t.Fatal("appendPerfLog with empty lines must fail instead of pretending success")
	}
}

func TestResolvePerfLogLimits(t *testing.T) {
	defaults, err := resolvePerfLogLimits(nil)
	if err != nil {
		t.Fatalf("resolvePerfLogLimits(nil) error = %v", err)
	}
	if defaults != defaultPerfLogLimits() {
		t.Fatalf("resolvePerfLogLimits(nil) = %+v, want defaults", defaults)
	}

	zero := 0
	if _, err := resolvePerfLogLimits(&perfLogLimitsPayload{MaxFiles: &zero}); err == nil {
		t.Fatal("limits.maxFiles = 0 must be rejected, not silently mean 'unbounded'")
	}
	negative := -1
	if _, err := resolvePerfLogLimits(&perfLogLimitsPayload{MaxTotalMb: &negative}); err == nil {
		t.Fatal("limits.maxTotalMb < 0 must be rejected")
	}

	// 只下发一个维度时，其余维度保持默认：未下发与下发 0 是两件事。
	maxFiles := 2
	maxAgeDays := 7
	limits, err := resolvePerfLogLimits(&perfLogLimitsPayload{MaxFiles: &maxFiles, MaxAgeDays: &maxAgeDays})
	if err != nil {
		t.Fatalf("resolvePerfLogLimits(partial) error = %v", err)
	}
	if limits.maxFiles != 2 || limits.maxAge != 7*24*time.Hour {
		t.Fatalf("resolved limits = %+v", limits)
	}
	if limits.maxTotalBytes != defaults.maxTotalBytes {
		t.Fatalf("maxTotalBytes = %d, want default %d", limits.maxTotalBytes, defaults.maxTotalBytes)
	}
}

// TestPerfLogDispatchStaysLocalWithoutBusinessConnection 验证 perfLog 在本机侧闭环：
// 未连接 eucli-box 也能写 / 查 / 清，且非 perfLog 方法与未知 perfLog 方法各走原路。
func TestPerfLogDispatchStaysLocalWithoutBusinessConnection(t *testing.T) {
	config, err := newConfigStore(t.TempDir())
	if err != nil {
		t.Fatalf("newConfigStore() error = %v", err)
	}
	svc, err := newService(config, testClientRelease(), nil)
	if err != nil {
		t.Fatalf("newService() error = %v", err)
	}
	ctx := context.Background()

	appendParams, err := json.Marshal(map[string]any{
		"lines":  []string{`{"event":"dispatch"}`},
		"limits": map[string]any{"maxFiles": 2},
	})
	if err != nil {
		t.Fatalf("Marshal(append params) error = %v", err)
	}
	appendResult, err := svc.dispatch(ctx, perfLogMethodAppend, appendParams)
	if err != nil {
		t.Fatalf("dispatch(%s) error = %v", perfLogMethodAppend, err)
	}
	appended, ok := appendResult.(perfLogAppendResult)
	if !ok {
		t.Fatalf("dispatch(%s) result = %#v, want perfLogAppendResult", perfLogMethodAppend, appendResult)
	}
	if appended.Written != 1 || appended.Dropped != 0 {
		t.Fatalf("append result = %+v", appended)
	}

	statusResult, err := svc.dispatch(ctx, perfLogMethodStatus, nil)
	if err != nil {
		t.Fatalf("dispatch(%s) error = %v", perfLogMethodStatus, err)
	}
	status, ok := statusResult.(perfLogStatus)
	if !ok {
		t.Fatalf("dispatch(%s) result = %#v, want perfLogStatus", perfLogMethodStatus, statusResult)
	}
	if want := filepath.Join(config.dataDir(), perfLogDirName); status.Dir != want {
		t.Fatalf("status.dir = %q, want %q", status.Dir, want)
	}
	if status.Files != 1 || status.CurrentFile != appended.File || status.LastError != "" {
		t.Fatalf("status = %+v, want 1 file and current %q", status, appended.File)
	}

	clearResult, err := svc.dispatch(ctx, perfLogMethodClear, nil)
	if err != nil {
		t.Fatalf("dispatch(%s) error = %v", perfLogMethodClear, err)
	}
	cleared, ok := clearResult.(perfLogClearResult)
	if !ok || cleared.Removed != 1 {
		t.Fatalf("dispatch(%s) result = %#v, want removed=1", perfLogMethodClear, clearResult)
	}

	// 未知 perfLog 方法必须在本地分发阶段就被拒绝。
	if _, err := svc.dispatch(ctx, "aiChat.perfLog.unknown", nil); err == nil {
		t.Fatal("unknown aiChat.perfLog.* method must fail")
	} else {
		var coded codedError
		if !errors.As(err, &coded) || coded.Code() != "METHOD_NOT_FOUND" {
			t.Fatalf("unknown aiChat.perfLog.* error = %v, want METHOD_NOT_FOUND", err)
		}
	}
	// 非 perfLog 前缀不能被他吞掉，必须交回通用分发。
	if handled, _, _ := svc.handlePerfLog("aiChat.storageGet", nil); handled {
		t.Fatal("handlePerfLog must not claim non-perfLog methods")
	}
}
