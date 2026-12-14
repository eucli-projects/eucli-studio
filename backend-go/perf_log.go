package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// 性能观测日志落在客户端数据目录：<dataDir>/perf-logs/perf-<时间戳>-<序号>.jsonl。
//
// 它只记录「本机发生了什么」，不参与业务投影、也不上传 eucli-box：
// 观测数据恰恰要在连不上业务端时也能落地，否则最需要它的时候反而没有日志。
const (
	perfLogDirName    = "perf-logs"
	perfLogFilePrefix = "perf-"
	perfLogFileSuffix = ".jsonl"

	// 单文件上限不再写死成单值，而是由总配额推导（见 perfLogFileLimitFor），
	// 这里只保留夹取区间：
	//   下限 1MB —— 再小的文件会让「文件数上限」先于「总量上限」耗尽，日志碎且难翻看；
	//   上限 16MB —— 再大就失去轮转的意义，编辑器 / tail 打开一个巨型文件等于没轮转。
	perfLogFileBytesDivisor int64 = 8
	perfLogMinFileBytes     int64 = 1 << 20
	perfLogMaxFileBytes     int64 = 16 << 20

	// 默认保留策略：总量 256MB / 120 个文件 / 30 天。
	// 三个维度同时生效（按最严的那个删），避免任一维度被单独绕过而撑爆磁盘。
	perfLogDefaultMaxTotalMb = 256
	perfLogDefaultMaxFiles   = 120
	perfLogDefaultMaxAgeDays = 30

	// 单批硬上限：前端是「攒一小段批量发」的调用方式，
	// 超过这个量说明调用方式错了，宁可拒绝也不让一次磁盘写拖长控制面。
	perfLogMaxLinesPerAppend = 200
	perfLogMaxLineBytes      = 4096

	// perfLogPruneInterval 是「写盘路径」上淘汰检查的节流间隔：
	// 每条日志都扫一遍目录会把观测本身变成磁盘负担，
	// 因此只在「新建文件」或「距上次检查 ≥60s」时才真的扫。
	// status 不受它约束：面板查询本来就稀疏，而用户关掉记录后那是唯一还能收敛的时点。
	perfLogPruneInterval = 60 * time.Second
)

const (
	perfLogMethodAppend = "aiChat.perfLog.append"
	perfLogMethodStatus = "aiChat.perfLog.status"
	perfLogMethodClear  = "aiChat.perfLog.clear"

	perfLogMethodPrefix = "aiChat.perfLog."
)

// perfLogLimits 是「已解析并校验过」的保留策略，store 内部只消费这一份。
type perfLogLimits struct {
	maxTotalBytes int64
	maxFiles      int
	maxAge        time.Duration
}

func defaultPerfLogLimits() perfLogLimits {
	return perfLogLimits{
		maxTotalBytes: int64(perfLogDefaultMaxTotalMb) << 20,
		maxFiles:      perfLogDefaultMaxFiles,
		maxAge:        perfLogDefaultMaxAgeDays * 24 * time.Hour,
	}
}

// perfLogFileLimitFor 把总配额折算成「单个文件写多大就换新文件」。
//
// 推导而不是写死，是因为两者必须同源：单文件上限一旦远小于总配额，
// 文件数上限就几乎永远轮不到生效（少数几个文件就撞总量，只剩一个维度在起作用）。
// 把总量切成 8 份，默认 256MB 配额即 16MB。
func perfLogFileLimitFor(limits perfLogLimits) int64 {
	limit := limits.maxTotalBytes / perfLogFileBytesDivisor
	if limit < perfLogMinFileBytes {
		return perfLogMinFileBytes
	}
	if limit > perfLogMaxFileBytes {
		return perfLogMaxFileBytes
	}
	return limit
}

// perfLogLimitsPayload 是前端下发的原始策略。
//
// 用指针承载每个维度：未下发的维度必须能与「下发了 0」区分开——
// 前者沿用默认，后者是明确的非法值（否则一次误传 0 就能关掉保留上限，
// 让日志无限增长，而接口上看起来还「调用成功」）。
type perfLogLimitsPayload struct {
	MaxTotalMb *int `json:"maxTotalMb"`
	MaxFiles   *int `json:"maxFiles"`
	MaxAgeDays *int `json:"maxAgeDays"`
}

