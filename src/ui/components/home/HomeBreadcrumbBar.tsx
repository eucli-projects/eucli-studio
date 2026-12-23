import * as React from 'react'
import { Box, Button, IconButton, InputBase, Tooltip, Typography } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { colorMixVar } from '../../colorThemeStyles'

export type HomeBreadcrumbItem = {
  key: string
  label: string
  onClick?: () => void
}

export function HomeSearchBox(props: {
  value: string
  placeholder: string
  onChange: (value: string) => void
}) {
  const { value, placeholder, onChange } = props
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1.25,
        height: 34,
        minWidth: 180,
        maxWidth: 260,
        flex: '0 1 240px',
        borderRadius: 2,
        bgcolor: colorMixVar('--studio-paper', 76),
        transition: 'background-color 140ms ease',
        '&:focus-within': {
          bgcolor: colorMixVar('--studio-paper', 94),
        },
      }}
    >
      <SearchRoundedIcon sx={{ fontSize: 16, color: 'text.disabled', flexShrink: 0 }} />
      <InputBase
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        inputProps={{ 'aria-label': placeholder }}
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: 13,
          '& input': { p: 0 },
        }}
      />
      {value ? (
        <IconButton
          size="small"
          aria-label="清空搜索"
          onClick={() => onChange('')}
          sx={{ p: 0.25, color: 'text.disabled' }}
        >
          <CloseRoundedIcon sx={{ fontSize: 15 }} />
        </IconButton>
      ) : null}
    </Box>
  )
}

export function HomeBreadcrumbBar(props: {
  items: readonly HomeBreadcrumbItem[]
  onBack: () => void
  searchValue: string
  searchPlaceholder: string
  onSearchChange: (value: string) => void
  createLabel?: string
  onCreate?: (event: React.MouseEvent<HTMLElement>) => void
}) {
  const { items, onBack, searchValue, searchPlaceholder, onSearchChange, createLabel, onCreate } = props
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        flexWrap: 'wrap',
        mb: 2,
      }}
    >
      <Tooltip title="返回上一级">
        <IconButton
          size="small"
          aria-label="返回上一级"
          onClick={onBack}
          sx={{
            bgcolor: colorMixVar('--studio-paper', 72),
            '&:hover': { bgcolor: colorMixVar('--studio-primary', 12) },
          }}
        >
          <ArrowBackRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Box
        component="nav"
        aria-label="主页路径导航"
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 0.25,
          flex: 1,
          minWidth: 0,
        }}
      >
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <React.Fragment key={item.key}>
              {index > 0 ? (
                <ChevronRightRoundedIcon sx={{ fontSize: 16, color: 'text.disabled', flexShrink: 0 }} />
              ) : null}
              {isLast || !item.onClick ? (
                <Typography
                  noWrap
                  sx={{
                    fontSize: 14,
                    fontWeight: 900,
                    color: 'text.primary',
                    px: 0.75,
                    py: 0.25,
                    maxWidth: 260,
                  }}
                >
                  {item.label}
                </Typography>
              ) : (
                <Box
                  component="button"
                  type="button"
                  onClick={item.onClick}
                  sx={{
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'text.secondary',
                    px: 0.75,
                    py: 0.25,
                    borderRadius: 1.5,
                    maxWidth: 220,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    '&:hover': {
                      color: 'text.primary',
                      bgcolor: colorMixVar('--studio-primary', 10),
                    },
                  }}
                >
                  {item.label}
                </Box>
              )}
            </React.Fragment>
          )
        })}
      </Box>

      <HomeSearchBox value={searchValue} placeholder={searchPlaceholder} onChange={onSearchChange} />

      {createLabel && onCreate ? (
        <Button
          size="small"
          variant="contained"
          disableElevation
          startIcon={<AddRoundedIcon fontSize="small" />}
          onClick={onCreate}
          sx={{
            borderRadius: 2,
            fontWeight: 800,
            px: 1.5,
            height: 34,
            flexShrink: 0,
            textTransform: 'none',
          }}
        >
          {createLabel}
        </Button>
      ) : null}
    </Box>
  )
}
