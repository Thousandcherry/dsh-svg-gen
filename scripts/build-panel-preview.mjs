import { readFileSync, writeFileSync } from 'node:fs'

const path = 'D:/Code/dsh-svg-gen/icon-panel-design/panel.html'
let html = readFileSync(path, 'utf8')

/** Inline icon helpers: one consistent stroke set, matching the panel's own icons. */
const svg = (paths, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${extra}>${paths}</svg>`

const ICONS = {
  code: svg('<path d="M9 8l-4 4 4 4"/><path d="M15 8l4 4-4 4"/>'),
  terminal: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l2 2-2 2"/><path d="M12 14h5"/>'),
  database: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'),
  cloud: svg('<path d="M7 19a5 5 0 0 1 0-10 6 6 0 0 1 11.5 1.6A4.2 4.2 0 0 1 17.5 19H7z"/>'),
  deploy: svg('<path d="M12 3.2l8 4.3-8 4.3-8-4.3 8-4.3z"/><path d="M4 7.5v8.8l8 4.3v-8.8L4 7.5z"/><path d="M20 7.5v8.8l-8 4.3v-8.8L20 7.5z"/>'),
  shield: svg('<path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9.5-4.1-1.9-7-5.2-7-9.5V6l7-3z"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>'),
  settings: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
  chart: svg('<path d="M4 4v16h16"/><path d="M8 16v-4"/><path d="M12 16V9"/><path d="M16 16v-6"/>'),
  rocket: svg('<path d="M12 3c3.2 2.4 5 6.1 5 10l-2.6 3.2H9.6L7 13c0-3.9 1.8-7.6 5-10z"/><path d="M9.6 16.2c-1.6 1.6-1.9 4.2-1.9 4.2s2.6-.3 4.2-1.9"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  upload: svg('<path d="M12 16V5"/><path d="M7.5 9.5L12 5l4.5 4.5"/><path d="M5 19h14"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  download: svg('<path d="M12 5v11"/><path d="M7.5 11.5L12 16l4.5-4.5"/><path d="M5 20h14"/>'),
  spark: svg('<path d="M12 3l1.8 4.9L18.7 9.7l-4.9 1.8L12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8L12 3z"/>'),
}

const cell = (name, icon, stale = false) => `
        <button class="pg-cell" type="button" title="${name}">
          <span class="pg-ico">${ICONS[icon]}</span>
          <span class="pg-name">${name}</span>${stale ? '\n          <span class="pg-stale">需重绘</span>' : ''}
        </button>`

const grid = (entries) => entries.map(([name, icon, stale]) => cell(name, icon, stale)).join('')

const slot = `
      <div class="pg-head">
        <span class="pg-title">图标库</span>
        <span class="pg-count">app-ui · 8</span>
        <span class="pg-grow"></span>
        <button class="pg-btn" type="button">${ICONS.plus}<span style="margin-left:4px">新建</span></button>
      </div>

      <div class="pg-tabs" role="tablist" aria-label="图标库">
        <button class="pg-tab" role="tab" aria-selected="true" type="button">app-ui<span class="n">8</span></button>
        <button class="pg-tab" role="tab" aria-selected="false" type="button">marketing<span class="n">12</span></button>
        <button class="pg-tab" role="tab" aria-selected="false" type="button">brand<span class="n">3</span></button>
      </div>

      <div class="pg-card">
        <div class="pg-card-h">
          <span class="pg-card-t">风格参数</span>
          <span class="pg-card-sub">iconfont 规范</span>
          <span class="pg-grow"></span>
          <button class="pg-btn" data-kind="ghost" type="button">调整</button>
        </div>
        <div class="pg-params">
          <div class="pg-param"><span class="pg-param-k">栅格</span><span class="pg-param-v">24 × 24</span></div>
          <div class="pg-param"><span class="pg-param-k">线宽</span><span class="pg-param-v">2 px</span></div>
          <div class="pg-param"><span class="pg-param-k">外圆角</span><span class="pg-param-v">2 px</span></div>
          <div class="pg-param"><span class="pg-param-k">安全边距</span><span class="pg-param-v">1 px</span></div>
        </div>
      </div>

      <div class="pg-compose">
        <textarea class="pg-prompt" rows="3" placeholder="描述这个图标画什么，例如：一个带折角的文件，右上角有下载箭头">画一个带折角的文件，右上角有下载箭头</textarea>
        <div class="pg-drop" data-has="false" role="button" tabindex="0">
          ${ICONS.upload}
          <span class="pg-drop-name">拖入、粘贴或点击上传参考图 · SVG / PNG</span>
        </div>
        <div class="pg-go">
          <button class="pg-btn" data-kind="primary" type="button" style="flex:1">${ICONS.spark}<span style="margin-left:5px">用 AI 绘制</span></button>
          <button class="pg-btn" type="button">导出 iconfont</button>
        </div>
      </div>

      <div class="pg-grid-wrap">
        <div class="pg-grid">${grid([
          ['code', 'code'],
          ['terminal', 'terminal'],
          ['database', 'database'],
          ['cloud', 'cloud'],
          ['deploy', 'deploy'],
          ['shield', 'shield'],
          ['user-edit', 'user', true],
          ['settings', 'settings'],
        ])}
        </div>
      </div>

      <div class="pg-export">
        <div class="pg-export-h">${ICONS.download}<span>iconfont 已导出</span><span class="ok">· 8 个字形</span></div>
        <div class="pg-files">
          <div class="pg-file"><b>iconfont.ttf</b><a href="#">下载</a></div>
          <div class="pg-file"><b>iconfont.woff</b><a href="#">下载</a></div>
          <div class="pg-file"><b>iconfont.css</b><a href="#">下载</a></div>
          <div class="pg-file"><b>demo.html</b><a href="#">下载</a></div>
        </div>
      </div>
`

// Replace only the two slot contents; everything else in the shell stays byte-identical.
html = html.replace(
  /(<span data-slot="panel-title">)[^<]*(<\/span>)/,
  '$1图标库$2',
)
html = html.replace(
  /(<div data-slot="main">)[\s\S]*?(\n    <\/div>)/,
  `$1${slot}$2`,
)
html = html.replace(
  '</head>',
  '<link rel="stylesheet" href="panel.css">\n</head>',
)

writeFileSync(path, html, 'utf8')
console.log('title ok:', html.includes('>图标库</span>'))
console.log('main filled:', html.includes('pg-compose'))
console.log('css linked:', html.includes('panel.css'))
console.log('shell intact:', html.includes('dsh-shell.css') && html.includes('dsh-sess on'))
