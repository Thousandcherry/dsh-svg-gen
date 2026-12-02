import { renderIcon } from 'file:///D:/Code/dsh-svg-gen/src/icon-style.js'
import { normalizeTokens } from 'file:///D:/Code/dsh-svg-gen/src/tokens.js'
import { resolveSymbol } from 'file:///D:/Code/dsh-svg-gen/src/symbols.js'
import { writeFileSync } from 'node:fs'

const tokens = normalizeTokens({})
const ids = ['code', 'terminal', 'database', 'cloud', 'deploy', 'shield', 'user', 'settings']
const labels = {
  code: '代码',
  terminal: '终端',
  database: '数据库',
  cloud: '云',
  deploy: '部署',
  shield: '安全',
  user: '用户',
  settings: '设置',
}

const cells = ids
  .map((id) => {
    const svg = renderIcon({ symbol: resolveSymbol(id), style: 'outline', tokens, size: 56, title: id })
      .replace(/^<!--.*?-->\s*/, '')
      .replace('stroke="#0F172A"', 'stroke="#111827"')
    return `<figure style="margin:0;display:flex;flex-direction:column;align-items:center;gap:6px">${svg}<figcaption style="font:12px/1.4 -apple-system,'Segoe UI',sans-serif;color:#6b7280">${labels[id]}<span style="display:block;font-size:10px;color:#9ca3af">${id}</span></figcaption></figure>`
  })
  .join('\n    ')

const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>product 线性图标</title></head>
<body style="margin:0;padding:32px;background:#f9fafb;font-family:-apple-system,'Segoe UI',sans-serif">
<div style="max-width:720px;margin:0 auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,.06)">
  <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:4px">
    <h1 style="margin:0;font-size:17px;font-weight:600;color:#111827">product · 线性图标</h1>
    <span style="font-size:12px;color:#9ca3af">8 个 · 24 网格 · 线宽 2</span>
  </div>
  <p style="margin:0 0 22px;font-size:12px;color:#9ca3af">assets/svg-gen/product · 同一份 icon-library.json 渲染</p>
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:22px 12px">
    ${cells}
  </div>
  <p style="margin:24px 0 0;font-size:11px;color:#b0b7c3;border-top:1px solid #f0f1f3;padding-top:14px">追加图标时自动沿用库 token，风格不会漂移。</p>
</div></body></html>
`

writeFileSync('D:/Code/dsh-svg-gen/thumbs.html', html, 'utf8')
console.log('rendered', html.includes('代码') ? 'zh-ok' : 'zh-BROKEN')
