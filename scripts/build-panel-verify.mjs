/**
 * Build a standalone preview of the gallery panel from the real sources.
 *
 * `client.js` is a browser module, not a page, so the panel cannot be opened
 * directly. This script pulls the actual `STYLE_CSS` string out of it and pairs
 * it with the actual token values from the running installation's theme sheet,
 * producing one light page and one dark page. What gets checked is therefore the
 * CSS that ships, not a hand-copied approximation.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const outDir = join(root, '.scratch', 'preview')

const THEME_CSS = String.raw`D:\Program Files\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-theme\src\styles\design-platform.css`

/** Extract the template literal assigned to STYLE_CSS in client.js. */
function extractStyleCss(source) {
  const marker = 'const STYLE_CSS = `'
  const start = source.indexOf(marker)
  if (start < 0) throw new Error('STYLE_CSS not found in client.js')
  const bodyStart = start + marker.length
  const end = source.indexOf('\n`', bodyStart)
  if (end < 0) throw new Error('unterminated STYLE_CSS template literal')
  return source.slice(bodyStart, end)
}

/**
 * Read the `body { }` and `body[data-ds-dark-theme] { }` blocks and keep the
 * custom properties the panel uses.
 */
function extractTokens(css) {
  const wanted = [
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
    '--dsw-alias-border-l1', '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary', '--dsw-alias-button-primary-fill',
    '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-label-primary-foreground',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
  ]
  // Resolve `var(--dsw-static-*)` chains so the preview carries real colours.
  const statics = new Map()
  for (const match of css.matchAll(/(--dsw-static-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (!statics.has(match[1])) statics.set(match[1], match[2].trim())
  }
  const resolveValue = (value, depth = 0) => {
    if (depth > 6) return value
    const inner = /^var\((--[a-z0-9-]+)\)$/i.exec(value.trim())
    if (inner) {
      const next = statics.get(inner[1])
      return next === undefined ? value : resolveValue(next, depth + 1)
    }
    return value
  }
  const block = (selector) => {
    // A file can hold several `body {` blocks — a static palette, then the
    // alias layer that actually names the semantic tokens. Pick the one that
    // defines the tokens this panel reads, not merely the first match.
    const candidates = []
    for (const match of css.matchAll(/(^|\n)([^\n{}]*)\{/g)) {
      if (match[2].trim() !== selector) continue
      const open = match.index + match[0].length
      const close = css.indexOf('\n}', open)
      if (close < 0) continue
      candidates.push(css.slice(open, close))
    }
    if (candidates.length === 0) throw new Error(`theme selector not found: ${selector}`)
    const text = candidates.find((chunk) => chunk.includes('--dsw-alias-label-primary:'))
    if (text === undefined) throw new Error(`${selector}: no block defines the alias tokens`)
    const out = {}
    for (const match of text.matchAll(/(--dsw-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      if (wanted.includes(match[1])) out[match[1]] = resolveValue(match[2].trim())
    }
    return out
  }
  return { light: block('body'), dark: block('body[data-ds-dark-theme]') }
}

const toDecls = (tokens) => Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(';')

/** The panel markup, mirroring the shipped composition (React tree flattened). */
const body = (copy, state) => `
<div class="dspg-root">
  <div class="dspg-head">
    <span class="dspg-title">${copy.title}</span>
    <span class="dspg-count">app-ui · 8</span>
    <span class="dspg-grow"></span>
    <button class="dspg-btn" type="button">${copy.newLibrary}</button>
    <button class="dspg-btn" type="button">${copy.copyLibrary}</button>
  </div>

  <div class="dspg-tabs" role="tablist">
    <button class="dspg-tab" role="tab" aria-selected="true" type="button">app-ui<span class="n">8</span></button>
    <button class="dspg-tab" role="tab" aria-selected="false" type="button">marketing<span class="n">12</span></button>
    <button class="dspg-tab" role="tab" aria-selected="false" type="button">brand<span class="n">3</span></button>
  </div>

  ${state.notice ? `<div class="dspg-ok">${state.notice}</div>` : ''}

  <div class="dspg-card">
    <div class="dspg-card-h">
      <span class="dspg-card-t">${copy.params}</span>
      <span class="dspg-card-sub">${copy.spec}</span>
      <span class="dspg-grow"></span>
      <button class="dspg-btn" data-kind="ghost" type="button">${copy.adjust}</button>
    </div>
    <div class="dspg-params">
      <div class="dspg-param"><span class="dspg-param-k">${copy.grid}</span><span class="dspg-param-v">24 × 24</span></div>
      <div class="dspg-param"><span class="dspg-param-k">${copy.stroke}</span><span class="dspg-param-v">2 px</span></div>
      <div class="dspg-param"><span class="dspg-param-k">${copy.radius}</span><span class="dspg-param-v">2 px</span></div>
      <div class="dspg-param"><span class="dspg-param-k">${copy.padding}</span><span class="dspg-param-v">1 px</span></div>
    </div>
  </div>

  <div class="dspg-compose">
    <textarea class="dspg-prompt" rows="3" placeholder="${copy.promptPlaceholder}">${state.prompt}</textarea>
    <button class="dspg-drop" data-has="false" type="button">
      <span class="dspg-drop-name">${copy.drop}</span>
    </button>
    <div class="dspg-go">
      <button class="dspg-btn" data-kind="primary" type="button"${state.pending ? ' disabled' : ''}>${state.pending ? copy.drawing : copy.draw}</button>
      <button class="dspg-btn" type="button">${copy.exportFont}</button>
    </div>
  </div>

  ${state.pending ? `
  <div class="dspg-think" role="status">
    <span class="dspg-spark" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="dspg-think-text">
      <b>${state.running ? copy.drawingNow : copy.thinking}</b>
      <span class="dspg-think-sub">${copy.thinkingHint}</span>
    </span>
  </div>` : ''}

  <div class="dspg-grid-wrap">
    <div class="dspg-grid">
      ${state.pending ? `<span class="dspg-cell" data-pending="true">
        <span class="dspg-thumb"><span class="dspg-spark"><i></i><i></i><i></i></span></span>
        <span class="dspg-name">${copy.drawingNow}</span>
      </span>` : ''}
      ${['api', 'database', 'deploy', 'file-text', 'settings', 'user-edit']
        .map((name) => `<button class="dspg-cell" type="button">
          <span class="dspg-thumb">${glyph()}</span>
          <span class="dspg-name">${name}</span>
        </button>`).join('')}
      <button class="dspg-cell" type="button">
        <span class="dspg-thumb">${glyph()}</span>
        <span class="dspg-name">webhook</span>
        <span class="dspg-stale">${copy.stale}</span>
      </button>
    </div>
  </div>
</div>`

const glyph = () => `<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/></svg>`

const COPY_ZH = {
  title: '图标库', newLibrary: '新建', copyLibrary: '复制', adjust: '调整',
  params: '风格参数', spec: 'iconfont 规范', grid: '栅格', stroke: '线宽',
  radius: '外圆角', padding: '安全边距',
  promptPlaceholder: '描述这个图标画什么，例如：一个带折角的文件，右上角有下载箭头',
  draw: '用 AI 绘制', drawing: '正在绘制', thinking: 'AI 正在思考',
  drawingNow: '正在绘制', thinkingHint: '模型先取契约，再交回 SVG；不合规会自己改到通过',
  exportFont: '导出 iconfont', drop: '拖入、粘贴或点击上传参考图 · SVG / PNG',
  stale: '需重绘',
}

const page = (title, tokens, state) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=574">
<title>${title}</title>
<style>
:root{${toDecls(tokens)}}
html,body{margin:0;height:100%}
body{background:var(--dsw-alias-bg-base);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
.panel-wrap{width:574px;height:762px;box-sizing:border-box;padding:0;display:flex;background:var(--dsw-alias-bg-base);border-right:1px solid var(--dsw-alias-border-l1)}
${state.css}
</style>
</head>
<body><div class="panel-wrap">${body(COPY_ZH, state)}</div></body>
</html>`

const clientSource = await readFile(join(root, 'client.js'), 'utf8')
const css = extractStyleCss(clientSource)
const themeSource = await readFile(THEME_CSS, 'utf8')
const tokens = extractTokens(themeSource)

await mkdir(outDir, { recursive: true })
const screens = [
  ['light.html', '面板 · 浅色', tokens.light, { pending: false, prompt: '画一个带折角的文件，右上角有下载箭头' }],
  ['dark.html', '面板 · 深色', tokens.dark, { pending: false, prompt: '画一个带折角的文件，右上角有下载箭头' }],
  ['light-thinking.html', '绘制中 · 浅色', tokens.light, { pending: true, running: true, prompt: '', notice: '已发送到当前对话，模型正在画' }],
  ['dark-thinking.html', '绘制中 · 深色', tokens.dark, { pending: true, running: true, prompt: '', notice: '已发送到当前对话，模型正在画' }],
]
for (const [file, title, values, state] of screens) {
  await writeFile(join(outDir, file), page(title, values, { ...state, css }), 'utf8')
  const missing = ['--dsw-alias-label-primary', '--dsw-alias-button-primary-fill', '--dsw-alias-label-primary-foreground']
    .filter((name) => values[name] === undefined)
  if (missing.length > 0) throw new Error(`${file}: unresolved tokens ${missing.join(', ')}`)
}

console.log('wrote', screens.map(([file]) => file).join(', '), 'to', outDir)
console.log('dark brand-primary =', tokens.dark['--dsw-alias-brand-primary'])
console.log('dark primary-fill  =', tokens.dark['--dsw-alias-button-primary-fill'])
console.log('dark fg on primary =', tokens.dark['--dsw-alias-label-primary-foreground'])
