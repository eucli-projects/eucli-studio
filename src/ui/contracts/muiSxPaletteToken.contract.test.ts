// 契约·MUI 样式简写禁用未解析主题色令牌（全仓 AST 级静态拦截）。
//
// 背景：MUI `sx` 只把 `bgcolor` / `backgroundColor` / `borderColor` / `border*Color` /
// `outlineColor` / `color` 映射到 theme.palette；若把 `primary.main`、`divider`、`text.primary`
// 等主题色令牌误写到原生 CSS 简写属性（如 `background`、`border`、`outline`、`boxShadow`、
// `fill`、`stroke`），Emotion 会原样把无效字符串输出到 CSS，浏览器直接丢弃导致样式静默透明。
//
// 本契约基于全仓 AST 扫描器（loadContractSourceFiles），覆盖 src/ui 与 src/studio 全部生产源码；
// 一旦任何组件再出现同类误写，立即红灯并定位到精确行号。
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'
import {
  formatLocations,
  loadContractSourceFiles,
  type ContractSourceFile,
  type ContractSourceLocation,
} from '../../testing/sourceContractScan'

const CONTRACTS_DIR = dirname(fileURLToPath(import.meta.url))
const UI_ROOT = join(CONTRACTS_DIR, '..')
const STUDIO_ROOT = join(UI_ROOT, '..', 'studio')

const NON_PALETTE_STYLE_KEYS = new Set([
  'background',
  'backgroundImage',
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'outline',
  'boxShadow',
  'fill',
  'stroke',
  'caretColor',
  'accentColor',
  'textDecoration',
  'textDecorationColor',
])

const PALETTE_TOKEN_RE =
  /(?:^|[\s,])(?:(?:primary|secondary|error|warning|info|success|text|background|action|common|grey)\.(?:main|light|dark|contrastText|primary|secondary|disabled|paper|default|active|hover|selected|focus|white|black|\d{2,3})|divider)(?:$|[\s,;)])/

function propertyKeyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name)) return name.text
  if (ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text
  return null
}

function locateNode(file: ContractSourceFile, source: ts.SourceFile, node: ts.Node): ContractSourceLocation {
  const pos = source.getLineAndCharacterOfPosition(node.getStart(source))
  const lineText = file.text.split(/\r?\n/)[pos.line] || ''
  return {
    relPath: file.relPath,
    line: pos.line + 1,
    column: pos.character + 1,
    snippet: lineText.trim(),
  }
}

function exprContainsInvalidPaletteToken(expr: ts.Expression): boolean {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return PALETTE_TOKEN_RE.test(expr.text)
  }
  if (ts.isTemplateExpression(expr)) {
    // 仅检查静态模板片段：${theme.palette.primary.main} 属于合法的运行时 JS 表达式。
    if (PALETTE_TOKEN_RE.test(expr.head.text)) return true
    return expr.templateSpans.some((span) => PALETTE_TOKEN_RE.test(span.literal.text))
  }
  if (ts.isConditionalExpression(expr)) {
    return exprContainsInvalidPaletteToken(expr.whenTrue) || exprContainsInvalidPaletteToken(expr.whenFalse)
  }
  if (ts.isBinaryExpression(expr)) {
    const kind = expr.operatorToken.kind
    if (kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return exprContainsInvalidPaletteToken(expr.right)
    }
    if (kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken) {
      return exprContainsInvalidPaletteToken(expr.left) || exprContainsInvalidPaletteToken(expr.right)
    }
    return false
  }
  if (ts.isParenthesizedExpression(expr)) {
    return exprContainsInvalidPaletteToken(expr.expression)
  }
  return false
}

function byLocation(a: ContractSourceLocation, b: ContractSourceLocation) {
  return a.relPath.localeCompare(b.relPath) || a.line - b.line || a.column - b.column
}

function scanInvalidPaletteTokens(files: readonly ContractSourceFile[]): ContractSourceLocation[] {
  const hits: ContractSourceLocation[] = []

  for (const file of files) {
    const scriptKind = file.relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(file.relPath, file.text, ts.ScriptTarget.Latest, true, scriptKind)

    const visit = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node)) {
        const key = propertyKeyName(node.name)
        if (key && NON_PALETTE_STYLE_KEYS.has(key) && exprContainsInvalidPaletteToken(node.initializer)) {
          hits.push(locateNode(file, source, node))
        }
      }
      ts.forEachChild(node, visit)
    }

    visit(source)
  }

  return hits.sort(byLocation)
}

describe('契约·MUI 样式简写禁用未解析主题色令牌', () => {
  it('全仓界面源码（src/ui 与 src/studio）不向非调色板属性写入主题色令牌', () => {
    const files = [
      ...loadContractSourceFiles({ root: UI_ROOT }),
      ...loadContractSourceFiles({ root: STUDIO_ROOT }),
    ]
    const hits = scanInvalidPaletteTokens(files)
    const detail = hits.length ? `\n命中的违规位置：\n${formatLocations(hits)}` : ''

    expect(
      hits,
      '发现向非调色板 CSS 简写属性直接写入 MUI 主题色令牌的写法（浏览器会丢弃导致静默透明）。\n' +
        '请改用 bgcolor / backgroundColor / borderColor / outlineColor / color，' +
        '或使用 theme => theme.palette.* / --studio-* CSS 变量。' +
        detail,
    ).toEqual([])
  })

  it('负向自证：契约扫描器能准确拦下误写并放行合法写法', () => {
    const badSample: ContractSourceFile = {
      relPath: 'synthetic/bad.tsx',
      text: [
        'const bad = {',
        "  background: 'primary.main',",
        "  border: '1px solid divider',",
        "  '&::after': { background: selected ? 'primary.main' : 'transparent' },",
        '  borderTop: `1px solid primary.main`,',
        '}',
      ].join('\n'),
    }

    const goodSample: ContractSourceFile = {
      relPath: 'synthetic/good.tsx',
      text: [
        'const good = (theme: any) => ({',
        "  bgcolor: 'primary.main',",
        "  borderColor: 'divider',",
        '  border: `1px solid ${theme.palette.primary.main}`,',
        '  background: `radial-gradient(circle, var(--studio-primary), transparent)`,',
        '})',
      ].join('\n'),
    }

    const badHits = scanInvalidPaletteTokens([badSample])
    expect(badHits).toHaveLength(4)
    expect(badHits.map((h) => h.line)).toEqual([2, 3, 4, 5])

    expect(scanInvalidPaletteTokens([goodSample])).toEqual([])
  })
})