func resolvePerfLogLimits(payload *perfLogLimitsPayload) (perfLogLimits, error) {
	limits := defaultPerfLogLimits()
	if payload == nil {
		return limits, nil
	}
	if payload.MaxTotalMb != nil {
		if *payload.MaxTotalMb <= 0 {
			return perfLogLimits{}, newError("BAD_REQUEST", "perfLog limits.maxTotalMb 必须为正整数")
		}
		limits.maxTotalBytes = int64(*payload.MaxTotalMb) << 20
	}
	if payload.MaxFiles != nil {
		if *payload.MaxFiles <= 0 {
			return perfLogLimits{}, newError("BAD_REQUEST", "perfLog limits.maxFiles 必须为正整数")
		}
		limits.maxFiles = *payload.MaxFiles
	}
	if payload.MaxAgeDays != nil {
		if *payload.MaxAgeDays <= 0 {
			return perfLogLimits{}, newError("BAD_REQUEST", "perfLog limits.maxAgeDays 必须为正整数")
		}
		limits.maxAge = time.Duration(*payload.MaxAgeDays) * 24 * time.Hour
	}
	return limits, nil
}

// perfLogAppendResult 是 append 的回执。File 只给文件名：
// 全路径只在 status 里出现一次，避免前端把路径当成本地契约到处传播。
type perfLogAppendResult struct {
	Written int    `json:"written"`
	Dropped int    `json:"dropped"`
	File    string `json:"file"`
	Bytes   int    `json:"bytes"`
}

type perfLogStatus struct {
	Dir         string `json:"dir"`
	Files       int    `json:"files"`
	Bytes       int64  `json:"bytes"`
	CurrentFile string `json:"currentFile"`
	LastError   string `json:"lastError"`
	// LastErrorAt 是那条错误发生的时间（毫秒时间戳）。
	// 只给原因不给时间，面板就分不清「刚才写崩了」和「三天前崩过一次」，
	// 于是早已不再复现的旧错误会一直挂着像是新问题。
	LastErrorAt int64 `json:"lastErrorAt"`
}

type perfLogClearResult struct {
	Removed int   `json:"removed"`
	Bytes   int64 `json:"bytes"`
}

// perfLogFile 是目录扫描出的一个日志文件事实。
type perfLogFile struct {
	name    string
	size    int64
	modTime time.Time
}

// perfLogStore 自持「目录 + 当前文件名 + 保留策略 + 淘汰节流点 + 最近错误」。
//
// 这些状态只服务于性能日志一个职责：挂到 service 上会让 service 变成杂物间，
// 也会让「日志写到哪里、淘汰了什么」无法被单独推理与单独测试。
type perfLogStore struct {
	dir string

	mu          sync.Mutex
	currentName string
	// limits 记住最后一次写入用的保留策略：用户关掉记录后不再有 append，
	// status 就是唯一还能让磁盘收敛的时机，它必须按同一份配额收敛，
	// 而不是另取一套默认值（否则用户调小的配额在关掉记录后等于失效）。
	limits      perfLogLimits
	lastPruneAt time.Time
	lastError   string
	// lastErrorAt 与 lastError 同生共死：两者要么一起被写失败写入，要么一起被成功写入清空。
	lastErrorAt int64
}

func newPerfLogStore(dataDir string) *perfLogStore {
	return &perfLogStore{
		// 目录只能由数据目录拼出来：不接受任何外部路径参数，
		// 日志永远不可能被写到数据目录之外。
		dir:    filepath.Join(dataDir, perfLogDirName),
		limits: defaultPerfLogLimits(),
	}
}

