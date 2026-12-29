import * as React from 'react'
import { Box, Button, Stack, Switch, TextField, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import RefreshIcon from '@mui/icons-material/Refresh'
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import StorefrontIcon from '@mui/icons-material/Storefront'
import {
  providerPluginAuthMethodLabel,
  providerPluginHostingLabel,
  providerPluginLocatorId,
  providerPluginStatusLabel,
  type ProviderPluginDetail,
} from '../../domain/providerPlugin'
import {
  artifactStatusLabels,
  compatibilityRangeText,
  isArtifactBusy,
  type ReleaseArtifactIdentity,
  type ReleaseCandidatesView,
} from '../../domain/release'
import { ArtifactStoreDialog } from './ArtifactStoreDialog'
import { SettingsHeading, SettingsPill, SettingsSection, SettingsSurface } from './SettingsSurfaces'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { SortableList } from '../components/SortableList'
import { resolveSortMovePosition, type SortMovePosition } from '../components/SortableDnd'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { useEvent } from '../hooks/useEvent'
import { providerProtocolLabel } from './modelItemSelectors'

type ProviderPluginSettingsPanelProps = {
  controller: any
  loading: boolean
  providerPlugins: any
  providerCapabilities?: { protocols?: any[] }
  releaseView: ReleaseCandidatesView | null
  onReleaseRefresh: (kind?: string) => Promise<void> | void
  onCreateProviderWithPlugin?: (pluginId: string) => void
}

function text(value: unknown) {
  return String(value ?? '').trim()
}

export function ProviderPluginSettingsPanel(props: ProviderPluginSettingsPanelProps) {
  const {
    controller,
    loading,
    providerPlugins,
    providerCapabilities,
    releaseView,
    onReleaseRefresh,
    onCreateProviderWithPlugin,
  } = props
  const busy = loading || !!providerPlugins?.loading || !!providerPlugins?.detailLoading
  const selectedPlugin = providerPlugins?.selectedPlugin as ProviderPluginDetail | null
  const unavailable = selectedPlugin?.status !== 'active'
  const [storeOpen, setStoreOpen] = React.useState(false)
  const [pluginQuery, setPluginQuery] = React.useState('')

  const handleInstallTerminal = useEvent(() => {
    void Promise.resolve(onReleaseRefresh?.('provider-plugin')).catch(() => {})
  })

  const handleStoreAction = useEvent(async (artifact: ReleaseArtifactIdentity, action: 'install' | 'update') => {
    const pluginId = String(artifact?.id || '').trim()
    if (!pluginId) return
    if (action === 'install') await controller.actions.installProviderPlugin?.(pluginId, handleInstallTerminal)
    else await controller.actions.updateProviderPlugin?.(pluginId, handleInstallTerminal)
  })

  const handleStoreCancel = useEvent(async (artifact: ReleaseArtifactIdentity) => {
    const pluginId = String(artifact?.id || '').trim()
    if (!pluginId) return
    await controller.actions.cancelProviderPluginInstall?.(pluginId)
  })

  const handleStoreSync = useEvent(async () => {
    await controller.actions.syncProviderPluginInstallStates?.()
  })

  const pluginItems = Array.isArray(providerPlugins?.items) ? providerPlugins.items : []
  const pluginQueryText = pluginQuery.trim().toLowerCase()
  const visiblePlugins = pluginQueryText
    ? pluginItems.filter((plugin: any) => providerPluginLocatorId(plugin).toLowerCase().includes(pluginQueryText))
    : pluginItems
  const visiblePluginIds = visiblePlugins.map((plugin: any) => providerPluginLocatorId(plugin)).filter(Boolean)
  const allPluginIds = pluginItems.map((plugin: any) => providerPluginLocatorId(plugin)).filter(Boolean)
  const handlePluginMove = (activeId: string, overId: string) => {
    const position = resolveSortMovePosition(allPluginIds, activeId, overId)
    if (!position) return
    controller.actions.moveProviderPlugin?.(activeId, overId, position as SortMovePosition)
  }

  const schemaProperties =
    selectedPlugin?.configSchema &&
    typeof selectedPlugin.configSchema === 'object' &&
    selectedPlugin.configSchema.properties &&
    typeof selectedPlugin.configSchema.properties === 'object'
      ? Object.entries(selectedPlugin.configSchema.properties as Record<string, any>)
      : []

  return (
    <SettingsSurface sx={{ height: '100%' }}>
      <Stack spacing={1.5} sx={{ height: '100%', minHeight: 0 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
          <SettingsHeading
            title="供应商插件管理"
            description="管理供应商插件驱动；安装后可在供应商管理中基于插件新建多个独立账号实例。"
          />
          <Button startIcon={<StorefrontIcon />} variant="contained" onClick={() => setStoreOpen(true)}>商店</Button>
          <Button startIcon={<FileUploadOutlinedIcon />} variant="outlined" onClick={() => void controller.actions.importProviderPluginPackage?.()}>导入安装包</Button>
          <Button startIcon={<FolderOutlinedIcon />} variant="outlined" onClick={() => void controller.actions.importProviderPluginFolder?.()}>导入文件夹</Button>
          <Button startIcon={<RefreshIcon />} variant="text" onClick={() => controller.actions.refreshProviderPlugins?.(true)} disabled={busy}>
            {providerPlugins?.loading ? '刷新中…' : '刷新'}
          </Button>
        </Stack>
        {providerPlugins?.error ? <Typography variant="body2" color="error">{String(providerPlugins.error || '')}</Typography> : null}
        {providerPlugins?.detailError ? <Typography variant="body2" color="error">{String(providerPlugins.detailError || '')}</Typography> : null}

        <Stack direction="row" spacing={1.5} sx={{ flex: 1, minHeight: 0 }}>
          <SettingsSection tone="muted" sx={{ p: 1, width: { xs: 200, sm: 260, lg: 300 }, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <Stack spacing={1} sx={{ flex: 1, minHeight: 0 }}>
              <TextField
                size="small"
                label="搜索插件 id"
                value={pluginQuery}
                onChange={(event) => setPluginQuery(event.target.value)}
                fullWidth
              />
              <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', ...customScrollbarHiddenSx }}>
                <Stack spacing={1}>
                  {visiblePlugins.length ? (
                    <SortableList ids={visiblePluginIds} onMove={handlePluginMove} disabled={busy}>
                      {({ id: locatorId, drag, shouldIgnoreClick }) => {
                        const plugin = visiblePlugins.find((item: any) => providerPluginLocatorId(item) === locatorId) || null
                        if (!plugin) return null
                        const selected = locatorId === text(providerPlugins?.selectedPluginId)
                        const pluginUnavailable = text(plugin.status) !== 'active'
                        const toggling = text(providerPlugins?.togglingId) === locatorId
                        return (
                          <Stack
                            key={locatorId}
                            ref={drag.setNodeRef as any}
                            style={drag.style}
                            {...drag.handleProps}
                            direction="row"
                            spacing={0.5}
                            alignItems="center"
                            sx={{ cursor: drag.isDragging ? 'grabbing' : 'grab', opacity: drag.isDragging ? 0.6 : 1, touchAction: 'pan-y' }}
                          >
                            <Button
                              variant={selected ? 'contained' : 'text'}
                              color={pluginUnavailable ? 'error' : selected ? 'primary' : 'inherit'}
                              onClick={() => {
                                if (shouldIgnoreClick()) return
                                controller.actions.openProviderPlugin?.(locatorId)
                              }}
                              sx={{ flex: 1, minWidth: 0, justifyContent: 'flex-start', textTransform: 'none' }}
                            >
                              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {String(plugin.name || locatorId)} · v{String(plugin.version || '无效')} · {providerPluginStatusLabel(plugin.status)}
                              </Box>
                            </Button>
                            <Switch
                              size="small"
                              checked={plugin.enabled !== false}
                              disabled={toggling || !locatorId}
                              onPointerDown={(event) => event.stopPropagation()}
                              onChange={(event) => controller.actions.setProviderPluginEnabled?.(locatorId, event.target.checked)}
                              inputProps={{ 'aria-label': `${String(plugin.name || locatorId)} 启用开关` }}
                            />
                          </Stack>
                        )
                      }}
                    </SortableList>
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      {pluginQueryText ? '没有匹配的供应商插件。' : '暂无已安装的供应商插件。'}
                    </Typography>
                  )}
                </Stack>
              </Box>
            </Stack>
          </SettingsSection>

          <Box sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <CustomScrollArea hostSx={{ height: '100%', minHeight: 0 }} scrollSx={{ height: '100%' }}>
              {selectedPlugin ? (
                <Stack spacing={1.25}>
                  <SettingsSection>
                    <Stack spacing={0.75}>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                        <Typography sx={{ fontWeight: 900 }}>{selectedPlugin.name || selectedPlugin.id}</Typography>
                        <SettingsPill tone={unavailable ? 'default' : 'selected'}>
                          {providerPluginStatusLabel(selectedPlugin.status)}
                        </SettingsPill>
                        {selectedPlugin.defaultProtocol ? (
                          <SettingsPill tone="info">
                            默认协议：{providerProtocolLabel(selectedPlugin.defaultProtocol, providerCapabilities?.protocols)}
                          </SettingsPill>
                        ) : null}
                        {selectedPlugin.multiAccountAuth ? (
                          <SettingsPill tone="info">支持多账号手动切换</SettingsPill>
                        ) : null}
                        <Box sx={{ flex: 1 }} />
                        {onCreateProviderWithPlugin ? (
                          <Button
                            size="small"
                            variant="contained"
                            startIcon={<AddIcon />}
                            disabled={busy || unavailable || selectedPlugin.enabled === false}
                            onClick={() => onCreateProviderWithPlugin(providerPluginLocatorId(selectedPlugin))}
                          >
                            用此插件新建供应商
                          </Button>
                        ) : null}
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <Switch
                            size="small"
                            checked={selectedPlugin.enabled !== false}
                            disabled={busy || text(providerPlugins?.togglingId) === providerPluginLocatorId(selectedPlugin)}
                            onChange={(event) => controller.actions.setProviderPluginEnabled?.(providerPluginLocatorId(selectedPlugin), event.target.checked)}
                            inputProps={{ 'aria-label': `${String(selectedPlugin.name || selectedPlugin.id)} 启用开关` }}
                          />
                          <Typography variant="body2" color="text.secondary">启用</Typography>
                        </Stack>
                      </Stack>
                      <Typography variant="body2" color="text.secondary">{selectedPlugin.description}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        版本：{selectedPlugin.version || '无效'}；适用本体：{compatibilityRangeText(selectedPlugin.eucliBoxCompatibility)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        托管模式：{providerPluginHostingLabel(selectedPlugin.hosting)}；插件标识：{selectedPlugin.id || selectedPlugin.sourceId}
                      </Typography>
                      {selectedPlugin.statusMessage ? (
                        <Typography variant="caption" color="error">{selectedPlugin.statusMessage}</Typography>
                      ) : null}
                      <ProviderPluginInstallStatusLine
                        state={providerPlugins?.installStates?.[text(selectedPlugin.id)]}
                        pluginId={text(selectedPlugin.id)}
                      />
                    </Stack>
                  </SettingsSection>

                  <SettingsSection>
                    <Stack spacing={0.75}>
                      <Typography variant="body2" sx={{ fontWeight: 900 }}>认证方式</Typography>
                      {selectedPlugin.authMethods.length ? (
                        selectedPlugin.authMethods.map((method) => (
                          <Stack key={method.id} spacing={0.25}>
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>
                              {providerPluginAuthMethodLabel(method)}（{method.type === 'browser' ? '浏览器交互登录' : method.type === 'manual' ? '手动提交凭据' : method.type}）
                            </Typography>
                            {method.description ? (
                              <Typography variant="caption" color="text.secondary">{method.description}</Typography>
                            ) : null}
                          </Stack>
                        ))
                      ) : (
                        <Typography variant="body2" color="text.secondary">无需登录认证，创建供应商实例后即可直接刷新模型并使用。</Typography>
                      )}
                    </Stack>
                  </SettingsSection>

                  <SettingsSection>
                    <Stack spacing={0.75}>
                      <Typography variant="body2" sx={{ fontWeight: 900 }}>实例可配置项</Typography>
                      {schemaProperties.length ? (
                        schemaProperties.map(([key, prop]) => (
                          <Stack key={key} spacing={0.2}>
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>
                              {String(prop?.title || key)}
                            </Typography>
                            {prop?.description ? (
                              <Typography variant="caption" color="text.secondary">{String(prop.description)}</Typography>
                            ) : null}
                          </Stack>
                        ))
                      ) : (
                        <Typography variant="body2" color="text.secondary">该插件无额外实例配置项，可在供应商管理中直接创建实例。</Typography>
                      )}
                      <Typography variant="caption" color="text.secondary">
                        提示：供应商插件本身是驱动；每个供应商实例都有独立的配置和登录态，需要多账号时直接基于此插件创建多个供应商即可。
                      </Typography>
                    </Stack>
                  </SettingsSection>
                </Stack>
              ) : (
                <SettingsSection sx={{ p: 2 }}>
                  <Typography variant="body2" color="text.secondary">选择一个供应商插件查看详情。</Typography>
                </SettingsSection>
              )}
            </CustomScrollArea>
          </Box>
        </Stack>
      </Stack>

      <ArtifactStoreDialog
        open={storeOpen}
        onClose={() => setStoreOpen(false)}
        kind="provider-plugin"
        title="供应商插件商店"
        releaseView={releaseView}
        installStates={providerPlugins?.installStates || {}}
        onAction={handleStoreAction}
        onCancel={handleStoreCancel}
        onSync={handleStoreSync}
        onRefresh={(kind) => onReleaseRefresh?.(kind)}
        getInstallSource={() => controller.actions.getInstallSource?.('provider-plugin')}
        setInstallSource={(source) => controller.actions.setInstallSource?.('provider-plugin', source)}
        getSources={() => controller.actions.getSources?.('provider-plugin')}
        addSource={(source) => controller.actions.addSource?.('provider-plugin', source)}
        updateSource={(name, patch) => controller.actions.updateSource?.('provider-plugin', name, patch)}
        removeSource={(name) => controller.actions.removeSource?.('provider-plugin', name)}
      />
    </SettingsSurface>
  )
}

function ProviderPluginInstallStatusLine(props: { state: any; pluginId: string }) {
  const state = props.state && typeof props.state === 'object' ? props.state : {}
  if (!props.pluginId || String(state.artifact?.id || '') !== props.pluginId) return null
  const status = String(state.status || '')
  const error = state.error && typeof state.error === 'object' ? state.error : {}
  const code = String(error.code || '')
  const message = String(error.message || '')
  const phase = String(error.phase || '')
  if (isArtifactBusy(state)) {
    const label = artifactStatusLabels[status] || status
    const total = Number(state.progress?.totalBytes || 0)
    const received = Number(state.progress?.receivedBytes || 0)
    const percent = status === 'downloading' && total > 0 ? ` ${Math.max(0, Math.min(100, Math.round((received / total) * 100)))}%` : ''
    return <Typography variant="caption" color="info.main">正在处理安装/更新：{label}{percent}</Typography>
  }
  if (status === 'cancelled') {
    return <Typography variant="caption" color="text.secondary">上次操作已取消</Typography>
  }
  if (status === 'blocked' && code) {
    return <Typography variant="caption" color="warning.main">操作被阻止（{code}）：{message || '请稍后重试'}</Typography>
  }
  if (code) {
    return <Typography variant="caption" color="error">上次操作失败（{code}@{phase || '未知阶段'}）：{message || '未知原因'}</Typography>
  }
  return null
}
