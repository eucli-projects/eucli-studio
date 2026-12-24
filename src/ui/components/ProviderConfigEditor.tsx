import * as React from 'react'
import { Box, Button, CircularProgress, Divider, FormControl, FormControlLabel, IconButton, InputLabel, Link, MenuItem, Paper, Select, Stack, Switch, TextField, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import LoginIcon from '@mui/icons-material/Login'
import LogoutIcon from '@mui/icons-material/Logout'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import RefreshIcon from '@mui/icons-material/Refresh'
import { arrayMove } from '@dnd-kit/sortable'
import { ApiKeyField } from './fields/ApiKeyField'
import { MoreActionsMenu } from './MoreActionsMenu'
import { SortableList } from './SortableList'
import { ConfigFieldsForm } from '../settings/ConfigFieldsForm'
import { providerProtocolLabel } from '../settings/modelItemSelectors'
import { resolveCapabilitySelection } from '../../domain/providerCapabilities'
import {
  providerPluginAuthMethodLabel,
  providerPluginLocatorId,
  providerPluginStatusLabel,
  type ProviderPluginAuthMethod,
  type ProviderPluginAuthResult,
  type ProviderPluginAuthStatus,
  type ProviderPluginDetail,
} from '../../domain/providerPlugin'
import { cloneConfigObject, removeConfigValueAtPath, setConfigValueAtPath } from '../../domain/toolConfigDraft'

type ProviderConfigEditorProps = {
  controller: any
  draft: any
  provider: any
  loading?: boolean
  models?: any
  // providerCapabilities 是业务端声明的协议、接入方式与思考档位清单：
  // 客户端不持有枚举，拿不到时下拉只显示已保存的值。
  providerCapabilities?: { protocols?: any[]; connectionModes?: any[]; reasoningEfforts?: any[] }
  providerPlugins?: any
}

const FALLBACK_CONNECTION_MODES = [
  { value: 'api', label: 'API 对接', description: '使用标准协议与 API Key 直连' },
  { value: 'provider_plugin', label: '供应商插件对接', description: '使用已安装的供应商插件提供认证与上游访问' },
]

export function ProviderConfigEditor(props: ProviderConfigEditorProps) {
  const { controller, draft, provider, loading, models, providerCapabilities, providerPlugins } = props
  // 身份只来自实体：草稿态没有 id 时，刷新模型与认证等实体操作必须保持不可用。
  const providerId = String(provider?.id || '')
  const connectionMode = String(draft?.providerConnectionMode || provider?.connectionMode || 'api') === 'provider_plugin' ? 'provider_plugin' : 'api'
  const apiKeys = Array.isArray(draft?.providerApiKeys) ? draft.providerApiKeys : []
  const registeredModels = Array.isArray(draft?.providerRegisteredModels) ? draft.providerRegisteredModels : []
  const rawModels = Array.isArray(provider?.modelsCache?.items) ? provider.modelsCache.items.map((item: any) => String(item || '')).filter(Boolean) : []
  const rawModelProtocols =
    provider?.modelsCache?.protocols && typeof provider.modelsCache.protocols === 'object'
      ? (provider.modelsCache.protocols as Record<string, string>)
      : {}
  const busy = !!loading || !!models?.loading
  const [manualAuthDrafts, setManualAuthDrafts] = React.useState<Record<string, Record<string, any>>>({})

  const setDraft = (key: string, value: any) => controller.actions.setDraft(key, value)

  // 协议、接入方式与思考档位的取值域由业务端声明，客户端只渲染拿到的清单。
  const connectionModeOptions = React.useMemo(() => {
    const serverModes = Array.isArray(providerCapabilities?.connectionModes) ? providerCapabilities.connectionModes : []
    return serverModes.length ? serverModes : FALLBACK_CONNECTION_MODES
  }, [providerCapabilities?.connectionModes])

  const connectionModeSelection = React.useMemo(
    () => resolveCapabilitySelection(connectionModeOptions, connectionMode),
    [connectionModeOptions, connectionMode],
  )

  const protocolSelection = React.useMemo(
    () => resolveCapabilitySelection(providerCapabilities?.protocols || [], draft?.providerProtocol),
    [providerCapabilities?.protocols, draft?.providerProtocol],
  )
  const reasoningEffortOptions = providerCapabilities?.reasoningEfforts || []

  const pluginItems = Array.isArray(providerPlugins?.items) ? providerPlugins.items : []
  const selectedPluginId = String(draft?.providerPluginId || '').trim()
  const selectedPluginSummary = pluginItems.find((item: any) => providerPluginLocatorId(item) === selectedPluginId) || null
  const selectedPluginDetail = (selectedPluginId && providerPlugins?.detailsById?.[selectedPluginId]) as ProviderPluginDetail | null
  const activePluginMeta = selectedPluginDetail || selectedPluginSummary
  const authMethods: ProviderPluginAuthMethod[] = Array.isArray(activePluginMeta?.authMethods) ? activePluginMeta.authMethods : []
  const pluginConfigDraft =
    draft?.providerPluginConfig && typeof draft.providerPluginConfig === 'object' && !Array.isArray(draft.providerPluginConfig)
      ? (draft.providerPluginConfig as Record<string, any>)
      : {}

  const authStatus = (providerId ? providerPlugins?.authStatusByProvider?.[providerId] : null) as ProviderPluginAuthStatus | null
  const authSession = (providerId ? providerPlugins?.authSessionByProvider?.[providerId] : null) as ProviderPluginAuthResult | null
  const authBusy = !!(providerId && providerPlugins?.authBusyByProvider?.[providerId])
  const authError = String((providerId && providerPlugins?.authErrorByProvider?.[providerId]) || '')

  const handleConnectionModeChange = (nextModeRaw: string) => {
    const nextMode = nextModeRaw === 'provider_plugin' ? 'provider_plugin' : 'api'
    setDraft('providerConnectionMode', nextMode)
    if (nextMode === 'provider_plugin') {
      void controller.actions.refreshProviderPlugins?.(false)
      if (selectedPluginId) void controller.actions.loadProviderPluginDetailCached?.(selectedPluginId)
    }
  }

  const handleSelectPlugin = (nextPluginIdRaw: string) => {
    const nextPluginId = String(nextPluginIdRaw || '').trim()
    setDraft('providerPluginId', nextPluginId)
    if (!nextPluginId) {
      setDraft('providerPluginConfig', {})
      return
    }
    const cached = providerPlugins?.detailsById?.[nextPluginId]
    if (cached?.defaultConfig) {
      setDraft('providerPluginConfig', cloneConfigObject(cached.defaultConfig))
    } else {
      setDraft('providerPluginConfig', {})
      void controller.actions.loadProviderPluginDetailCached?.(nextPluginId)
    }
  }

  // 拖拽排序需要稳定且唯一的条目键：自定义 ID 正常唯一，编辑中空值或重复时补后缀兜底。
  const registeredModelSortIds = React.useMemo(() => {
    const seen = new Map<string, number>()
    return registeredModels.map((model: any) => {
      const base = String(model?.id || '').trim() || '未命名模型'
      const count = seen.get(base) || 0
      seen.set(base, count + 1)
      return count ? `${base}#${count}` : base
    })
  }, [registeredModels])

  // 排序只改草稿，落库仍旧走供应商保存，与其它字段的修改语义一致。
  const moveRegisteredModel = (activeId: string, overId: string) => {
    const from = registeredModelSortIds.indexOf(activeId)
    const to = registeredModelSortIds.indexOf(overId)
    if (from < 0 || to < 0 || from === to) return
    setDraft('providerRegisteredModels', arrayMove(registeredModels, from, to))
  }

  const updateApiKey = (index: number, patch: Record<string, any>) => {
    setDraft('providerApiKeys', apiKeys.map((item: any, idx: number) => idx === index ? { ...item, ...patch } : item))
  }

  const addApiKey = () => {
    setDraft('providerApiKeys', [...apiKeys, { id: makeClientId('key'), name: `Key ${apiKeys.length + 1}`, key: '', enabled: true, weight: 1 }])
  }

  const removeApiKey = (index: number) => {
    setDraft('providerApiKeys', apiKeys.filter((_item: any, idx: number) => idx !== index))
  }

  const updateRegisteredModel = (index: number, patch: Record<string, any>) => {
    setDraft('providerRegisteredModels', registeredModels.map((item: any, idx: number) => idx === index ? { ...item, ...patch } : item))
  }

  const addRegisteredModel = () => {
    const used = new Set(registeredModels.map((item: any) => String(item?.sourceModelId || '')).filter(Boolean))
    const sourceModelId = rawModels.find((id: string) => !used.has(id)) || rawModels[0] || ''
    const id = sourceModelId ? uniqueModelId(sourceModelId, registeredModels) : makeClientId('model')
    const protocol = sourceModelId ? String(rawModelProtocols[sourceModelId] || '').trim() : ''
    setDraft('providerRegisteredModels', [...registeredModels, { id, sourceModelId, ...(protocol ? { protocol } : {}) }])
  }

  const selectRegisteredModelSource = (index: number, sourceModelId: string) => {
    if (!sourceModelId) {
      updateRegisteredModel(index, { sourceModelId, protocol: '' })
      return
    }
    const siblings = registeredModels.filter((_item: any, idx: number) => idx !== index)
    const protocol = String(rawModelProtocols[sourceModelId] || '').trim()
    updateRegisteredModel(index, { sourceModelId, id: uniqueModelId(sourceModelId, siblings), ...(protocol ? { protocol } : { protocol: '' }) })
  }

  const removeRegisteredModel = (index: number) => {
    setDraft('providerRegisteredModels', registeredModels.filter((_item: any, idx: number) => idx !== index))
  }

  const updateManualAuthInput = (methodId: string, updater: (current: Record<string, any>) => Record<string, any>) => {
    setManualAuthDrafts((prev) => ({
      ...prev,
      [methodId]: updater(prev[methodId] || {}),
    }))
  }

  const pluginSelectionMissing = !!selectedPluginId && !selectedPluginSummary

  return (
    <Stack spacing={1.5}>
      <TextField label="名称" value={String(draft?.providerName || '')} onChange={(e) => setDraft('providerName', e.target.value)} />

      <FormControl fullWidth>
        <InputLabel id={`provider-editor-mode-${providerId || 'new'}`}>接入方式</InputLabel>
        <Select
          labelId={`provider-editor-mode-${providerId || 'new'}`}
          label="接入方式"
          value={connectionModeSelection.value}
          onChange={(e) => handleConnectionModeChange(String(e.target.value || 'api'))}
        >
          {connectionModeSelection.options.map((option: any) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </Select>
      </FormControl>

      {connectionMode === 'api' ? (
        <>
          <TextField label="Base URL" value={String(draft?.providerBaseUrl || '')} onChange={(e) => setDraft('providerBaseUrl', e.target.value)} placeholder="https://api.openai.com/v1" />

          <FormControl fullWidth>
            <InputLabel id={`provider-editor-protocol-${providerId || 'new'}`}>协议</InputLabel>
            <Select labelId={`provider-editor-protocol-${providerId || 'new'}`} label="协议" value={protocolSelection.value} onChange={(e) => setDraft('providerProtocol', e.target.value)}>
              <MenuItem value=""><em>请选择协议</em></MenuItem>
              {protocolSelection.options.map((option: any) => (
                <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
              ))}
            </Select>
          </FormControl>

          <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
            <Stack spacing={1.25}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 900 }}>供应商 Key</Typography>
                  <Typography variant="caption" color="text.secondary">只有启用的 Key 会参与请求轮询。</Typography>
                </Box>
                <FormControl size="small" sx={{ minWidth: 180 }}>
                  <InputLabel>Key 策略</InputLabel>
                  <Select label="Key 策略" value={String(draft?.providerApiKeyStrategy || 'sequential')} onChange={(e) => setDraft('providerApiKeyStrategy', e.target.value)}>
                    <MenuItem value="sequential">顺序轮询</MenuItem>
                    <MenuItem value="weighted_random">权重随机</MenuItem>
                  </Select>
                </FormControl>
                <Button size="small" startIcon={<AddIcon />} onClick={addApiKey}>添加 Key</Button>
              </Stack>

              {apiKeys.length ? apiKeys.map((item: any, index: number) => (
                <Paper key={String(item?.id || index)} variant="outlined" sx={{ p: 1, bgcolor: 'grey.50' }}>
                  <Stack spacing={1}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
                      <TextField size="small" label="Key 名称" value={String(item?.name || '')} onChange={(e) => updateApiKey(index, { name: e.target.value })} sx={{ flex: 1 }} />
                      <TextField size="small" label="权重" type="number" value={String(item?.weight || 1)} onChange={(e) => updateApiKey(index, { weight: e.target.value })} inputProps={{ min: 1, step: 1 }} sx={{ width: { xs: '100%', sm: 120 } }} />
                      <FormControlLabel control={<Switch checked={item?.enabled !== false} onChange={(e) => updateApiKey(index, { enabled: e.target.checked })} />} label="启用" />
                      <MoreActionsMenu
                        items={[{
                          key: 'delete',
                          label: '删除',
                          icon: <DeleteOutlineIcon fontSize="small" />,
                          danger: true,
                          confirm: {
                            title: '确认删除 Key？',
                            description: `将从供应商配置中移除「${String(item?.name || `Key ${index + 1}`)}」，保存供应商后生效。`,
                          },
                          onSelect: () => removeApiKey(index),
                        }]}
                      />
                    </Stack>
                    <ApiKeyField value={String(item?.key || '')} onValueChange={(next) => updateApiKey(index, { key: next })} />
                  </Stack>
                </Paper>
              )) : (
                <Typography variant="body2" color="text.secondary">暂无 Key，请先添加至少一个 Key。</Typography>
              )}
            </Stack>
          </Paper>
        </>
      ) : (
        <>
          <FormControl fullWidth>
            <InputLabel id={`provider-editor-plugin-${providerId || 'new'}`}>供应商插件</InputLabel>
            <Select
              labelId={`provider-editor-plugin-${providerId || 'new'}`}
              label="供应商插件"
              value={selectedPluginId}
              onChange={(e) => handleSelectPlugin(String(e.target.value || ''))}
            >
              <MenuItem value=""><em>请选择已安装的供应商插件</em></MenuItem>
              {pluginItems.map((plugin: any) => {
                const locatorId = providerPluginLocatorId(plugin)
                const suffix = plugin.enabled === false
                  ? '（已停用）'
                  : plugin.status !== 'active'
                    ? `（${providerPluginStatusLabel(plugin.status)}）`
                    : ''
                return (
                  <MenuItem key={locatorId} value={locatorId}>
                    {String(plugin.name || locatorId)}{suffix}
                  </MenuItem>
                )
              })}
              {pluginSelectionMissing ? (
                <MenuItem value={selectedPluginId}>{selectedPluginId}（未安装或不可用）</MenuItem>
              ) : null}
            </Select>
          </FormControl>

          {pluginSelectionMissing ? (
            <Typography variant="caption" color="error">
              当前配置的供应商插件「{selectedPluginId}」未安装或不可用，请先在「供应商插件管理」中安装并启用。
            </Typography>
          ) : null}

          {selectedPluginSummary && selectedPluginSummary.enabled === false ? (
            <Typography variant="caption" color="warning.main">
              插件「{selectedPluginSummary.name || selectedPluginId}」当前处于停用状态，调用模型前请先在「供应商插件管理」中启用。
            </Typography>
          ) : null}

          {selectedPluginId ? (
            <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
              <Stack spacing={1}>
                <Box>
                  <Typography sx={{ fontWeight: 900 }}>插件实例配置</Typography>
                  <Typography variant="caption" color="text.secondary">
                    每个供应商实例独立保存自身配置与登录态；修改后请点击上方「保存」。
                  </Typography>
                </Box>
                <ConfigFieldsForm
                  schema={selectedPluginDetail?.configSchema}
                  defaultConfig={selectedPluginDetail?.defaultConfig}
                  userConfig={provider?.pluginConfig}
                  draftConfig={pluginConfigDraft}
                  emptyText="该插件不需要额外实例配置。"
                  onSetValue={(path, value) => setDraft('providerPluginConfig', setConfigValueAtPath(pluginConfigDraft, path, value))}
                  onRemoveValue={(path) => setDraft('providerPluginConfig', removeConfigValueAtPath(pluginConfigDraft, path))}
                />
              </Stack>
            </Paper>
          ) : null}

          {selectedPluginId && authMethods.length > 0 ? (
            <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2, minWidth: 0, overflow: 'hidden' }}>
              <Stack spacing={1.25} sx={{ minWidth: 0 }}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ minWidth: 0 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900 }}>账号认证</Typography>
                    <Typography variant="caption" color="text.secondary">
                      凭据保存在该供应商实例的隔离目录中，支持为同一插件创建多个不同账号的供应商。
                    </Typography>
                  </Box>
                  {providerId ? (
                    <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
                      <Button
                        size="small"
                        startIcon={<RefreshIcon />}
                        disabled={authBusy}
                        onClick={() => void controller.actions.refreshProviderPluginAuthStatus?.(providerId)}
                      >
                        刷新状态
                      </Button>
                      {authStatus?.authenticated ? (
                        <Button
                          size="small"
                          color="warning"
                          startIcon={<LogoutIcon />}
                          disabled={authBusy}
                          onClick={() => void controller.actions.logoutProviderPluginAuth?.(providerId)}
                        >
                          退出登录
                        </Button>
                      ) : null}
                    </Stack>
                  ) : null}
                </Stack>

                {!providerId ? (
                  <Typography variant="body2" color="text.secondary">
                    请先点击右上角「保存」创建该供应商实例，再执行登录认证。
                  </Typography>
                ) : (
                  <Stack spacing={1}>
                    <Typography variant="body2" color={authStatus?.authenticated ? (authStatus.needsReauth ? 'warning.main' : 'success.main') : 'text.secondary'}>
                      {authStatus?.authenticated
                        ? `已认证${authStatus.accountLabel ? `：${authStatus.accountLabel}` : ''}${authStatus.needsReauth ? '（需要重新认证）' : ''}`
                        : '当前未登录'}
                    </Typography>
                    {authStatus?.message ? (
                      <Typography variant="caption" color="text.secondary">{authStatus.message}</Typography>
                    ) : null}
                    {authError ? (
                      <Typography variant="caption" color="error">{authError}</Typography>
                    ) : null}

                    {authSession && authSession.status === 'pending' ? (
                      <Paper variant="outlined" sx={{ p: 1.1, bgcolor: 'grey.50', minWidth: 0, overflow: 'hidden' }}>
                        <Stack spacing={0.75} sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <CircularProgress size={14} />
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>
                              等待完成登录认证…
                            </Typography>
                          </Stack>
                          {authSession.instructions ? (
                            <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{authSession.instructions}</Typography>
                          ) : null}
                          {authSession.userCode ? (
                            <Typography variant="body2">
                              验证码：<Box component="span" sx={{ fontWeight: 900, fontFamily: 'monospace' }}>{authSession.userCode}</Box>
                            </Typography>
                          ) : null}
                          {authSession.verificationUrl ? (
                            <Stack spacing={0.5} alignItems="flex-start" sx={{ minWidth: 0, width: '100%' }}>
                              <Button
                                component={Link}
                                href={authSession.verificationUrl}
                                target="_blank"
                                rel="noreferrer"
                                size="small"
                                variant="contained"
                                startIcon={<OpenInNewIcon />}
                                underline="none"
                                sx={{ maxWidth: '100%' }}
                              >
                                打开登录页面
                              </Button>
                              <Typography variant="caption" color="text.secondary" sx={{ width: '100%', overflowWrap: 'anywhere', wordBreak: 'break-all' }}>
                                {authSession.verificationUrl}
                              </Typography>
                            </Stack>
                          ) : null}
                          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => void controller.actions.pollProviderPluginAuth?.(providerId, authSession.authSessionId)}
                            >
                              立即检查
                            </Button>
                            <Button
                              size="small"
                              color="inherit"
                              onClick={() => controller.actions.cancelProviderPluginAuth?.(providerId)}
                            >
                              取消等待
                            </Button>
                          </Stack>
                        </Stack>
                      </Paper>
                    ) : null}

                    <Stack spacing={1}>
                      {authMethods.map((method) => {
                        if (method.type === 'manual') {
                          const draftInput = manualAuthDrafts[method.id] || {}
                          return (
                            <Paper key={method.id} variant="outlined" sx={{ p: 1, bgcolor: 'grey.50' }}>
                              <Stack spacing={1}>
                                <Box>
                                  <Typography variant="body2" sx={{ fontWeight: 800 }}>{providerPluginAuthMethodLabel(method)}</Typography>
                                  {method.description ? <Typography variant="caption" color="text.secondary">{method.description}</Typography> : null}
                                </Box>
                                <ConfigFieldsForm
                                  schema={method.inputSchema}
                                  defaultConfig={{}}
                                  userConfig={{}}
                                  draftConfig={draftInput}
                                  emptyText="该认证方式没有输入字段。"
                                  onSetValue={(path, value) => updateManualAuthInput(method.id, (curr) => setConfigValueAtPath(curr, path, value))}
                                  onRemoveValue={(path) => updateManualAuthInput(method.id, (curr) => removeConfigValueAtPath(curr, path))}
                                />
                                <Box>
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<LoginIcon />}
                                    disabled={authBusy}
                                    onClick={() => void controller.actions.startProviderPluginAuth?.(providerId, method.id, draftInput)}
                                  >
                                    提交凭据
                                  </Button>
                                </Box>
                              </Stack>
                            </Paper>
                          )
                        }
                        return (
                          <Stack key={method.id} direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap" sx={{ minWidth: 0 }}>
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={<LoginIcon />}
                              disabled={authBusy}
                              sx={{ maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left' }}
                              onClick={() => void controller.actions.startProviderPluginAuth?.(providerId, method.id)}
                            >
                              {providerPluginAuthMethodLabel(method)}
                            </Button>
                            {method.description ? (
                              <Typography variant="caption" color="text.secondary" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{method.description}</Typography>
                            ) : null}
                          </Stack>
                        )
                      })}
                    </Stack>
                  </Stack>
                )}
              </Stack>
            </Paper>
          ) : null}
        </>
      )}

      <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
        <Stack spacing={1.25}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 900 }}>正式登记模型</Typography>
              <Typography variant="caption" color="text.secondary">角色只能选择这里登记后的模型，不直接使用原始模型列表。</Typography>
            </Box>
            <Button size="small" startIcon={<RefreshIcon />} onClick={() => controller.actions.refreshModels(providerId, true)} disabled={!providerId || busy}>{models?.loading ? '刷新中…' : '刷新列表'}</Button>
            <Button size="small" startIcon={<AddIcon />} onClick={addRegisteredModel} disabled={!rawModels.length}>登记模型</Button>
          </Stack>

          {rawModels.length ? null : (
            <Typography variant="caption" color="text.secondary">
              {connectionMode === 'provider_plugin'
                ? '请先保存供应商（如需登录请先完成认证）后刷新模型列表，再从原始列表登记正式模型。'
                : '请先保存供应商 Key 后刷新模型列表，再从原始列表登记正式模型。'}
            </Typography>
          )}

          {registeredModels.length ? (
            <SortableList ids={registeredModelSortIds} onMove={moveRegisteredModel} disabled={busy}>
              {({ index, drag }) => {
                const item = registeredModels[index]
                const missingSourceModel = !String(item?.sourceModelId || '').trim()
                const modelProtocol = String(item?.protocol || '').trim()
                return (
                  <Paper
                    ref={drag.setNodeRef as any}
                    style={drag.style}
                    variant="outlined"
                    sx={{
                      p: 1,
                      bgcolor: 'grey.50',
                      opacity: drag.isDragging ? 0.65 : 1,
                      boxShadow: drag.isDragging ? 3 : undefined,
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="flex-start">
                      <IconButton
                        ref={drag.setHandleRef as any}
                        {...drag.handleProps}
                        size="small"
                        aria-label="拖拽排序"
                        sx={{ mt: 0.5, cursor: drag.isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
                      >
                        <DragIndicatorIcon fontSize="small" />
                      </IconButton>
                      <Stack spacing={0.75} sx={{ flex: 1, minWidth: 0 }}>
                        <Stack spacing={1}>
                          <TextField size="small" label="自定义模型 ID" fullWidth value={String(item?.id || '')} onChange={(e) => updateRegisteredModel(index, { id: e.target.value })} />
                          <FormControl size="small" fullWidth error={missingSourceModel}>
                            <InputLabel>映射原始模型</InputLabel>
                            <Select label="映射原始模型" value={String(item?.sourceModelId || '')} onChange={(e) => selectRegisteredModelSource(index, e.target.value)}>
                              <MenuItem value=""><em>请选择模型</em></MenuItem>
                              {rawModels.map((id: string) => <MenuItem key={id} value={id}>{id}</MenuItem>)}
                            </Select>
                          </FormControl>
                          {modelProtocol ? (
                            <Typography variant="caption" color="text.secondary">
                              模型协议：{providerProtocolLabel(modelProtocol, providerCapabilities?.protocols)}
                            </Typography>
                          ) : null}
                          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 1 }}>
                            <FormControlLabel sx={{ m: 0 }} control={<Switch checked={!!item?.supportsReasoning} onChange={(e) => updateRegisteredModel(index, { supportsReasoning: e.target.checked })} />} label="可推理" />
                            {item?.supportsReasoning ? (
                              <FormControl size="small" sx={{ flex: 1, minWidth: 160 }}>
                                <InputLabel>默认思考</InputLabel>
                                <Select label="默认思考" value={String(item?.defaultReasoningEffort || '')} onChange={(e) => updateRegisteredModel(index, { defaultReasoningEffort: e.target.value })}>
                                  {resolveCapabilitySelection(reasoningEffortOptions, item?.defaultReasoningEffort).options.map((option: any) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
                                </Select>
                              </FormControl>
                            ) : null}
                            <MoreActionsMenu
                              items={[{
                                key: 'delete',
                                label: '删除',
                                icon: <DeleteOutlineIcon fontSize="small" />,
                                danger: true,
                                confirm: {
                                  title: '确认删除登记模型？',
                                  description: `将移除「${String(item?.id || '该模型')}」，保存供应商后生效。`,
                                },
                                onSelect: () => removeRegisteredModel(index),
                              }]}
                            />
                          </Stack>
                        </Stack>
                        {missingSourceModel ? (
                          <Typography variant="caption" color="error">未选择映射原始模型，保存前必须补全。</Typography>
                        ) : null}
                      </Stack>
                    </Stack>
                  </Paper>
                )
              }}
            </SortableList>
          ) : (
            <Typography variant="body2" color="text.secondary">暂无登记模型。</Typography>
          )}

          <Divider />
          <Typography variant="caption" color="text.secondary">保存供应商后，登记模型会作为角色和模型组可引用的正式模型清单。</Typography>
        </Stack>
      </Paper>
    </Stack>
  )
}

function makeClientId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function uniqueModelId(sourceModelId: string, existing: any[]) {
  const used = new Set((Array.isArray(existing) ? existing : []).map((item: any) => String(item?.id || '')).filter(Boolean))
  const base = String(sourceModelId || 'model').replace(/[^a-zA-Z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '') || 'model'
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base}-${index}`)) index++
  return `${base}-${index}`
}