// append 追加一批观测行。单行脏数据只丢自己，绝不让整批失败。
func (s *perfLogStore) append(lines []string, limits perfLogLimits) (perfLogAppendResult, error) {
	payload, written, dropped := buildPerfLogPayload(lines)
	if written == 0 {
		// 一条都没通过校验：不创建空文件，如实把丢弃数报回去。
		return perfLogAppendResult{Dropped: dropped}, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.limits = limits
	rotated, err := s.ensureFileLocked(now, int64(len(payload)), perfLogFileLimitFor(limits))
	if err != nil {
		s.recordErrorLocked(err)
		return perfLogAppendResult{}, err
	}
	// 回执里的文件名先取下来：淘汰可能（就在下面）把当前文件删掉，
	// 而回执要回答的是「这批行落进了哪个文件」，不是「磁盘上现在还剩什么」。
	file := s.currentName
	if err := s.writePayloadLocked(payload); err != nil {
		s.recordErrorLocked(err)
		return perfLogAppendResult{}, err
	}
	// 写成功即清掉上一次的失败：lastError 的语义是「最近一次动作的失败原因」。
	s.lastError = ""
	s.lastErrorAt = 0
	// 淘汰放在写成功之后：即使淘汰失败，本次观测也已经落盘，
	// 淘汰失败只留在 lastError 里由 status 暴露，不回退成 append 失败
	// （否则前端会以为这批行没写进去而重发，制造重复观测）。
	if rotated || now.Sub(s.lastPruneAt) >= perfLogPruneInterval {
		files, err := s.listFilesLocked()
		if err != nil {
			s.recordErrorLocked(err)
		} else {
			s.pruneLocked(limits, files, now)
		}
	}
	return perfLogAppendResult{Written: written, Dropped: dropped, File: file, Bytes: len(payload)}, nil
}

// status 报磁盘上的真实事实：文件数 / 字节数来自实际扫描（含本次淘汰后的结果），
// currentFile 只在它真的存在时才出现（被手动删过或刚被淘汰就如实报空）。
//
// 查询路径顺手做一次淘汰：用户打开面板正是该收敛的时候，
// 而关掉记录之后就没有 append 了，光靠写路径淘汰的话磁盘永远不会缩回去。
func (s *perfLogStore) status() (perfLogStatus, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := s.listFilesLocked()
	if err != nil {
		// 查询失败只回给调用方，不写进 lastError：那个字段描述的是「写盘 / 淘汰有没有出事」，
		// 把「查不动」记进去只会让面板上挂着一条与日志落盘无关的错误。
		return perfLogStatus{}, err
	}
	files = s.pruneLocked(s.limits, files, time.Now())
	status := perfLogStatus{Dir: s.dir, Files: len(files), LastError: s.lastError, LastErrorAt: s.lastErrorAt}
	for _, file := range files {
		status.Bytes += file.size
		if file.name == s.currentName {
			status.CurrentFile = file.name
		}
	}
	return status, nil
}

// clear 只删本目录下匹配 perf-*.jsonl 的文件，并重置当前文件名：
// 用户点「清空日志」时不该连带删掉同一个目录里别人放的东西。
func (s *perfLogStore) clear() (perfLogClearResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := s.listFilesLocked()
	if err != nil {
		s.recordErrorLocked(err)
		return perfLogClearResult{}, err
	}
	result := perfLogClearResult{}
	for _, file := range files {
		if err := os.Remove(filepath.Join(s.dir, file.name)); err != nil && !os.IsNotExist(err) {
			s.recordErrorLocked(err)
			return result, err
		}
		result.Removed++
		result.Bytes += file.size
	}
	// 当前文件已经被删掉：重置名字，下一次 append 会新建文件。
	s.currentName = ""
	s.lastError = ""
	s.lastErrorAt = 0
	return result, nil
}

// ensureFileLocked 决定「这次写到哪个文件」，返回是否刚换过新文件。
// fileLimit 由配额推导（perfLogFileLimitFor）：轮转尺度必须跟着用户配额走，
// 否则配额调小时文件数上限永远轮不到生效。
func (s *perfLogStore) ensureFileLocked(at time.Time, incoming int64, fileLimit int64) (bool, error) {
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return false, err
	}
	rotated := false
	if s.currentName != "" {
		size, err := s.currentFileSizeLocked()
		if err != nil {
			return false, err
		}
		// 只有「再写就会超限」才换新文件：正好写满不提前轮转；
		// 单条就超过上限的日志独占一个文件也是可接受的（最坏多出一条的长度）。
		rotated = size > 0 && size+incoming > fileLimit
	}
	if s.currentName != "" && !rotated {
		return false, nil
	}
	name, err := s.newFileNameLocked(at)
	if err != nil {
		return false, err
	}
	s.currentName = name
	return true, nil
}

