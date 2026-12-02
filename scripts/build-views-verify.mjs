/**
 * Preview the three panel views (card list / detail / workbench) in both
 * themes, using the CSS and theme tokens that actually ship. Used only for
 * design checks; the product UI stays in client.js.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const outDir = join(root, '.scratch', 'views')
const THEME_CSS = String.raw`D:\Program Files\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-theme\src\styles\design-platform.css`

function extractStyleCss(source) {
  const marker = 'const STYLE_CSS = `'
  const start = source.indexOf(marker)
  const bodyStart = start + marker.length
  const end = source.indexOf('\n`', bodyStart)
  return source.slice(bodyStart, end)
}

function extractTokens(css) {
  const wanted = [
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
    '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
    '--dsw-alias-button-primary-fill', '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary', '--dsw-alias-label-primary-foreground',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
  ]
  const statics = new Map()
  for (const m of css.matchAll(/(--dsw-static-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (!statics.has(m[1])) statics.set(m[1], m[2].trim())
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
    const candidates = []
    for (const m of css.matchAll(/(^|\n)([^\n{}]*)\{/g)) {
      if (m[2].trim() !== selector) continue
      const open = m.index + m[0].length
      const close = css.indexOf('\n}', open)
      if (close >= 0) candidates.push(css.slice(open, close))
    }
    const text = candidates.find((chunk) => chunk.includes('--dsw-alias-label-primary:'))
    const out = {}
    for (const m of text.matchAll(/(--dsw-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      if (wanted.includes(m[1])) out[m[1]] = resolveValue(m[2].trim())
    }
    return out
  }
  return { light: block('body'), dark: block('body[data-ds-dark-theme]') }
}

const glyph = () => `<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/></svg>`
const viewTabs = () => `<div class="dspg-viewtabs" role="tablist">
  <button class="dspg-viewtab" aria-selected="true" type="button">图标库</button>
  <button class="dspg-viewtab" aria-selected="false" type="button">工作台</button>
</div>`

const miniIcon = (kind) => {
  const paths = kind === 'edit'
    ? '<path d="M11.5 2.5l2 2L6 12H4v-2z"/><path d="M10 4l2 2"/>'
    : kind === 'copy'
      ? '<rect x="5" y="5" width="8" height="8" rx="1"/><path d="M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/>'
      : kind === 'close'
        ? '<path d="M4 4l8 8M12 4l-8 8"/>'
        : '<path d="M3 4h10M6 4V2h4v2M5 4l.5 9h5L11 4"/>'
  return `<svg viewBox="0 0 16 16" aria-hidden="true">${paths}</svg>`
}

const styleRadio = () => `<div class="dspg-styleradio" role="radiogroup" aria-label="风格">
  <label><input type="radio" name="s" value="outline" checked><span>线性</span></label>
  <label><input type="radio" name="s" value="filled"><span>面性</span></label>
  <label><input type="radio" name="s" value="duotone"><span>双色</span></label>
</div>`

const listView = () => `
<div class="dspg-head"><span class="dspg-title">图标库</span><span class="dspg-grow"></span><button class="dspg-btn" data-kind="primary" type="button">新建图标库</button></div>
${viewTabs()}
<div class="dspg-cards">
  ${[['app-ui', 8, '#8B5E3C'], ['marketing', 12, '#2563EB'], ['brand', 3, '#C4703A'], ['test', 3, '#8B5E3C']]
    .map(([name, count, color]) => `<div class="dspg-libcard" role="button" tabindex="0">
      <div class="dspg-libcard-top"><span class="dspg-swatch" style="background:${color}"></span><span class="dspg-libcard-name">${name}</span></div>
      <div class="dspg-libcard-thumbs">${[1,2,3].map(() => `<img class="dspg-libcard-thumb" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" alt="">`).join('')}</div>
      <div class="dspg-libcard-meta">${count} 个图标 · 24×24</div>
      <div class="dspg-libcard-actions"><button class="dspg-btn" type="button">重命名</button><button class="dspg-btn" type="button">复制</button><button class="dspg-btn" type="button">删除</button></div>
    </div>`).join('')}
</div>`

const detailView = () => `
<div class="dspg-head"><button class="dspg-btn" data-kind="ghost" type="button">返回列表</button><span class="dspg-count">app-ui</span><span class="dspg-grow"></span><button class="dspg-btn" type="button">导出 iconfont</button><button class="dspg-btn" data-kind="primary" type="button">进入工作台</button></div>
${viewTabs()}
<div class="dspg-detailbar">
  <label class="dspg-checkall"><input type="checkbox" checked aria-label="全选图标">全选</label>
  <button class="dspg-btn" type="button">删除选中</button><span class="dspg-grow"></span>${styleRadio()}
</div>
<div class="dspg-grid-wrap"><div class="dspg-grid">
  ${['api', 'database', 'deploy', 'file-text', 'settings', 'user-edit']
    .map((name, i) => `<div class="dspg-detcard" data-picked="${i === 0}">
      <input class="dspg-pick" type="checkbox" ${i === 0 ? 'checked' : ''} aria-label="${name}">
      <button class="dspg-thumb" type="button">${glyph()}</button>
      <span class="dspg-name">${name}</span>
      <div class="dspg-detacts">
        <button class="dspg-iconbtn" type="button" title="修改图标" aria-label="修改图标">${miniIcon('edit')}</button>
        <button class="dspg-iconbtn" type="button" title="复制 SVG 代码" aria-label="复制 SVG 代码">${miniIcon('copy')}</button>
        <button class="dspg-iconbtn" type="button" title="删除" aria-label="删除">${miniIcon('delete')}</button>
      </div>
    </div>`).join('')}
</div></div>`

const sampleSvg = (style) => style === 'outline'
  ? `<svg viewBox="0 0 48 48" width="44" height="44" class="dspg-playsample" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="none" stroke="#000" stroke-width="2"/><path d="M20 16l14 8-14 8z" fill="none" stroke="#000" stroke-width="2"/></svg>`
  : style === 'filled'
    ? `<svg viewBox="0 0 48 48" width="44" height="44" class="dspg-playsample" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#1A1A1A"/><path d="M20 16l14 8-14 8z" fill="#fff"/></svg>`
    : `<svg viewBox="0 0 48 48" width="44" height="44" class="dspg-playsample" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#E5E5E5"/><path d="M20 16l14 8-14 8z" fill="#1A1A1A"/></svg>`

const workbenchView = () => `
<div class="dspg-head"><span class="dspg-title">工作台</span><span class="dspg-count">app-ui · 8</span><span class="dspg-grow"></span></div>
${viewTabs()}
<div class="dspg-rowcards">
  <div class="dspg-card">
    <div class="dspg-card-h"><span class="dspg-card-t">尺寸参数</span><span class="dspg-grow"></span><button class="dspg-btn" data-kind="ghost" type="button">取消</button></div>
    <div class="dspg-form" style="padding:10px 12px 12px">
      <div class="dspg-row"><label class="dspg-param-k" style="width:60px">规范</label><select class="dspg-select"><option selected>Ant Design</option><option>Lucide</option><option>Font Awesome</option><option>Material Symbols</option><option>Heroicons</option></select></div>
      <div class="dspg-row"><label class="dspg-param-k" style="width:60px">栅格</label><select class="dspg-select"><option selected>24 px</option><option>32 px</option><option>48 px</option><option>64 px</option></select></div>
      <div class="dspg-row"><label class="dspg-param-k" style="width:60px">线宽</label><input class="dspg-input" type="number" value="2"></div>
      <div class="dspg-row"><label class="dspg-param-k" style="width:60px">圆角</label><input class="dspg-input" type="number" value="2"></div>
      <div class="dspg-row"><label class="dspg-param-k" style="width:60px">边距</label><input class="dspg-input" type="number" value="1"></div>
      <div class="dspg-row"><button class="dspg-btn" data-kind="primary" type="button">确定</button></div>
    </div>
  </div>
  <div class="dspg-card">
    <div class="dspg-card-h"><span class="dspg-card-t">颜色设置</span><span class="dspg-grow"></span><button class="dspg-btn" data-kind="ghost" type="button">取消</button></div>
    <div class="dspg-presetrow"><select class="dspg-select"><option>配色预设…</option><option selected>黑白主题</option><option>DSH 蓝</option></select><button class="dspg-iconbtn" type="button" title="删除预设" aria-label="删除预设">${miniIcon('delete')}</button></div>
    <div class="dspg-colors">
      <div class="dspg-colorrow"><label>主色</label><input type="color" value="#1a1a1a"></div>
      <div class="dspg-colorrow"><label>辅色</label><input type="color" value="#e5e5e5"></div>
    </div>
    <div class="dspg-presetname"><input class="dspg-input" placeholder="预设名称"><button class="dspg-btn" type="button">保存为预设</button></div>
    <div class="dspg-form" style="padding:8px 12px 10px"><button class="dspg-btn" data-kind="primary" type="button">保存颜色</button></div>
  </div>
</div>
<div class="dspg-samplecard">
  <div class="dspg-samplecard-h">双色预览</div>
  <div class="dspg-samples">
    ${['outline', 'filled', 'duotone'].map((s) => `<div class="dspg-sample">${sampleSvg(s)}<span>${{outline:'线性',filled:'面性',duotone:'双色'}[s]}</span></div>`).join('')}
  </div>
</div>
<div class="dspg-iconedit">
  <div class="dspg-iconedit-h"><span>当前图标：api</span><span class="dspg-grow"></span><button class="dspg-btn" data-kind="ghost" type="button">取消</button></div>
  <textarea>画一个带折角的文件，右上角有下载箭头</textarea>
  <div class="dspg-row"><button class="dspg-btn" type="button">保存描述</button><button class="dspg-btn" type="button">用 AI 绘制</button></div>
</div>
<div class="dspg-compose">
  <textarea class="dspg-prompt" rows="3" placeholder="直接描述画什么、有哪些元素，例如：一个圆形框住一个返回箭头
输入业务操作或物品名称直接生成，例如：电池
上传参考图仿制图标（需模型支持视觉理解），例如：仿制参考图中的图标"></textarea>
  <div class="dspg-sender-att"><button class="dspg-drop" data-has="true" type="button"><span class="dspg-drop-name">参考图已就绪 · Snipaste.png</span></button><button class="dspg-att-remove" type="button" title="移除参考图" aria-label="移除参考图">×</button></div>
  <div class="dspg-sender-bar"><button class="dspg-iconbtn" type="button" title="上传参考图" aria-label="上传参考图">${miniIcon('attach')}</button><span class="dspg-grow"></span><button class="dspg-btn" type="button">导出 iconfont</button><button class="dspg-btn" data-kind="primary" type="button">用 AI 绘制</button></div>
</div>
<div class="dspg-pending">
  <div class="dspg-pending-h">待确认图标<span class="dspg-pending-hint">模型刚画好，确认后才加入图标库</span></div>
  <div class="dspg-pending-list"><div class="dspg-pending-item">
    <div class="dspg-pending-previews">${['outline','filled','duotone'].map(() => `<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" alt="">`).join('')}</div>
    <span class="dspg-pending-name">new-icon</span>
    <div class="dspg-pending-acts"><button class="dspg-btn" data-kind="primary" type="button">加入图标库</button><button class="dspg-btn" type="button">丢弃</button></div>
  </div></div>
</div>
<div class="dspg-detailbar"><span class="dspg-param-k">风格</span>${styleRadio()}</div>
<div class="dspg-grid-wrap"><div class="dspg-grid">
  ${['api', 'database', 'deploy', 'file-text', 'settings', 'user-edit'].map((name) => `<div class="dspg-detcard">
    <button class="dspg-thumb" type="button" title="放大查看">${glyph()}</button>
    <span class="dspg-name">${name}</span>
    <div class="dspg-detacts">
      <button class="dspg-iconbtn" type="button" title="修改图标" aria-label="修改图标">${miniIcon('edit')}</button>
      <button class="dspg-iconbtn" type="button" title="复制 SVG 代码" aria-label="复制 SVG 代码">${miniIcon('copy')}</button>
      <button class="dspg-iconbtn" type="button" title="删除" aria-label="删除">${miniIcon('delete')}</button>
    </div>
  </div>`).join('')}
</div></div>`

// The real modal paints the icon through an <img> whose SVG has viewBox 0 0 48 48;
// CSS scales it by width/height:100% so it fills the 320px grid area. Mirror that
// here (not an inline <svg>) so the design check exercises the shipped selector.
const modalIcon = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'><path d='M24 6L42 39H6Z' fill='#1A1A1A' stroke='#1A1A1A' stroke-width='2' stroke-linejoin='round'/><path d='M23 19h2v10h-2z' fill='#fff' stroke='#fff' stroke-width='2'/><path d='M23 33h2v2h-2z' fill='#fff' stroke='#fff' stroke-width='2'/></svg>`
const modalIconSrc = `data:image/svg+xml,${encodeURIComponent(modalIcon)}`

const modalView = () => `<div class="dspg-modal" role="dialog">
  <div class="dspg-modal-card">
    <div class="dspg-modal-h"><b>warning</b><span class="dspg-grow"></span><button class="dspg-iconbtn" type="button" title="取消">${miniIcon('close')}</button></div>
    <div class="dspg-viewer" style="--dspg-grid:24">
      <img src="${modalIconSrc}" alt="warning">
      <div class="dspg-gridlines"></div>
    </div>
    <div class="dspg-modal-slider"><label>栅格: 24 × 24</label><select class="dspg-select"><option>16 × 16</option><option selected>24 × 24</option><option>32 × 32</option><option>40 × 40</option><option>48 × 48</option><option>56 × 56</option><option>64 × 64</option></select></div>
    <div class="dspg-modal-actions"><button class="dspg-btn" type="button">复制 SVG 代码</button><button class="dspg-btn" data-kind="primary" type="button">确定</button></div>
  </div>
</div>`

const exportModalView = () => `<div class="dspg-modal" role="dialog">
  <div class="dspg-modal-card">
    <div class="dspg-modal-h"><b>导出设置</b><span class="dspg-grow"></span><button class="dspg-iconbtn" type="button" title="取消">${miniIcon('close')}</button></div>
    <div class="dspg-export-form">
      <label class="dspg-export-row"><span>图标尺寸</span><input class="dspg-input" type="number" min="16" max="512" step="8" value="48"></label>
      <label class="dspg-export-row"><span>图标颜色</span><input class="dspg-color-input" type="color" value="#1a1a1a"></label>
      <div class="dspg-export-row"><span>导出风格</span><div class="dspg-export-styles"><label class="dspg-export-style"><input type="checkbox" checked>线性</label><label class="dspg-export-style"><input type="checkbox" checked>面性</label><label class="dspg-export-style"><input type="checkbox" checked>双色</label></div></div>
    </div>
    <p class="dspg-export-note">按当前设置打包为压缩包，不影响原图标；每次导出按时间单独保存。</p>
    <div class="dspg-export-result">
      <div>导出包已生成 · app-ui-iconfont-20261202-151156-a1b2.zip</div>
      <div class="dspg-export-sub">8 个字形 · 26 个文件 · 48px · #1A1A1A</div>
      <a class="dspg-btn" data-kind="primary" href="#" type="button">下载</a>
    </div>
    <div class="dspg-modal-actions"><button class="dspg-btn" data-kind="primary" type="button">开始导出</button></div>
  </div>
</div>`

const page = (title, tokens, css, content, scroll = false) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=574">
<title>${title}</title><style>
:root{${Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(';')}}
html,body{margin:0;height:100%}
body{background:var(--dsw-alias-bg-base);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:var(--dsw-alias-label-primary)}
.panel-wrap{width:574px;height:762px;box-sizing:border-box;display:flex;background:var(--dsw-alias-bg-base)}
${css}
</style></head><body><div class="panel-wrap"><div class="dspg-root"${scroll ? ' data-scroll="true"' : ''}>${content}</div></div></body></html>`

const css = extractStyleCss(await readFile(join(root, 'client.js'), 'utf8'))
const tokens = extractTokens(await readFile(THEME_CSS, 'utf8'))
await mkdir(outDir, { recursive: true })

const screens = [
  ['list-light.html', '列表 · 浅', tokens.light, listView()],
  ['list-dark.html', '列表 · 深', tokens.dark, listView()],
  ['detail-light.html', '详情 · 浅', tokens.light, detailView()],
  ['detail-dark.html', '详情 · 深', tokens.dark, detailView()],
  ['workbench-light.html', '工作台 · 浅', tokens.light, workbenchView()],
  ['workbench-dark.html', '工作台 · 深', tokens.dark, workbenchView()],
  ['modal-light.html', '放大查看 · 浅', tokens.light, workbenchView() + modalView()],
  ['modal-dark.html', '放大查看 · 深', tokens.dark, workbenchView() + modalView()],
  ['export-light.html', '导出设置 · 浅', tokens.light, detailView() + exportModalView()],
  ['export-dark.html', '导出设置 · 深', tokens.dark, detailView() + exportModalView()],
]
for (const [file, title, t, content] of screens) {
  await writeFile(join(outDir, file), page(title, t, css, content, file.startsWith('workbench')), 'utf8')
}
console.log('wrote', screens.map((s) => s[0]).join(', '))
