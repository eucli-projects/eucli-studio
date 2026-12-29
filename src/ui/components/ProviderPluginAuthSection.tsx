import * as React from 'react'
import { Box, Button, Chip, CircularProgress, Link, Paper, Stack, Typography } from '@mui/material'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import LoginIcon from '@mui/icons-material/Login'
import LogoutIcon from '@mui/icons-material/Logout'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import RefreshIcon from '@mui/icons-material/Refresh'
import { ConfigFieldsForm } from '../settings/ConfigFieldsForm'
import {
  providerPluginAuthMethodLabel,
  type ProviderPluginAuthAccount,
  type ProviderPluginAuthMethod,
  type ProviderPluginAuthResult,
  type ProviderPluginAuthStatus,
} from '../../domain/providerPlugin'
import { removeConfigValueAtPath, setConfigValueAtPath } from '../../domain/toolConfigDraft'

type ProviderPluginAuthSectionProps = {
  controller: any
  providerId: string
  multiAccountAuth: boolean
  authMethods: ProviderPluginAuthMethod[]
  authStatus: ProviderPluginAuthStatus | null
  authSession: ProviderPluginAuthResult | null
  authBusy: boolean
  authError: string
}

export function ProviderPluginAuthSection(props: ProviderPluginAuthSectionProps) {
  const {
    controller,
    providerId,
    multiAccountAuth,
    authMethods,
    authStatus,
    authSession,
    authBusy,
    authError,
  } = props
  const [manualAuthDrafts, setManualAuthDrafts] = React.useState<Record<string, Record<string, any>>>({})

  const accounts: ProviderPluginAuthAccount[] = Array.isArray(authStatus?.accounts) ? authStatus.accounts : []
  const showMultiAccount = multiAccountAuth || accounts.length > 0
  const hasAnySession = !!authStatus?.authenticated || accounts.length > 0

  const updateManualAuthInput = (methodId: string, updater: (current: Record<string, any>) => Record<string, any>) => {
    setManualAuthDrafts((prev) => ({
      ...prev,
      [methodId]: updater(prev[methodId] || {}),
    }))
  }

  return (
    <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2, minWidth: 0, overflow: 'hidden' }}>
      <Stack spacing={1.25} sx={{ minWidth: 0 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ minWidth: 0 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 900 }}>账号认证</Typography>
            <Typography variant="caption" color="text.secondary">
              {showMultiAccount
                ? '支持在同一供应商内保存多个已登录账号，可设为首选生效账号或按插件配置的多账号策略调度。'
                : '凭据保存在该供应商实例的隔离目录中，支持为同一插件创建多个不同账号的供应商。'}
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
              {hasAnySession ? (
                <Button
                  size="small"
                  color="warning"
                  startIcon={<LogoutIcon />}
                  disabled={authBusy}
                  onClick={() => void controller.actions.logoutProviderPluginAuth?.(providerId)}
                >
                  {showMultiAccount ? '全部退出' : '退出登录'}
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
                : (showMultiAccount && accounts.length > 0 ? '已保存多个账号，当前未选择生效账号，请点击下方「设为生效」' : '当前未登录')}
            </Typography>
            {authStatus?.message ? (
              <Typography variant="caption" color="text.secondary">{authStatus.message}</Typography>
            ) : null}
            {authError ? (
              <Typography variant="caption" color="error">{authError}</Typography>
            ) : null}

            {showMultiAccount && accounts.length > 0 ? (
              <Stack spacing={0.75}>
                {accounts.map((account) => {
                  const isActive = account.active || (!!authStatus?.activeAccountId && account.id === authStatus.activeAccountId)
                  const showEmail = !!account.email && account.email !== account.label
                  return (
                    <Paper
                      key={account.id}
                      variant="outlined"
                      sx={{
                        p: 1,
                        borderRadius: 1.5,
                        bgcolor: isActive ? 'action.selected' : 'grey.50',
                        minWidth: 0,
                      }}
                    >
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ minWidth: 0 }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Stack direction="row" spacing={0.75} alignItems="center" useFlexGap flexWrap="wrap">
                            <Typography variant="body2" sx={{ fontWeight: 800, overflowWrap: 'anywhere' }}>
                              {account.label || account.email || account.id}
                            </Typography>
                            {isActive ? (
                              <Chip size="small" color="primary" icon={<CheckCircleOutlineIcon />} label="当前生效" />
                            ) : null}
                            {account.needsReauth ? (
                              <Chip size="small" color="warning" label="需重新登录" />
                            ) : null}
                          </Stack>
                          {showEmail ? (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                              {account.email}
                            </Typography>
                          ) : null}
                          {account.message ? (
                            <Typography variant="caption" color={account.needsReauth ? 'warning.main' : 'text.secondary'} sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                              {account.message}
                            </Typography>
                          ) : null}
                        </Box>
                        <Stack direction="row" spacing={0.75} alignItems="center" useFlexGap flexWrap="wrap">
                          {!isActive ? (
                            <Button
                              size="small"
                              variant="outlined"
                              disabled={authBusy}
                              onClick={() => void controller.actions.selectProviderPluginAuthAccount?.(providerId, account.id)}
                            >
                              设为生效
                            </Button>
                          ) : null}
                          <Button
                            size="small"
                            color="warning"
                            variant="text"
                            disabled={authBusy}
                            onClick={() => void controller.actions.logoutProviderPluginAuth?.(providerId, account.id)}
                          >
                            退出
                          </Button>
                        </Stack>
                      </Stack>
                    </Paper>
                  )
                })}
              </Stack>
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
                const buttonLabel = showMultiAccount && accounts.length > 0
                  ? `添加新账号（${providerPluginAuthMethodLabel(method)}）`
                  : providerPluginAuthMethodLabel(method)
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
                      {buttonLabel}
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
  )
}