// currentFileSizeLocked 返回当前文件大小；文件不存在视为 0，
// 下一次 Open 带 O_CREATE 会把它重新建出来。
func (s *perfLogStore) currentFileSizeLocked() (int64, error) {
	info, err := os.Stat(filepath.Join(s.dir, s.currentName))
	if err != nil {
		if os.IsNotExist(err) {
			return 0, nil
		}
		return 0, err
	}
	return info.Size(), nil
}

// newFileNameLocked 生成「同一秒内轮转多次也不会撞名」的文件名。
// 撞名时序号递增而不是覆盖：每个日志文件都是并列事实，任何一份都不该被顶掉。
func (s *perfLogStore) newFileNameLocked(at time.Time) (string, error) {
	base := perfLogFilePrefix + at.Format("20060102-150405")
	for seq := 0; ; seq++ {
		name := fmt.Sprintf("%s-%d%s", base, seq, perfLogFileSuffix)
		_, err := os.Stat(filepath.Join(s.dir, name))
		if os.IsNotExist(err) {
			return name, nil
		}
		if err != nil {
			return "", err
		}
	}
}

// writePayloadLocked 一次调用一次 Open/Write/Close：
// 观测写入必须走最短路径，不留常驻句柄、不做内存缓冲——
// 进程被强杀时已经写出的行才是真正可信的观测。
func (s *perfLogStore) writePayloadLocked(payload []byte) error {
	file, err := os.OpenFile(filepath.Join(s.dir, s.currentName), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	written, writeErr := file.Write(payload)
	closeErr := file.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	if written != len(payload) {
		return fmt.Errorf("性能日志写入不完整: %s 只写入 %d/%d 字节", s.currentName, written, len(payload))
	}
	return nil
}

// pruneLocked 按「总字节 / 文件数 / 最旧年龄」三维同时收敛：
// 从最旧的文件开始删，任一维度的约束都满足就停。
// 返回淘汰后仍在磁盘上的文件事实（按 modtime 升序），让调用方不必再扫一遍目录。
//
// 它是维护动作，失败只记进 lastError：观测数据本身已经在写之前/之后落好，
// 维护失败不等于这次观测失败，不能把两者混成同一个错误。
func (s *perfLogStore) pruneLocked(limits perfLogLimits, files []perfLogFile, now time.Time) []perfLogFile {
	s.lastPruneAt = now
	sort.Slice(files, func(i, j int) bool {
		if files[i].modTime.Equal(files[j].modTime) {
			return files[i].name < files[j].name
		}
		return files[i].modTime.Before(files[j].modTime)
	})
	totalBytes := int64(0)
	for _, file := range files {
		totalBytes += file.size
	}
	for index := 0; index < len(files); index++ {
		oldest := files[index]
		remaining := len(files) - index
		withinBytes := totalBytes <= limits.maxTotalBytes
		withinCount := remaining <= limits.maxFiles
		withinAge := now.Sub(oldest.modTime) <= limits.maxAge
		if withinBytes && withinCount && withinAge {
			return files[index:]
		}
		if err := os.Remove(filepath.Join(s.dir, oldest.name)); err != nil && !os.IsNotExist(err) {
			s.recordErrorLocked(err)
			return files[index:]
		}
		totalBytes -= oldest.size
		// 当前正在写的文件也照删：删到只剩它仍然超限时，留着它就等于让总量长期超限。
		// 写入是一次调用一次 Open/Write/Close，磁盘上没有常驻句柄，
		// 所以这里可以直接删；清空名字之后，下一次 append 自然会把新文件建出来。
		if oldest.name == s.currentName {
			s.currentName = ""
		}
	}
	return nil
}

// listFilesLocked 只认 perf-*.jsonl：目录里其它东西一律不纳入统计与删除。
func (s *perfLogStore) listFilesLocked() ([]perfLogFile, error) {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	files := make([]perfLogFile, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !isPerfLogFileName(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return nil, err
		}
		files = append(files, perfLogFile{name: entry.Name(), size: info.Size(), modTime: info.ModTime()})
	}
	return files, nil
}

// recordErrorLocked 把失败原因留在 store 里供 status 上报：
// 观测失败时前端通常根本不在等这条响应，只回给调用者等于没上报。
func (s *perfLogStore) recordErrorLocked(err error) {
	s.lastError = err.Error()
	s.lastErrorAt = time.Now().UnixMilli()
}

// isPerfLogFileName 是「这个文件属于性能观测」的唯一判定。
func isPerfLogFileName(name string) bool {
	return strings.HasPrefix(name, perfLogFilePrefix) && strings.HasSuffix(name, perfLogFileSuffix)
}

// buildPerfLogPayload 只做纯计算：逐行校验并拼成待写字节。
//
// 一条坏行不该毁掉整批观测：前端上报的是采样数据，单行脏数据只损失一条样本，
// 而整批失败会让同批的健康样本一起丢失——
// 观测系统的可用性比单条记录的完整性更重要。
func buildPerfLogPayload(lines []string) ([]byte, int, int) {
	var buffer bytes.Buffer
	written := 0
	dropped := 0
	for _, line := range lines {
		if !isWritablePerfLogLine(line) {
			dropped++
			continue
		}
		buffer.WriteString(line)
		buffer.WriteByte('\n')
		written++
	}
	return buffer.Bytes(), written, dropped
}

// isWritablePerfLogLine 是单行可写判定：必须是「一行内」的合法 JSON。
//
// 只校验 json.Valid 而不要求必须是对象：观测行的字段集合会随前端演进，
// 后端把结构写死会让新增字段变成一次后端改动。
func isWritablePerfLogLine(line string) bool {
	if len(line) == 0 || len(line) > perfLogMaxLineBytes {
		return false
	}
	// 含换行的「一条」会破坏 jsonl 的一行一记录结构，必须拒绝。
	if strings.ContainsAny(line, "\r\n") {
		return false
	}
	return json.Valid([]byte(line))
}

// handlePerfLog 处理性能观测日志的写盘 / 状态 / 清空：
// 全部落在客户端数据目录，不依赖 eucli-box 连接，也不经过投影。
// 非 perfLog 前缀的请求原样交回通用分发。
func (s *service) handlePerfLog(method string, params json.RawMessage) (bool, any, error) {
	if !strings.HasPrefix(method, perfLogMethodPrefix) {
		return false, nil, nil
	}
	switch method {
	case perfLogMethodAppend:
		result, err := s.appendPerfLog(params)
		return true, result, err
	case perfLogMethodStatus:
		status, err := s.perfLog.status()
		return true, status, err
	case perfLogMethodClear:
		result, err := s.perfLog.clear()
		return true, result, err
	default:
		return true, nil, newError("METHOD_NOT_FOUND", "未知请求："+method)
	}
}

// appendPerfLog 只做「参数校验 + 交给 store」：
// 轮转 / 淘汰 / 命名全部属于 store 的策略，handler 不重复实现第二套。
func (s *service) appendPerfLog(params json.RawMessage) (perfLogAppendResult, error) {
	var payload struct {
		Lines  []string              `json:"lines"`
		Limits *perfLogLimitsPayload `json:"limits"`
	}
	if err := json.Unmarshal(paramsOrEmpty(params), &payload); err != nil {
		return perfLogAppendResult{}, newError("BAD_REQUEST", "perfLog.append 参数无法解析："+err.Error())
	}
	if len(payload.Lines) == 0 {
		// 空批次直接拒绝：静默成功会让前端误以为观测在正常工作。
		return perfLogAppendResult{}, newError("BAD_REQUEST", "perfLog.append 至少需要一条日志行")
	}
	if len(payload.Lines) > perfLogMaxLinesPerAppend {
		return perfLogAppendResult{}, newError("BAD_REQUEST", fmt.Sprintf("perfLog.append 单批最多 %d 条日志行，收到 %d 条", perfLogMaxLinesPerAppend, len(payload.Lines)))
	}
	limits, err := resolvePerfLogLimits(payload.Limits)
	if err != nil {
		return perfLogAppendResult{}, err
	}
	return s.perfLog.append(payload.Lines, limits)
}
