// dsh-svg-gen client half.
//
// The right-sidebar panel for an icon library. Icons are drawn by the model
// through `svg_gen_ai`; this panel starts that conversation, collects the
// prompt and reference image, shows the parameters that keep a set uniform, and
// lets the user export or copy a library.
//
// Everything the panel renders comes from the Host over the plugin's own routes,
// so the page holds no business logic of its own. The factory stays side-effect
// free: the style element and timers are owned by `apply`'s effects.
window.__ModuleLoader__.load({
  id: 'dsh-svg-gen',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useCallback } = React

    const TAB_ID = 'dsh-svg-gen/gallery'
    const TAB_KIND = 'dsh-svg-gen-gallery'
    const ROUTE_LIBRARIES = '/plugins/dsh-svg-gen/libraries'
    const ROUTE_LIBRARY = '/plugins/dsh-svg-gen/library'
    const ROUTE_SVG = '/plugins/dsh-svg-gen/svg'
    const ROUTE_COPY = '/plugins/dsh-svg-gen/copy'
    const ROUTE_EXPORT = '/plugins/dsh-svg-gen/export'
    const ROUTE_EXPORT_PACK = '/plugins/dsh-svg-gen/export-pack'
    const ROUTE_UPLOAD = '/plugins/dsh-svg-gen/upload'
    const ROUTE_TOKENS = '/plugins/dsh-svg-gen/tokens'
    const ROUTE_ICON = '/plugins/dsh-svg-gen/icon'
    const ROUTE_ICONS = '/plugins/dsh-svg-gen/icons'
    const ROUTE_LIBRARY_DELETE = '/plugins/dsh-svg-gen/library-delete'
    const ROUTE_LIBRARY_RENAME = '/plugins/dsh-svg-gen/library-rename'
    const ROUTE_PENDING = '/plugins/dsh-svg-gen/pending'
    const ROUTE_WORKSPACES = '/plugins/dsh-svg-gen/workspaces'
    const ROUTE_WORKSPACE_TRUST = '/plugins/dsh-svg-gen/workspace-trust'

    const STYLE_IDS = ['outline', 'filled', 'duotone', 'solid']
    const STYLE_NAMES = {
      outline: { zh: '线性', en: 'Outline' },
      filled: { zh: '面性', en: 'Filled' },
      duotone: { zh: '双色', en: 'Duotone' },
      solid: { zh: '单色', en: 'Solid' },
    }
    // Grid presets offered as a dropdown; the Host accepts 16–64.
    const GRID_PRESETS = [16, 24, 32, 40, 48, 56, 64]
    // Mainstream icon specs folded into the drawing contract.
    const ICON_SPECS = [
      ['antd', 'Ant Design'], ['lucide', 'Lucide'], ['fontawesome', 'Font Awesome'],
      ['material', 'Material Symbols'], ['heroicons', 'Heroicons'],
    ]
    // Built-in colour presets. Values chosen by the user.
    const COLOR_PRESETS = {
      '黑白主题': { primary: '#1A1A1A', secondary: '#E5E5E5', accent: '#666666', ink: '#000000', paper: '#FFFFFF' },
      'DSH 蓝': { primary: '#2563EB', secondary: '#BFDBFE', accent: '#F59E0B', ink: '#0F172A', paper: '#FFFFFF' },
    }
    const PALETTE_STORE_KEY = 'dsh-svg-gen/palette-presets'
    const LAST_PRESET_KEY = 'dsh-svg-gen/last-preset'
    const DEFAULT_PRESET = '黑白主题'
    const PALETTE_KEYS = ['primary', 'secondary', 'accent', 'ink', 'paper']

    /** Remember which preset each library last used, so existing libraries
        restore it and brand-new ones start from 黑白主题. */
    function readLastPresets() {
      try {
        const parsed = JSON.parse(globalThis.localStorage?.getItem(LAST_PRESET_KEY) ?? '{}')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      } catch { return {} }
    }
    function rememberPreset(library, name) {
      try {
        const all = readLastPresets()
        all[library] = name
        globalThis.localStorage?.setItem(LAST_PRESET_KEY, JSON.stringify(all))
      } catch { /* storage unavailable */ }
    }

    /** Read custom palette presets from localStorage without throwing. */
    function readPalettePresets() {
      try {
        const raw = globalThis.localStorage?.getItem(PALETTE_STORE_KEY)
        const parsed = raw ? JSON.parse(raw) : {}
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      } catch {
        return {}
      }
    }
    function writePalettePresets(value) {
      try { globalThis.localStorage?.setItem(PALETTE_STORE_KEY, JSON.stringify(value)) } catch { /* storage unavailable */ }
    }

    const COPY = {
      zh: {
        title: '图标库',
        newLibrary: '新建',
        copyLibrary: '复制',
        adjust: '调整',
        params: '风格参数',
        spec: 'iconfont 规范',
        grid: '栅格',
        stroke: '线宽',
        radius: '外圆角',
        padding: '安全边距',
        knockout: '镂空',
        knockoutHint: '面性风格内部细节挖空显示',
        baseFill: '叠加底色',
        on: '开启',
        off: '关闭',
        promptPlaceholder: '直接描述画什么、有哪些元素，例如：一个圆形框住一个返回箭头\n输入业务操作或物品名称直接生成，例如：电池\n上传参考图仿制图标（需模型支持视觉理解），例如：仿制参考图中的图标',
        drop: '拖入、粘贴或点击上传参考图 · SVG / PNG',
        dropReady: '参考图已就绪',
        removeRef: '移除参考图',
        draw: '用 AI 绘制',
        sent: '已发送到当前对话，模型正在画',
        copyFallback: '无法直接发送，提示词已复制——粘贴到输入框发送即可',
        thinking: 'AI 正在思考',
        drawingNow: '正在绘制',
        thinkingHint: '模型先取契约，再交回 SVG；不合规会自己改到通过',
        busy: '对话正在处理，等这一轮结束再试',
        draftBusy: '输入框里有未发送的内容，先清空或发送它，再让我发起绘制',
        exportFont: '导出 iconfont',
        exporting: '导出中…',
        exported: 'iconfont 已导出',
        exportSettings: '导出设置',
        exportSize: '图标尺寸',
        exportColor: '图标颜色',
        exportStyles: '导出风格',
        exportStyleRequired: '至少选择一种导出风格',
        exportNote: '按当前设置打包为压缩包，不影响原图标；每次导出按时间单独保存。',
        exportStart: '开始导出',
        exportReady: '导出包已生成',
        exportFiles: '个文件',
        glyphs: '个字形',
        download: '下载',
        stale: '需重绘',
        empty: '还没有图标。输入描述，点「用 AI 绘制」，模型会按这套参数画出来。',
        noWorkspace: '当前会话还没有工作区目录。打开一个文件夹后再来看。',
        loading: '正在读取图标库…',
        failed: '读取图标库失败',
        retry: '重试',
        createTitle: '新建图标库',
        copyTitle: '复制为',
        namePlaceholder: '库名（小写字母、数字、- _ .）',
        create: '创建',
        confirm: '确定',
        cancel: '取消',
        working: '处理中…',
        icons: '个图标',
        savedNote: '参数已更新；模型绘制过、无法自动重绘的图标已标记「需重绘」。',
        tabLibrary: '图标库',
        tabWorkbench: '工作台',
        detail: '详情',
        back: '返回列表',
        edit: '编辑',
        del: '删除',
        rename: '重命名',
        copy: '复制',
        newLibrary: '新建图标库',
        selectAll: '全选',
        deleteSelected: '删除选中',
        editIcon: '修改图标',
        selectedIcon: '当前图标',
        promptLabel: '绘制描述',
        savePrompt: '保存描述',
        colors: '颜色设置',
        colorPrimary: '主色',
        colorSecondary: '辅色',
        colorAccent: '强调色',
        colorInk: '描边色',
        colorPaper: '底色',
        saveColors: '保存颜色',
        confirmDeleteLibrary: '确定删除图标库「{name}」？此操作不可撤销。',
        confirmDeleteIcon: '确定删除图标「{name}」？此操作不可撤销。',
        confirmDeleteIcons: '确定删除选中的 {n} 个图标？此操作不可撤销。',
        noSelection: '请先选择图标',
        openWorkbench: '进入工作台',
        gridPreset: '预设栅格',
        colorPreset: '配色预设',
        customPreset: '自定义',
        saveAsPreset: '保存为预设',
        presetName: '预设名称',
        savedPreset: '已保存配色预设',
        presetExists: '该预设名称已存在',
        copySvg: '复制 SVG 代码',
        svgCopied: 'SVG 代码已复制',
        selectAllLabel: '全选图标',
        styleLabel: '风格',
        duotonePreview: '双色预览',
        attachRef: '上传参考图',
        sizeParams: '尺寸参数',
        iconSpec: '图标规范',
        deletePreset: '删除预设',
        builtinPreset: '内置',
        customPresetGroup: '自定义',
        addIcon: '加入图标库',
        discardIcon: '丢弃',
        redrawPending: '重新绘制',
        pendingTitle: '待确认图标',
        pendingHint: '模型刚画好，确认后才加入图标库',
        zoomIcon: '放大查看',
        workspace: '工作区',
        pickWorkspace: '选择其他目录…',
        workspaceHint: '图标按工作区隔离，互不干扰',
        switchingWorkspace: '正在切换工作区…',
        workspaceFailed: '读取工作区失败',
      },
      en: {
        title: 'Icon library',
        newLibrary: 'New',
        copyLibrary: 'Copy',
        adjust: 'Adjust',
        params: 'Style tokens',
        spec: 'iconfont spec',
        grid: 'Grid',
        stroke: 'Stroke',
        radius: 'Outer radius',
        padding: 'Safe border',
        knockout: 'Knockout',
        knockoutHint: 'Carve inner details in the filled style',
        baseFill: 'Detail fill',
        on: 'On',
        off: 'Off',
        promptPlaceholder: 'Describe what to draw and its elements, e.g. a circle around a back arrow\nType a business action or object name to generate, e.g. battery\nUpload a reference image to copy it (needs a vision-capable model), e.g. copy the icon in the reference',
        drop: 'Drop, paste or click to upload a reference · SVG / PNG',
        dropReady: 'Reference ready',
        removeRef: 'Remove reference',
        draw: 'Draw with AI',
        sent: 'Sent to this chat — the model is drawing',
        copyFallback: 'Could not send directly; the prompt is copied — paste it and send',
        thinking: 'AI is thinking',
        drawingNow: 'Drawing',
        thinkingHint: 'The model takes the contract, then hands back SVG; it fixes anything the check rejects',
        busy: 'The chat is busy — try again when this turn ends',
        draftBusy: 'The composer has unsent text; clear or send it first',
        exportFont: 'Export iconfont',
        exporting: 'Exporting…',
        exported: 'iconfont exported',
        exportSettings: 'Export settings',
        exportSize: 'Icon size',
        exportColor: 'Icon colour',
        exportStyles: 'Styles',
        exportStyleRequired: 'Select at least one style to export',
        exportNote: 'Packs a .zip with these settings; original icons are untouched. Each export is saved with its own timestamp.',
        exportStart: 'Start export',
        exportReady: 'Export package ready',
        exportFiles: 'files',
        glyphs: 'glyphs',
        download: 'Download',
        stale: 'Needs redraw',
        empty: 'No icons yet. Describe one and press "Draw with AI"; the model draws it to these tokens.',
        noWorkspace: 'This session has no workspace folder yet. Open a folder and come back.',
        loading: 'Reading the icon library…',
        failed: 'Could not read the icon library',
        retry: 'Retry',
        createTitle: 'New icon library',
        copyTitle: 'Copy to',
        namePlaceholder: 'Library name (lowercase, digits, - _ .)',
        create: 'Create',
        confirm: 'OK',
        cancel: 'Cancel',
        working: 'Working…',
        icons: 'icons',
        savedNote: 'Tokens updated; model-drawn icons that cannot be redrawn are marked "Needs redraw".',
        tabLibrary: 'Library',
        tabWorkbench: 'Workbench',
        detail: 'Detail',
        back: 'Back to list',
        edit: 'Edit',
        del: 'Delete',
        rename: 'Rename',
        copy: 'Copy',
        newLibrary: 'New library',
        selectAll: 'Select all',
        deleteSelected: 'Delete selected',
        editIcon: 'Edit icon',
        selectedIcon: 'Current icon',
        promptLabel: 'Drawing prompt',
        savePrompt: 'Save prompt',
        colors: 'Colours',
        colorPrimary: 'Primary',
        colorSecondary: 'Secondary',
        colorAccent: 'Accent',
        colorInk: 'Ink',
        colorPaper: 'Paper',
        saveColors: 'Save colours',
        confirmDeleteLibrary: 'Delete library "{name}"? This cannot be undone.',
        confirmDeleteIcon: 'Delete icon "{name}"? This cannot be undone.',
        confirmDeleteIcons: 'Delete {n} selected icons? This cannot be undone.',
        noSelection: 'Select an icon first',
        openWorkbench: 'Open workbench',
        gridPreset: 'Grid preset',
        colorPreset: 'Colour preset',
        customPreset: 'Custom',
        saveAsPreset: 'Save as preset',
        presetName: 'Preset name',
        savedPreset: 'Palette preset saved',
        presetExists: 'That preset name already exists',
        copySvg: 'Copy SVG code',
        svgCopied: 'SVG code copied',
        selectAllLabel: 'Select all icons',
        styleLabel: 'Style',
        duotonePreview: 'Duotone preview',
        attachRef: 'Attach reference',
        sizeParams: 'Size parameters',
        iconSpec: 'Icon spec',
        deletePreset: 'Delete preset',
        builtinPreset: 'Built-in',
        customPresetGroup: 'Custom',
        addIcon: 'Add to library',
        discardIcon: 'Discard',
        redrawPending: 'Redraw',
        pendingTitle: 'Pending icons',
        pendingHint: 'Just drawn by the model — confirm before adding to the library',
        zoomIcon: 'Zoom in',
        workspace: 'Workspace',
        pickWorkspace: 'Choose another folder…',
        workspaceHint: 'Icons are isolated per workspace',
        switchingWorkspace: 'Switching workspace…',
        workspaceFailed: 'Could not read workspaces',
      },
    }

    /**
     * Panel styles.
     *
     * Every colour is a `--dsw-alias-*` token, so the panel follows the app's
     * light and dark themes with no per-theme block. The token list is the
     * authoritative one from the Theme service; names that do not exist there
     * (the older `border-subtle` / `fill-accent` guesses) are not used.
     */
    const STYLE_CSS = `
.dspg-rootwrap{display:flex;flex-direction:column;height:100%;min-height:0}
.dspg-root{display:flex;flex-direction:column;height:100%;min-height:0;font-size:13px;color:var(--dsw-alias-label-primary)}
/* The workbench has many stacked sections; let the whole column scroll so no
   section is squeezed out when the panel is short. The icon grid inside then
   grows with its content instead of owning a second nested scrollbar. */
.dspg-root[data-scroll="true"]{overflow-y:auto}
.dspg-root[data-scroll="true"] .dspg-grid-wrap{overflow-y:visible;flex:0 0 auto}
.dspg-head{display:flex;align-items:center;gap:8px;height:56px;padding:0 20px;box-sizing:border-box;border-bottom:1px solid var(--dsw-alias-border-l1);flex:0 0 auto}
.dspg-title{font-size:16px;font-weight:600;letter-spacing:-.01em}
.dspg-count{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dspg-grow{flex:1}
.dspg-btn{height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:500 12px/1 inherit;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:0 0 auto;transition:background 120ms ease,transform 120ms ease}
.dspg-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dspg-btn:active:not(:disabled){transform:scale(.97)}
.dspg-btn:disabled{opacity:.45;cursor:default}
.dspg-btn[data-kind="ghost"]{border-color:transparent;background:transparent}
.dspg-btn[data-kind="ghost"]:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
/* Primary actions everywhere (confirm/save/draw/add/download/export) share one
   filled treatment; fill + foreground must be a token pair so dark theme works. */
.dspg-btn[data-kind="primary"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.dspg-btn[data-kind="primary"]:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill);filter:brightness(1.06)}
.dspg-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dspg-tabs{display:flex;gap:6px;padding:0 16px 12px;overflow-x:auto;flex:0 0 auto}
.dspg-tab{height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:12px/1 inherit;cursor:pointer;white-space:nowrap}
/* Selected and primary surfaces pair a fill with its own foreground token.
   --dsw-alias-brand-primary is near-white in the dark theme, so pairing it
   with literal white text painted white-on-white; the button pair swaps
   correctly in both themes. */
.dspg-tab[aria-selected="true"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.dspg-tab .n{margin-left:5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dspg-tab[aria-selected="true"] .n{color:inherit;opacity:.72}
.dspg-card{margin:0 16px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);flex:0 0 auto}
/* Two cards side by side on one row; each keeps its own header and body. */
.dspg-rowcards{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 16px 12px;align-items:start}
.dspg-rowcards .dspg-card{margin:0;min-width:0}
/* Standalone sample block: one row showing all three styles. */
.dspg-samplecard{margin:0 16px 12px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);flex:0 0 auto}
/* Pending icons awaiting the user's add/discard decision. */
.dspg-pending{margin:0 16px 12px;padding:10px 12px;border:1px solid var(--dsw-alias-brand-primary);border-radius:12px;background:var(--dsw-alias-bg-layer-1);flex:0 0 auto}
.dspg-pending-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dspg-pending-hint{font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary);margin-left:6px}
.dspg-pending-list{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.dspg-pending-item{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
.dspg-pending-previews{display:flex;gap:4px;flex:0 0 auto}
.dspg-pending-thumb{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);cursor:pointer}
.dspg-pending-thumb:hover{border-color:var(--dsw-alias-brand-primary)}
.dspg-pending-previews img{width:30px;height:30px;display:block}
.dspg-pending-name{font-size:12px;color:var(--dsw-alias-label-primary);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dspg-pending-acts{display:flex;gap:4px;flex:0 0 auto}
/* Enlarged icon viewer with a grid overlay the user can resize. */
.dspg-modal{position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.5));padding:16px}
.dspg-modal-card{width:100%;max-width:420px;max-height:90vh;overflow-y:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.25)}
.dspg-modal-h{display:flex;align-items:center;gap:8px;margin-bottom:12px}
.dspg-modal-h b{font-size:14px;color:var(--dsw-alias-label-primary)}
.dspg-viewer{position:relative;width:min(300px,100%);aspect-ratio:1;margin:0 auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;display:grid;place-items:center}
.dspg-viewer img{position:relative;z-index:1;width:100%;height:100%;object-fit:contain}
.dspg-gridlines{position:absolute;inset:0;z-index:2;pointer-events:none;background-image:linear-gradient(to right,var(--dsw-alias-border-l2) 1px,transparent 1px),linear-gradient(to bottom,var(--dsw-alias-border-l2) 1px,transparent 1px);background-size:calc(100% / var(--dspg-grid)) calc(100% / var(--dspg-grid));opacity:.5}
.dspg-modal-slider{display:flex;align-items:center;gap:8px;margin-top:14px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-modal-slider input[type="range"]{flex:1;min-height:24px;accent-color:var(--dsw-alias-brand-primary)}
.dspg-modal-actions{display:flex;gap:6px;justify-content:flex-end;margin-top:14px}
.dspg-export-form{display:flex;flex-direction:column;gap:10px}
.dspg-export-row{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-primary)}
.dspg-export-row span{min-width:64px}
.dspg-export-row .dspg-input{flex:1}
.dspg-color-input{width:40px;height:28px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);cursor:pointer}
.dspg-export-styles{display:flex;gap:10px;flex-wrap:wrap}
.dspg-export-style{display:inline-flex;align-items:center;gap:4px;min-height:24px;font-size:12px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dspg-export-style input{width:24px;height:24px;accent-color:var(--dsw-alias-brand-primary);margin:0}
.dspg-export-note{margin:10px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dspg-export-result{margin-top:12px;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);font-size:12px;color:var(--dsw-alias-label-primary)}
.dspg-export-result .dspg-export-sub{margin:4px 0 8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-export-result .dspg-btn{display:inline-block;text-decoration:none}
.dspg-samplecard-h{font-size:12px;font-weight:600;margin-bottom:8px}
.dspg-samples{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.dspg-sample{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
.dspg-sample span{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-card-h{display:flex;align-items:center;gap:6px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dspg-card-t{font-size:12px;font-weight:600}
.dspg-card-sub{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-params{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--dsw-alias-border-l1);border-radius:0 0 12px 12px;overflow:hidden}
.dspg-param{background:var(--dsw-alias-bg-layer-1);padding:9px 12px;display:flex;flex-direction:column;gap:3px}
.dspg-param-k{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-param-v{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
/* Ant Design X Sender-style composer: one bordered box holding the textarea,
   an optional attachment chip row, and a bottom action bar. */
/* The composer is the panel's primary action surface: give it a stronger
   border, one elevation step above the surrounding cards, and a soft lift so
   it reads as one deliberate block in both themes (all via semantic tokens). */
.dspg-compose{position:relative;margin:0 16px 12px;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-2);box-shadow:0 1px 2px rgba(0,0,0,.06),0 6px 18px rgba(0,0,0,.06);overflow:hidden;flex:0 0 auto;transition:border-color 160ms ease,box-shadow 160ms ease}
.dspg-compose:hover{border-color:var(--dsw-alias-brand-primary)}
.dspg-compose:focus-within{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary),0 8px 22px rgba(0,0,0,.08)}
/* 改写自 流光输入框（AI Glow Input），MIT。颜色改为 --dsw-alias-* 语义令牌，尺寸/文案改为图标工作台自己的。 */
.dspg-compose{--ag-acc:var(--dsw-alias-brand-primary)}
.dspg-compose .ag-halo{position:absolute;inset:0;z-index:0;border-radius:14px;overflow:hidden;opacity:0;filter:blur(14px);transition:opacity .46s;pointer-events:none}
.dspg-compose .ag-halo::before{content:"";position:absolute;left:50%;top:50%;width:520px;height:520px;margin:-260px 0 0 -260px;background:conic-gradient(from 0deg,transparent 0 24%,var(--ag-acc) 48%,#a855f7 68%,var(--dsw-alias-state-error-primary,#ff375f) 84%,var(--dsw-alias-state-warn-primary,#ffb340) 93%,transparent 100%);animation:dspg-ag-spin 2.4s linear infinite;animation-play-state:paused}
.dspg-compose[data-thinking="true"] .ag-halo{opacity:.55}
.dspg-compose[data-thinking="true"] .ag-halo::before{animation-play-state:running}
.dspg-compose .ag-beam{position:absolute;inset:0;z-index:1;border-radius:14px;padding:2px;box-sizing:border-box;overflow:hidden;pointer-events:none;opacity:0;transition:opacity .44s}
.dspg-compose .ag-beam::before{content:"";position:absolute;left:50%;top:50%;width:520px;height:520px;margin:-260px 0 0 -260px;background:conic-gradient(from 0deg,transparent 0 14%,color-mix(in srgb,var(--ag-acc) 42%,transparent) 28%,var(--ag-acc) 46%,#38bdf8 58%,#a855f7 72%,var(--dsw-alias-state-error-primary,#ff375f) 84%,var(--dsw-alias-state-warn-primary,#ffb340) 93%,transparent 100%);animation:dspg-ag-spin 2.4s linear infinite;animation-play-state:paused}
.dspg-compose .ag-beam::after{content:"";position:absolute;inset:2px;border-radius:12px;background:var(--dsw-alias-bg-layer-2)}
.dspg-compose[data-thinking="true"] .ag-beam{opacity:1}
.dspg-compose[data-thinking="true"] .ag-beam::before{animation-play-state:running}
.dspg-compose > .dspg-prompt,.dspg-compose > .dspg-sender-att,.dspg-compose > .dspg-sender-bar{position:relative;z-index:2}
/* 改写自 流光输入框（AI Glow Input）的发送/停止变形，MIT。 */
.dspg-btn.dspg-ag-act{position:relative;transition:background-color .32s,transform .52s cubic-bezier(.34,1.4,.64,1),box-shadow .32s}
.dspg-btn.dspg-ag-act:active:not(:disabled){transform:scale(.97);transition:transform .1s cubic-bezier(.3,0,.5,1)}
.dspg-ag-act .ag-up{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;transition:opacity .22s,transform .44s cubic-bezier(.34,1.4,.64,1)}
.dspg-ag-act .ag-stop{position:absolute;width:10px;height:10px;border-radius:3px;background:var(--dsw-alias-label-primary-foreground);opacity:0;transform:scale(.4) rotate(-45deg);transition:opacity .22s,transform .48s cubic-bezier(.34,1.4,.64,1)}
.dspg-ag-act[data-thinking="true"] .ag-up{opacity:0;transform:translateY(-5px) scale(.55)}
.dspg-ag-act[data-thinking="true"] .ag-stop{opacity:1;transform:scale(1) rotate(0deg)}
@keyframes dspg-ag-spin{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.dspg-compose .ag-halo::before,.dspg-compose .ag-beam::before{animation:none;transform:rotate(36deg)}.dspg-ag-act .ag-up,.dspg-ag-act .ag-stop{transition:none}}
.dspg-compose .dspg-prompt{border:0;border-radius:0;background:transparent;min-height:64px;padding:12px 14px 6px}
.dspg-compose .dspg-prompt:focus-visible{outline:none}
.dspg-sender-att{display:flex;align-items:center;gap:8px;padding:0 14px 10px;flex-wrap:wrap}
.dspg-sender-att .dspg-drop{min-height:34px;padding:4px 8px;flex:1 1 auto;justify-content:flex-start;text-align:left}
.dspg-att-remove{flex:0 0 auto;min-width:24px;min-height:24px;width:24px;height:24px;display:grid;place-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:16px;line-height:1;cursor:pointer}
.dspg-att-remove:hover{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dspg-sender-bar{display:flex;align-items:center;gap:6px;padding:8px 10px;margin:0 2px 2px 2px;border-radius:0 0 14px 14px;border-top:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dspg-sender-bar .dspg-grow{flex:1}
.dspg-sender-bar .dspg-btn[data-kind="primary"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.dspg-prompt{width:100%;box-sizing:border-box;min-height:60px;resize:none;padding:9px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:13px/1.55 inherit}
.dspg-prompt::placeholder{color:var(--dsw-alias-label-secondary)}
.dspg-prompt:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.dspg-drop{display:flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:8px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;color:var(--dsw-alias-label-secondary);font-size:12px;background:transparent;cursor:pointer;text-align:center;font-family:inherit}
.dspg-drop[data-has="true"]{border-style:solid;border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);justify-content:flex-start}
.dspg-drop:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dspg-drop img{width:32px;height:32px;object-fit:contain;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.dspg-drop-name{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.dspg-go{display:flex;gap:6px}
.dspg-go .dspg-btn[data-kind="primary"]{flex:1;background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.dspg-go .dspg-btn[data-kind="primary"]:hover:not(:disabled){filter:brightness(1.06)}
.dspg-grid-wrap{flex:1 1 auto;min-height:0;overflow-y:auto;padding:0 16px 16px}
.dspg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:8px}
.dspg-cell{display:flex;flex-direction:column;align-items:center;gap:7px;padding:12px 6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;font:inherit;color:inherit;transition:border-color 140ms ease,transform 140ms ease}
.dspg-cell:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px)}
.dspg-cell:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dspg-thumb{width:40px;height:40px;display:grid;place-items:center}
.dspg-thumb img{width:40px;height:40px;display:block}
.dspg-name{font-size:12px;color:var(--dsw-alias-label-secondary);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Status meaning lives in the dot; the words use the primary label colour so
   they stay legible on both themes (the status accent alone is ~2:1 on white). */
.dspg-stale{font-size:12px;color:var(--dsw-alias-label-primary);display:flex;align-items:center;gap:5px}
.dspg-stale::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-warn-primary);flex:0 0 auto}
.dspg-empty{padding:26px 8px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.7}
.dspg-error{padding:10px 16px;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary)}
/* Same treatment as the stale badge: a green dot carries the status and the
   text uses the high-contrast label colour. */
.dspg-ok{margin:8px 16px 0;padding:8px 12px;border:1px solid var(--dsw-alias-state-success-primary);border-radius:8px;background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary);display:flex;align-items:center;gap:7px}
.dspg-ok::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);flex:0 0 auto;margin-left:2px}
.dspg-form{display:flex;flex-direction:column;gap:8px;padding:10px 16px 12px;flex:0 0 auto}
.dspg-row{display:flex;gap:6px;align-items:center}
.dspg-input{flex:1 1 auto;min-width:0;height:28px;padding:0 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:12px/1 inherit}
.dspg-input::placeholder{color:var(--dsw-alias-label-secondary)}
.dspg-switch{position:relative;flex:0 0 auto;width:40px;height:24px;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background 180ms ease,border-color 180ms ease}
.dspg-switch[data-on="true"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent}
.dspg-switch-knob{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform 180ms ease}
.dspg-switch[data-on="true"] .dspg-switch-knob{transform:translateX(16px)}
.dspg-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dspg-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.dspg-export{margin:0 16px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;flex:0 0 auto}
.dspg-export-h{display:flex;align-items:center;gap:6px;padding:9px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);font-size:12px;font-weight:600}
.dspg-export-h .ok{color:var(--dsw-alias-state-success-primary);font-weight:400}
.dspg-files{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--dsw-alias-border-l1)}
.dspg-file{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 12px;background:var(--dsw-alias-bg-layer-1);font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-file b{font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dsw-alias-label-primary)}
.dspg-file a{color:var(--dsw-alias-brand-primary);text-decoration:none;display:inline-flex;align-items:center;min-height:24px;padding:0 4px;border-radius:4px}
.dspg-file a:hover{text-decoration:underline;background:var(--dsw-alias-bg-layer-2)}
.dspg-meta{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5}

/* ---------- "the model is working" ----------
   Three dots that pulse in sequence, plus the state as words. Color comes from
   the brand accent so the strip reads as activity, not as a warning; the
   animation is short and low-amplitude so a long draw does not become noise,
   and it stops entirely for a reader who asked for reduced motion. */
.dspg-think{display:flex;align-items:center;gap:10px;margin:0 16px 12px;padding:9px 12px;border:1px solid var(--dsw-alias-border-l1);border-left:2px solid var(--dsw-alias-brand-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-1);flex:0 0 auto}
.dspg-spark{display:inline-flex;align-items:center;gap:3px;flex:0 0 auto;height:14px}
.dspg-spark i{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-brand-primary);animation:dspg-pulse 1.15s ease-in-out infinite}
.dspg-spark i:nth-child(2){animation-delay:.16s}
.dspg-spark i:nth-child(3){animation-delay:.32s}
.dspg-think-text{display:flex;flex-direction:column;gap:1px;min-width:0}
.dspg-think-text b{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dspg-think-sub{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.45}
@keyframes dspg-pulse{0%,100%{opacity:.25;transform:scale(.8)}45%{opacity:1;transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.dspg-spark i{animation:none;opacity:.7}}
/* A cell whose draw is in flight keeps its place and shows the same pulse, so
   the grid does not jump when the icon lands. */
.dspg-cell[data-pending="true"]{border-style:dashed;border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);cursor:default}
.dspg-cell[data-pending="true"] .dspg-thumb{color:var(--dsw-alias-brand-primary)}
.dspg-cell[data-pending="true"] .dspg-name{color:var(--dsw-alias-label-primary)}

/* ---------- two top-level views ---------- */
.dspg-workspacebar{display:flex;align-items:center;gap:8px;padding:8px 20px 4px;flex:0 0 auto}
.dspg-ws-label{flex:0 0 auto;color:var(--dsw-alias-label-secondary);font:500 11px/1 inherit}
.dspg-ws-select{flex:1 1 auto;min-width:0;height:26px;font:12px/1 inherit}
.dspg-viewtabs{display:flex;gap:2px;padding:10px 20px 0;border-bottom:1px solid var(--dsw-alias-border-l1);flex:0 0 auto}
.dspg-viewtab{flex:0 0 auto;height:30px;padding:0 14px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:500 12px/1 inherit;cursor:pointer}
.dspg-viewtab:hover{color:var(--dsw-alias-label-primary)}
.dspg-viewtab[aria-selected="true"]{background:transparent;color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--dsw-alias-button-primary-fill)}
.dspg-viewtab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}

/* library cards */
.dspg-cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px 16px;overflow-y:auto;flex:1 1 auto;min-height:0;align-content:start}
.dspg-libcard{display:flex;flex-direction:column;gap:8px;padding:14px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);text-align:left;cursor:pointer;font:inherit;color:inherit;position:relative;transition:border-color 140ms ease,transform 140ms ease}
.dspg-libcard:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px)}
.dspg-libcard:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dspg-libcard-top{display:flex;align-items:center;gap:9px}
.dspg-swatch{width:12px;height:12px;border-radius:3px;border:1px solid var(--dsw-alias-border-l2);flex:0 0 auto;box-shadow:inset 0 0 0 1px rgba(0,0,0,.06)}
.dspg-libcard-name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dspg-libcard-thumbs{display:flex;gap:6px;align-items:center;min-height:28px}
.dspg-libcard-thumb{width:28px;height:28px;object-fit:contain;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.dspg-libcard-meta{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dspg-libcard-actions{display:flex;gap:4px;margin-top:2px}
.dspg-libcard-actions .dspg-btn{height:24px;padding:0 7px;font-size:12px}
.dspg-libcard[data-selected="true"]{border-color:var(--dsw-alias-brand-primary)}

/* detail / icon grid with checkboxes */
.dspg-detailbar{display:flex;align-items:center;gap:6px;padding:8px 16px;flex:0 0 auto;flex-wrap:wrap}
.dspg-detailbar .dspg-grow{flex:1}
.dspg-pick{position:absolute}
.dspg-cell[data-picked="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}

/* colour settings */
.dspg-colors{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--dsw-alias-border-l1);border-top:1px solid var(--dsw-alias-border-l1)}
.dspg-colorrow{display:flex;align-items:center;gap:8px;padding:7px 12px;background:var(--dsw-alias-bg-layer-1)}
.dspg-colorrow label{font-size:12px;color:var(--dsw-alias-label-secondary);flex:1}
.dspg-colorrow input[type="color"]{width:28px;height:24px;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;cursor:pointer}

/* ---------- interaction upgrades ---------- */
/* Select-all checkbox sits in the detail bar as a normal inline control. */
.dspg-checkall{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary);cursor:pointer;min-height:24px}
/* The element is 24×24 (tappable) but a transparent 4px border leaves a 16px
   visual box, so the checkbox looks small without shrinking the hit area. */
.dspg-checkall input,.dspg-pick{appearance:none;-webkit-appearance:none;width:24px;height:24px;margin:0;box-sizing:border-box;border:4px solid transparent;border-radius:5px;background:var(--dsw-alias-bg-layer-1) padding-box;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);cursor:pointer;flex:0 0 auto}
.dspg-checkall input:checked,.dspg-pick:checked{background:var(--dsw-alias-brand-primary) padding-box url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 6.2l2.2 2.2 4.8-5' fill='none' stroke='white' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/12px no-repeat;box-shadow:none}
.dspg-checkall input:focus-visible,.dspg-pick:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
/* Detail card: a relative wrapper holds the checkbox at its top-right corner;
   the inner icon button is a plain, non-positioned element. */
.dspg-detcard{position:relative;display:flex;flex-direction:column;align-items:center;gap:5px;padding:22px 4px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.dspg-detcard[data-picked="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
/* Checkbox sits in the reserved top padding, not over the icon; the 24px box
   is a transparent hit area with a 16px visual glyph. */
.dspg-detcard .dspg-pick{top:2px;left:4px}
.dspg-detcard .dspg-thumb{padding:0;width:40px;height:40px;display:grid;place-items:center;border:none;}
.dspg-detcard .dspg-thumb img{width:40px;height:40px;display:block}
.dspg-detacts{display:flex;gap:4px;align-items:center;justify-content:center}
.dspg-iconbtn{width:24px;height:24px;min-width:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:12px/1 inherit;cursor:pointer}
.dspg-iconbtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dspg-iconbtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dspg-iconbtn svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
/* Style radio (Chinese labels) */
.dspg-styleradio{display:flex;gap:2px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);flex:0 0 auto}
.dspg-styleradio label{display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}
.dspg-styleradio input{position:absolute;opacity:0;width:1px;height:1px}
.dspg-styleradio input:checked + span{color:var(--dsw-alias-label-primary);font-weight:600}
.dspg-styleradio label:has(input:checked){background:var(--dsw-alias-bg-layer-1);box-shadow:0 0 0 1px var(--dsw-alias-border-l1)}
/* Grid preset select */
.dspg-select{height:28px;min-width:0;flex:1;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:12px/1 inherit;cursor:pointer}
/* Colour preset chips */
.dspg-playsample{display:block}
.dspg-playbox{display:flex;align-items:center;justify-content:center;gap:10px;margin:10px 12px 0;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
.dspg-playcap{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.6}
.dspg-playcap b{color:var(--dsw-alias-label-primary);font-weight:600}
.dspg-presetrow{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px 0}
.dspg-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:12px/1 inherit;cursor:pointer}
.dspg-chip[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dspg-chip .dot{width:10px;height:10px;border-radius:50%;border:1px solid var(--dsw-alias-border-l2)}
.dspg-presetname{display:flex;gap:6px;padding:8px 12px}
`

    const activeLanguage = (locale) => {
      try {
        const snapshot = locale?.getSnapshot?.()
        const value = snapshot?.active ?? snapshot?.language ?? snapshot
        return typeof value === 'string' && value.startsWith('en') ? 'en' : 'zh'
      } catch {
        return 'zh'
      }
    }

    /** Stable stand-ins, so the panel's hook calls stay unconditional. */
    const NO_INPUT = () => ''
    const NO_STATUS = () => false

    /**
     * One place for every panel request. `context` carries the panel's session
     * id and chosen workspace so the Host can pin the request to the right
     * workspace instead of guessing from the last tool call.
     */
    const withContext = (url, context) => {
      if (!context) return url
      const params = new URLSearchParams()
      if (context.sessionId) params.set('sessionId', context.sessionId)
      if (context.root) params.set('root', context.root)
      const query = params.toString()
      if (!query) return url
      return `${url}${url.includes('?') ? '&' : '?'}${query}`
    }
    const post = async (url, body, context) => {
      const payload = context ? { ...(body ?? {}), ...context } : body
      const response = await fetch(withContext(url, context), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || `${response.status} ${response.statusText}`)
      return data
    }

    /** DELETE with a JSON body, using the same error surface as `post`. */
    const del = async (url, body, context) => {
      const payload = context ? { ...(body ?? {}), ...context } : body
      const response = await fetch(withContext(url, context), {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || `${response.status} ${response.statusText}`)
      return data
    }

    /** Read a File into the base64 payload the upload route expects. */
    const fileToPayload = (file) => new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(new Error('Could not read the file.'))
      reader.onload = () => {
        const result = String(reader.result ?? '')
        const comma = result.indexOf(',')
        resolve({ data: comma >= 0 ? result.slice(comma + 1) : '', mediaType: file.type, name: file.name })
      }
      reader.readAsDataURL(file)
    })

    /**
     * Navigation state survives switching away to another plugin/window and back.
     * The tab body is unmounted when its pane is hidden, so React state alone is
     * lost. Persist only the cheap navigation fields (not icons/colours) in
     * sessionStorage, scoped per tab, and restore them on mount.
     */
    const NAV_STORE_KEY = 'dsh-svg-gen/nav'
    /** Per-session workspace choice, so two tabs never fight over the root. */
    const WORKSPACE_STORE_KEY = 'dsh-svg-gen/workspace'
    function readWorkspaceChoice() {
      try {
        const parsed = JSON.parse(globalThis.sessionStorage?.getItem(WORKSPACE_STORE_KEY) ?? '{}')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      } catch { return {} }
    }
    function writeWorkspaceChoice(sessionId, root) {
      try {
        const all = readWorkspaceChoice()
        all[sessionId] = root
        globalThis.sessionStorage?.setItem(WORKSPACE_STORE_KEY, JSON.stringify(all))
      } catch { /* storage unavailable */ }
    }
    function readNav() {
      try {
        const parsed = JSON.parse(globalThis.sessionStorage?.getItem(NAV_STORE_KEY) ?? '{}')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      } catch { return {} }
    }
    function writeNav(patch) {
      try {
        const next = { ...readNav(), ...patch }
        globalThis.sessionStorage?.setItem(NAV_STORE_KEY, JSON.stringify(next))
      } catch { /* storage unavailable */ }
    }

    function Gallery(props) {
      const locale = props.locale
      const lang = activeLanguage(locale)
      const copy = COPY[lang]
      // Restore where the user was before the pane was hidden. All reads are
      // defensive: a missing/corrupt value simply falls back to the list page.
      const savedNav = useMemo(() => readNav(), [])

      // Tab-slot standard props. The panel cannot call the model itself, but the
      // tab body sits inside the Session and receives the composer's own action
      // face, so "Draw with AI" can hand the request to the conversation for
      // real instead of only copying text to the clipboard.
      //
      // The hook call below is unconditional even though the prop is documented
      // as always present for session scope: substituting a stable no-op keeps
      // the hook order fixed if an assembly ever omits it.
      const inputActions = props.inputActions
      const sessionId = props.sessionId
      const readInput = props.useInput ?? NO_INPUT
      const readStatus = props.useSessionStatus ?? NO_STATUS
      const draft = readInput((state) => state?.draft ?? '')
      const phase = readInput((state) => state?.phase ?? 'plain')
      const running = readStatus((map) => (sessionId ? map?.get(sessionId)?.running === true : false))

      const [root, setRoot] = useState(null)
      const [workspaces, setWorkspaces] = useState([])
      const [workspaceRoot, setWorkspaceRoot] = useState(null)
      const [sessionWorkspace, setSessionWorkspace] = useState(null)
      const [workspaceReady, setWorkspaceReady] = useState(false)
      const [libraries, setLibraries] = useState([])
      const [active, setActive] = useState(savedNav.active ?? null)
      const [state, setState] = useState({ status: 'idle', message: '' })
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState({ kind: '', text: '' })
      const [form, setForm] = useState(null)
      const [formValue, setFormValue] = useState('')
      const [prompt, setPrompt] = useState('')
      const [reference, setReference] = useState(null)
      const [dragging, setDragging] = useState(false)
      const [exported, setExported] = useState(null)
      const [editingTokens, setEditingTokens] = useState(false)
      const [draftTokens, setDraftTokens] = useState(null)
      /** A draw we started whose turn has not finished; drives the thinking effect. */
      const [pending, setPending] = useState(null)
      const [sawRunning, setSawRunning] = useState(false)

      // Two-view navigation: list (card grid) → detail (one library) → workbench.
      const [view, setView] = useState(['list', 'detail', 'workbench'].includes(savedNav.view) ? savedNav.view : 'list')
      const [selected, setSelected] = useState(new Set())
      const [editingIcon, setEditingIcon] = useState(savedNav.editingIcon ?? null)
      const [colorDraft, setColorDraft] = useState(null)
      const [palettePresets, setPalettePresets] = useState(() => ({ ...COLOR_PRESETS, ...readPalettePresets() }))
      const [activePreset, setActivePreset] = useState(null)
      const [presetName, setPresetName] = useState('')
      // Style filter (Chinese labels) — which generated variant to view.
      const [viewStyle, setViewStyle] = useState(STYLE_IDS.includes(savedNav.viewStyle) ? savedNav.viewStyle : 'outline')
      // Icons staged by a commit, awaiting the user's add/discard decision.
      // Kept in sessionStorage so the list is visible immediately when the tab
      // is reopened, before the async refresh finishes.
      const [pendingIcons, setPendingIcons] = useState(() => (
        savedNav.pendingLibrary === savedNav.active && Array.isArray(savedNav.pendingIcons)
          ? savedNav.pendingIcons : []
      ))
      // Enlarged icon viewer (modal) with an adjustable grid overlay.
      const [zoomIcon, setZoomIcon] = useState(null)
      const [zoomStyle, setZoomStyle] = useState('outline')
      const [zoomGrid, setZoomGrid] = useState(24)
      // Timestamped iconfont export (detail view): parameters + result.
      const [exportOpen, setExportOpen] = useState(false)
      const [exportSize, setExportSize] = useState(48)
      const [exportColor, setExportColor] = useState('#1A1A1A')
      const [exportStyles, setExportStyles] = useState(['outline', 'filled', 'duotone'])
      const [exportResult, setExportResult] = useState(null)

      // Persist navigation whenever it changes, so returning to the tab lands
      // back on the same library and view instead of the card grid.
      useEffect(() => {
        writeNav({ view, active, editingIcon, viewStyle, pendingIcons, pendingLibrary: active })
      }, [view, active, editingIcon, viewStyle, pendingIcons])

      /** Request context that pins every call to this panel's workspace. */
      const context = useMemo(() => ({
        ...(sessionId ? { sessionId } : {}),
        ...(workspaceRoot ? { root: workspaceRoot } : {}),
      }), [sessionId, workspaceRoot])

      /**
       * Discover workspaces, then choose the one this panel should show: a
       * remembered manual choice for this session if still valid, otherwise the
       * session's own cwd. Runs before the library list so the first load is
       * pinned to the correct workspace.
       */
      const loadWorkspaces = useCallback(async () => {
        try {
          const response = await fetch(withContext(ROUTE_WORKSPACES, sessionId ? { sessionId } : null), { credentials: 'same-origin' })
          if (!response.ok) return
          const data = await response.json()
          const list = Array.isArray(data.workspaces) ? data.workspaces : []
          setWorkspaces(list)
          if (data.current) setSessionWorkspace(data.current)
          const allowed = new Set(list.map((item) => item.root))
          const remembered = sessionId ? readWorkspaceChoice()[sessionId] : undefined
          const chosen = (remembered && allowed.has(remembered))
            ? remembered
            : (data.current && allowed.has(data.current) ? data.current : (data.current ?? null))
          setWorkspaceRoot((current) => current ?? chosen)
          setWorkspaceReady(true)
        } catch {
          setWorkspaceReady(true)
          // Keep whatever workspace is already selected; the list still loads.
        }
      }, [sessionId])

      useEffect(() => { loadWorkspaces() }, [loadWorkspaces])

      /** Switch this panel to another workspace and reload everything. */
      const switchWorkspace = useCallback(async (nextRoot, { trust = false } = {}) => {
        if (!nextRoot || nextRoot === workspaceRoot) return
        setWorkspaceRoot(nextRoot)
        if (sessionId) writeWorkspaceChoice(sessionId, nextRoot)
        if (trust && sessionId) {
          try { await post(ROUTE_WORKSPACE_TRUST, { root: nextRoot }, { sessionId }) } catch { /* surface via notice on next load */ }
          await loadWorkspaces()
        }
        setActive(null)
        setSelected(new Set())
        setNotice({ kind: '', text: '' })
      }, [sessionId, workspaceRoot, loadWorkspaces])

      /** Pick a directory through DSH's native folder picker, then trust it. */
      const pickDirectory = useCallback(async () => {
        const uiWorkspace = props.uiWorkspace
        if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== 'function') {
          setNotice({ kind: 'error', text: copy.workspaceFailed })
          return
        }
        try {
          const picked = await uiWorkspace.pickDirectory()
          if (!picked) return
          setNotice({ kind: 'ok', text: copy.switchingWorkspace })
          await switchWorkspace(picked, { trust: true })
        } catch (error) {
          setNotice({ kind: 'error', text: error instanceof Error ? error.message : copy.workspaceFailed })
        }
      }, [props.uiWorkspace, switchWorkspace, copy])

      const load = useCallback(async () => {
        setState({ status: 'loading', message: '' })
        try {
          const response = await fetch(withContext(ROUTE_LIBRARIES, context), { credentials: 'same-origin' })
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
          const data = await response.json()
          if (!data.workspace) {
            setRoot(null)
            setLibraries([])
            setState({ status: 'no-workspace', message: '' })
            return
          }
          const list = Array.isArray(data.libraries) ? data.libraries.filter((item) => !item.error) : []
          setRoot(data.workspace)
          setLibraries(list)
          setActive((current) => (current && list.some((item) => item.name === current) ? current : (list[0]?.name ?? null)))
          setState({ status: list.length === 0 ? 'empty' : 'ready', message: '' })
        } catch (error) {
          setState({ status: 'failed', message: error instanceof Error ? error.message : String(error) })
        }
      }, [context])

      const reload = useCallback(async () => {
        try {
          const response = await fetch(withContext(ROUTE_LIBRARIES, context), { credentials: 'same-origin' })
          if (!response.ok) return
          const data = await response.json()
          if (!data.workspace) return
          const list = Array.isArray(data.libraries) ? data.libraries.filter((item) => !item.error) : []
          setRoot(data.workspace)
          setLibraries(list)
          setActive((current) => (current && list.some((item) => item.name === current) ? current : (list[0]?.name ?? null)))
          setState((current) => (current.status === 'failed' || current.status === 'no-workspace'
            ? { status: list.length === 0 ? 'empty' : 'ready', message: '' }
            : current))
        } catch {
          // A background refresh failure keeps the current snapshot visible.
        }
      }, [context])

      // Do not list libraries until the workspace has been resolved; otherwise
      // the first request would use the Host's legacy fallback and could show
      // the wrong workspace for a moment.
      useEffect(() => { if (workspaceReady) load() }, [workspaceReady, load])

      /** Fetch icons staged for review in the active library. */
      const loadPending = useCallback(async () => {
        if (!active) { setPendingIcons([]); return }
        try {
          const response = await fetch(withContext(`${ROUTE_PENDING}?library=${encodeURIComponent(active)}`, context), { credentials: 'same-origin' })
          if (!response.ok) return
          const data = await response.json()
          setPendingIcons(Array.isArray(data.pending) ? data.pending : [])
        } catch { /* keep the last known list */ }
      }, [active, context])

      useEffect(() => { loadPending() }, [loadPending])

      // The chat may draw an icon while the panel is open; poll gently — and
      // faster while a draw we started is in flight, so the new icon appears
      // without the user doing anything.
      useEffect(() => {
        const tick = () => { reload(); loadPending() }
        const timer = setInterval(tick, pending === null ? 5000 : 1800)
        const onFocus = () => tick()
        try { window.addEventListener('focus', onFocus) } catch { /* no window */ }
        return () => {
          clearInterval(timer)
          try { window.removeEventListener('focus', onFocus) } catch { /* ignore */ }
        }
      }, [reload, loadPending, pending])

      /**
       * Clear the thinking state when the turn we started has finished.
       *
       * `sawRunning` guards the race: the panel submits and then polls, so the
       * first sample can still read `running: false` before the Host has begun
       * the turn. Waiting for one true sample before accepting a false one stops
       * the effect from flickering off in the same tick it appeared.
       */
      useEffect(() => {
        if (pending === null) return
        if (running) {
          if (!sawRunning) setSawRunning(true)
          return
        }
        if (!sawRunning) return
        setPending(null)
        setSawRunning(false)
        reload()
      }, [pending, running, sawRunning, reload])

      const library = libraries.find((item) => item.name === active)
      const icons = useMemo(() => (library?.icons ?? []).filter((icon) => icon.styles.includes(viewStyle)), [library, viewStyle])
      const srcFor = useCallback((file) => withContext(`${ROUTE_SVG}?path=${encodeURIComponent(file)}`, context), [context])

      // Seed the colour preset when a library is selected: a brand-new library
      // (no icons yet) starts on 黑白主题; an existing one restores whatever
      // preset it last used. Only re-seed when the library itself changes.
      useEffect(() => {
        if (!active || !library) return
        const remembered = readLastPresets()[active]
        const name = (library.count ?? 0) === 0 ? DEFAULT_PRESET : (remembered ?? DEFAULT_PRESET)
        const palette = palettePresets[name]
        if (!palette) return
        setActivePreset(name)
        setColorDraft({ ...palette })
      }, [active, library?.count])

      const runAction = useCallback(async (label, action) => {
        setBusy(label)
        setNotice({ kind: '', text: '' })
        try {
          const result = await action()
          await reload()
          return result
        } catch (error) {
          setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) })
          return undefined
        } finally {
          setBusy('')
        }
      }, [reload])

      /** Upload a reference image from a drop, a paste, or the file picker. */
      const uploadReference = useCallback(async (file) => {
        if (!file || !active) return
        const done = await runAction('upload', async () => {
          const payload = await fileToPayload(file)
          return post(ROUTE_UPLOAD, { library: active, ...payload }, context)
        })
        if (done) setReference({ path: done.path, name: file.name, preview: URL.createObjectURL(file) })
      }, [active, runAction, context])

      /** Detach the reference image: clear client state and release the object URL. */
      const removeReference = useCallback(() => {
        setReference((current) => {
          if (current?.preview) {
            try { URL.revokeObjectURL(current.preview) } catch { /* ignore */ }
          }
          return null
        })
      }, [])

      // A paste anywhere in the panel attaches an image, which is how people
      // usually bring in a screenshot to trace.
      useEffect(() => {
        const onPaste = (event) => {
          const files = [...(event.clipboardData?.files ?? [])]
          const image = files.find((file) => file.type === 'image/svg+xml' || file.type === 'image/png')
          if (image) {
            event.preventDefault()
            uploadReference(image)
          }
        }
        try { window.addEventListener('paste', onPaste) } catch { return undefined }
        return () => { try { window.removeEventListener('paste', onPaste) } catch { /* ignore */ } }
      }, [uploadReference])

      const submitName = useCallback(async () => {
        const name = formValue.trim()
        if (!name) return
        const mode = form
        let done
        if (mode === 'rename') {
          done = await runAction(mode, () => post(ROUTE_LIBRARY_RENAME, { from: active, to: name }, context))
        } else {
          done = await runAction(mode, () => (mode === 'new'
            ? post(ROUTE_LIBRARIES, { name }, context)
            : post(ROUTE_COPY, { from: active, to: name }, context)))
        }
        if (done) {
          const finalName = done.library ?? name
          setForm(null)
          setFormValue('')
          setActive(finalName)
          // A brand-new library has no icons yet: land in the workbench so the
          // user can immediately set parameters and draw the first one.
          if (mode === 'new') {
            setView('workbench')
            setEditingIcon(null)
            setPrompt('')
          }
          setNotice({ kind: 'ok', text: mode === 'new'
            ? `${copy.create}：${finalName}`
            : mode === 'rename' ? `${copy.rename} → ${finalName}` : `${copy.copyLibrary} → ${finalName}` })
        }
      }, [form, formValue, active, runAction, copy, context])

      const exportFont = useCallback(async () => {
        if (!active) return
        const done = await runAction('export', () => post(ROUTE_EXPORT, { library: active }, context))
        if (done) {
          setExported(done)
          setNotice({ kind: 'ok', text: `${copy.exported} · ${done.glyphs} ${copy.glyphs}` })
        }
      }, [active, runAction, copy, context])

      /** Build a timestamped .zip with the chosen size/colour, without touching the library. */
      const exportPack = useCallback(async () => {
        if (!active) return
        if (exportStyles.length === 0) {
          setNotice({ kind: 'error', text: copy.exportStyleRequired })
          return
        }
        const done = await runAction('export-pack', () => post(ROUTE_EXPORT_PACK, {
          library: active, size: exportSize, color: exportColor, styles: exportStyles,
        }, context))
        if (done) {
          setExportResult(done)
          setNotice({ kind: 'ok', text: `${copy.exportReady} · ${done.name}` })
        }
      }, [active, exportSize, exportColor, exportStyles, runAction, copy, context])

      /**
       * Hand the prompt to the conversation, for real.
       *
       * `inputActions.setDraft` writes the composed request into this Session's
       * own composer and `submit()` sends it, so the current chat model — with
       * whatever model and reasoning effort the user picked — receives the task
       * as their next message. The panel never calls a model directly.
       *
       * Two things can stand in the way: an unsent draft (replacing a person's
       * typing without asking would lose it) and a busy turn. Refusing with one
       * sentence is honest; silently doing nothing is what made the button look
       * like it had "already finished".
       */
      /** Compose the chat request for a new icon or a single-style redraw. */
      const buildDrawMessage = useCallback(({ active: libraryName, text, parameters, reference: ref, editingIcon: iconId, viewStyle: style, workspace }) => {
        const lines = [
          iconId
            ? [
              `用 svg_gen_ai 给图标库「${libraryName}」重画图标「${iconId}」。`,
              `只重画当前风格 ${style}，commit 时 styles=["${style}"]，不要生成其他风格；保持原有栅格/线宽/圆角/配色一致。`,
            ].join('\n')
            : [
              `用 svg_gen_ai 给图标库「${libraryName}」画一个图标。`,
              '请给出 3 套不同的设计方案供用户挑选：分别用名称 <图标名>-a、<图标名>-b、<图标名>-c 各 commit 一次，每套都按契约生成 outline/filled/duotone 三种风格三张预览。三套要在构图或细节上明显不同，不要只是颜色差异。',
            ].join('\n'),
          `要画的是：${text}`,
          // When the panel is pinned to a different workspace than this session's
          // cwd, tell the model which workspace to write into; otherwise it would
          // draw into the session cwd and disagree with the panel.
          workspace ? `目标工作区：workspace="${workspace}"（每次 svg_gen_ai 调用都要带这个 workspace 参数，图标写到该工作区的 assets/svg-gen/）。` : '',
          parameters ? `库参数：${parameters}（begin 会返回完整契约和风格锚点）。` : '',
          ref ? `参考图在 ${ref.path}。` : '',
          '先 begin 拿契约，再 commit 提交你画的 SVG；不合格就照报错改到通过。',
        ]
        return lines.filter(Boolean).join('\n')
      }, [])

      /** Deliver a composed draw request to this session's composer. */
      const sendDraw = useCallback(async (message, startedText) => {
        const canSend = inputActions !== undefined && typeof inputActions.setDraft === 'function'
        if (!canSend) {
          try {
            await navigator.clipboard.writeText(message)
            setNotice({ kind: 'ok', text: copy.copyFallback })
          } catch {
            setNotice({ kind: 'error', text: message })
          }
          return
        }
        if (draft.trim().length > 0) {
          setNotice({ kind: 'error', text: copy.draftBusy })
          return false
        }
        if (running || phase !== 'plain') {
          setNotice({ kind: 'error', text: copy.busy })
          return false
        }
        inputActions.setDraft(message)
        inputActions.submit()
        setSawRunning(false)
        setPending({ icon: active, at: Date.now(), started: startedText })
        setPrompt('')
        setEditingIcon(null)
        setNotice({ kind: 'ok', text: copy.sent })
        return true
      }, [inputActions, copy, draft, running, phase, active])

      const requestDraw = useCallback(async () => {
        const text = prompt.trim()
        if (!text || !active) return
        const parameters = library
          ? `${library.tokens.grid}×${library.tokens.grid} 栅格、线宽 ${library.tokens.strokeWidth}、外圆角 ${library.tokens.radius}`
          : ''
        const message = buildDrawMessage({
          active, text, parameters, reference, editingIcon, viewStyle,
          workspace: workspaceRoot && workspaceRoot !== sessionWorkspace ? workspaceRoot : undefined,
        })
        await sendDraw(message, text)
      }, [prompt, active, library, reference, buildDrawMessage, sendDraw, workspaceRoot, sessionWorkspace])

      const saveTokens = useCallback(async () => {
        if (!active || !draftTokens) return
        const done = await runAction('tokens', () => post(ROUTE_TOKENS, { library: active, tokens: draftTokens }, context))
        if (done) {
          setEditingTokens(false)
          setDraftTokens(null)
          // A library whose model-drawn icons cannot be redrawn needs an action,
          // not a note: the model has to draw them again against the new tokens.
          if (done.stale?.length > 0) {
            setPrompt(`按新的风格参数重画这些图标：${done.stale.slice(0, 6).join('、')}`)
            setNotice({ kind: 'ok', text: copy.savedNote })
          } else {
            setNotice({ kind: 'ok', text: '' })
          }
        }
      }, [active, draftTokens, runAction, copy, context])

      /**
       * A play-glyph preview in each of the three styles. The same circle+triangle
       * contour is painted three ways, so the user sees at a glance how 线性 /
       * 面性 / 双色 apply the current palette. Colours come from the live draft.
       */
      const playSample = (palette, style) => {
        const primary = palette?.primary ?? '#1A1A1A'
        const secondary = palette?.secondary ?? '#E5E5E5'
        const paper = palette?.paper ?? '#FFFFFF'
        // The outline sample uses the editable 主色 so it follows colour changes
        // (the palette's ink is a fixed library default not exposed in settings).
        const stroke = { fill: 'none', stroke: primary, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
        if (style === 'outline') {
          return h('svg', { viewBox: '0 0 48 48', width: 44, height: 44, 'aria-hidden': 'true', className: 'dspg-playsample' },
            h('circle', { cx: 24, cy: 24, r: 18, ...stroke }),
            h('path', { d: 'M20 16l14 8-14 8z', ...stroke }))
        }
        if (style === 'filled') {
          return h('svg', { viewBox: '0 0 48 48', width: 44, height: 44, 'aria-hidden': 'true', className: 'dspg-playsample' },
            h('circle', { cx: 24, cy: 24, r: 19, fill: primary }),
            h('path', { d: 'M20 16l14 8-14 8z', fill: paper }))
        }
        // duotone: 辅色 fills the body, 主色 draws the accent detail.
        return h('svg', { viewBox: '0 0 48 48', width: 44, height: 44, 'aria-hidden': 'true', className: 'dspg-playsample' },
          h('circle', { cx: 24, cy: 24, r: 19, fill: secondary }),
          h('path', { d: 'M20 16l14 8-14 8z', fill: primary }))
      }

      /** Put a preset's colours into the draft so "Save colours" applies them. */
      const applyColorPreset = useCallback((name) => {
        const palette = palettePresets[name]
        if (!palette) return
        setColorDraft({ ...palette })
        setActivePreset(name)
        if (active) rememberPreset(active, name)
      }, [palettePresets, active])

      /** Save the current draft palette under a user-chosen name. */
      const saveColorPreset = useCallback(() => {
        const name = presetName.trim()
        if (!name) return
        // Colours are shown expanded straight from the library palette, so the
        // draft may be null until the user edits a swatch. Save the visible set.
        const palette = colorDraft ?? library?.tokens?.palette
        if (!palette) return
        if (COLOR_PRESETS[name] || palettePresets[name]) {
          setNotice({ kind: 'error', text: copy.presetExists })
          return
        }
        const next = { ...palettePresets, [name]: { ...palette } }
        setPalettePresets(next)
        writePalettePresets(Object.fromEntries(
          Object.entries(next).filter(([key]) => !COLOR_PRESETS[key]),
        ))
        setActivePreset(name)
        if (active) rememberPreset(active, name)
        setPresetName('')
        setNotice({ kind: 'ok', text: copy.savedPreset })
      }, [presetName, colorDraft, library, active, palettePresets, copy])

      /** Delete a custom (non built-in) palette preset. */
      const deleteColorPreset = useCallback((name) => {
        if (!name || COLOR_PRESETS[name]) return
        const next = { ...palettePresets }
        delete next[name]
        setPalettePresets(next)
        writePalettePresets(next)
        if (activePreset === name) setActivePreset(null)
        setNotice({ kind: 'ok', text: `${copy.deletePreset} · ${name}` })
      }, [palettePresets, activePreset, copy])

      /** Add a staged icon to the library, or discard it. */
      const decidePending = useCallback(async (name, accept) => {
        if (!active || !name) return
        const done = await runAction('pending', () => (accept
          ? post(ROUTE_PENDING, { library: active, name }, context)
          : del(ROUTE_PENDING, { library: active, name }, context)))
        if (done) {
          await loadPending()
          setNotice({ kind: 'ok', text: accept ? `${copy.addIcon} · ${name}` : `${copy.discardIcon} · ${name}` })
        }
      }, [active, runAction, loadPending, copy, context])

      /** Discard all staged candidates and ask the model for three fresh ones. */
      const redrawPending = useCallback(async () => {
        if (!active || pendingIcons.length === 0) return
        const names = pendingIcons.map((item) => item.id).filter(Boolean)
        const done = await runAction('pending-redraw', async () => {
          for (const name of names) await del(ROUTE_PENDING, { library: active, name }, context)
          return true
        })
        if (!done) return
        await loadPending()
        // Reuse the first candidate's prompt, stripping the auto-generated
        // redraw/explore headers so the user's own request stays intact.
        const raw = String(pendingIcons[0]?.prompt ?? '').trim()
        const text = raw
          .split('\n')
          .filter((line) => !/^(重画图标|用 svg_gen_ai|只重画当前风格|请给出 3 套|要画的是：|原描述：|补充要修改的地方：|库参数：|先 begin)/.test(line))
          .join('\n')
          .trim() || raw
        const parameters = library
          ? `${library.tokens.grid}×${library.tokens.grid} 栅格、线宽 ${library.tokens.strokeWidth}、外圆角 ${library.tokens.radius}`
          : ''
        const message = buildDrawMessage({
          active, text, parameters, reference, editingIcon: null, viewStyle,
          workspace: workspaceRoot && workspaceRoot !== sessionWorkspace ? workspaceRoot : undefined,
        })
        await sendDraw(message, text)
      }, [active, pendingIcons, runAction, loadPending, library, reference, buildDrawMessage, sendDraw, viewStyle, context, workspaceRoot, sessionWorkspace])

      /** Copy an icon's SVG source to the clipboard. */
      const copySvg = useCallback(async (icon) => {
        if (!icon?.id) return
        const path = icon.files?.[viewStyle] ?? icon.files?.outline
        if (!path) return
        try {
          const response = await fetch(`${ROUTE_SVG}?path=${encodeURIComponent(path)}`, { credentials: 'same-origin' })
          const text = await response.text()
          await navigator.clipboard.writeText(text)
          setNotice({ kind: 'ok', text: copy.svgCopied })
        } catch {
          setNotice({ kind: 'error', text: copy.copyFallback })
        }
      }, [viewStyle, copy])

      /** Helpers that move between views, resetting transient state. */
      const openDetail = useCallback((name) => {
        setActive(name)
        setSelected(new Set())
        setView('detail')
        setNotice({ kind: '', text: '' })
      }, [])

      const openWorkbench = useCallback((name, icon) => {
        if (name) setActive(name)
        setView('workbench')
        setNotice({ kind: '', text: '' })
        setEditingTokens(false)
        setColorDraft(null)
        if (icon) {
          // Put the current icon's identity straight into the main composer so
          // the user only has to add what should change — no separate dialog.
          setEditingIcon(icon.id)
          setPrompt([
            `重画图标「${icon.id}」（图标库：${name ?? active} · 风格：${viewStyle}）。`,
            icon.prompt ? `原描述：${icon.prompt}` : '',
            '补充要修改的地方：',
          ].filter(Boolean).join('\n'))
        } else {
          setEditingIcon(null)
          setPrompt('')
        }
      }, [active, viewStyle])

      const togglePick = useCallback((id) => {
        setSelected((current) => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      /** Delete one or several icons, with confirmation. */
      const removeIcons = useCallback(async (ids) => {
        const names = ids.filter(Boolean)
        if (names.length === 0) {
          setNotice({ kind: 'error', text: copy.noSelection })
          return
        }
        const message = names.length === 1
          ? copy.confirmDeleteIcon.replace('{name}', names[0])
          : copy.confirmDeleteIcons.replace('{n}', String(names.length))
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(message)) return
        const done = await runAction('delete', () => (names.length === 1
          ? del(ROUTE_ICON, { library: active, name: names[0] }, context)
          : post(ROUTE_ICONS, { library: active, names }, context)))
        if (done) {
          setSelected(new Set())
          setEditingIcon(null)
          setNotice({ kind: 'ok', text: `${copy.del} · ${names.length}` })
        }
      }, [active, runAction, copy, context])

      /** Delete a whole library, with confirmation; return to the list view. */
      const removeLibrary = useCallback(async (name) => {
        const message = copy.confirmDeleteLibrary.replace('{name}', name)
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(message)) return
        const done = await runAction('delete-lib', () => del(ROUTE_LIBRARY_DELETE, { name }, context))
        if (done) {
          setView('list')
          setActive(null)
          setNotice({ kind: 'ok', text: `${copy.del} · ${name}` })
        }
      }, [runAction, copy, context])

      if (state.status === 'no-workspace') {
        return h('div', { className: 'dspg-root' },
          h('div', { className: 'dspg-empty' }, copy.noWorkspace),
          h('div', { className: 'dspg-form' },
            h('button', { type: 'button', className: 'dspg-btn', onClick: load }, copy.retry)))
      }
      if (state.status === 'loading' && libraries.length === 0) {
        return h('div', { className: 'dspg-root' }, h('div', { className: 'dspg-empty' }, copy.loading))
      }
      if (state.status === 'failed') {
        return h('div', { className: 'dspg-root' },
          h('div', { className: 'dspg-error' }, `${copy.failed}：${state.message}`),
          h('div', { className: 'dspg-form' },
            h('button', { type: 'button', className: 'dspg-btn', onClick: load }, copy.retry)))
      }

      const nameForm = form !== null
        ? h('div', { className: 'dspg-form' },
          h('div', { className: 'dspg-row' },
            h('input', {
              className: 'dspg-input',
              placeholder: copy.namePlaceholder,
              value: formValue,
              onChange: (event) => setFormValue(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') submitName() },
              autoFocus: true,
            }),
            h('button', { type: 'button', className: 'dspg-btn', 'data-kind': 'primary', disabled: Boolean(busy), onClick: submitName },
              busy === form ? copy.working : (form === 'new' ? copy.create : form === 'rename' ? copy.confirm : copy.confirm)),
            h('button', { type: 'button', className: 'dspg-btn', onClick: () => setForm(null) }, copy.cancel)))
        : null

      const tokens = library?.tokens
      const showTokens = editingTokens && draftTokens

      /** Shared top bar: title + the two view tabs. */
      const viewTabs = h('div', { className: 'dspg-viewtabs', role: 'tablist' },
        h('button', {
          type: 'button', role: 'tab', className: 'dspg-viewtab',
          'aria-selected': view === 'list' || view === 'detail',
          onClick: () => { setView('list'); setNotice({ kind: '', text: '' }) },
        }, copy.tabLibrary),
        h('button', {
          type: 'button', role: 'tab', className: 'dspg-viewtab',
          'aria-selected': view === 'workbench',
          onClick: () => openWorkbench(active),
        }, copy.tabWorkbench))

      /** Shared workspace picker shown above every view. */
      const workspaceBar = h('div', { className: 'dspg-workspacebar', title: copy.workspaceHint },
        h('span', { className: 'dspg-ws-label' }, copy.workspace),
        h('select', {
          className: 'dspg-select dspg-ws-select',
          value: workspaceRoot ?? '',
          disabled: Boolean(busy),
          'aria-label': copy.workspace,
          onChange: (event) => switchWorkspace(event.target.value),
        },
        ...workspaces.map((item) => h('option', { key: item.root, value: item.root }, item.label))),
        h('button', {
          type: 'button', className: 'dspg-btn', disabled: Boolean(busy),
          onClick: pickDirectory,
        }, copy.pickWorkspace))

      const noticeBar = notice.text
        ? h('div', { className: notice.kind === 'error' ? 'dspg-error' : 'dspg-ok' }, notice.text)
        : null

      // Small inline glyphs for the icon-card actions. Paths are drawn on a
      // 16-box and inherit currentColor so they follow the theme.
      const miniIcon = (kind) => h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        ...(kind === 'edit'
          ? [h('path', { key: 'p', d: 'M11.5 2.5l2 2L6 12H4v-2z' }), h('path', { key: 'b', d: 'M10 4l2 2' })]
          : kind === 'copy'
            ? [h('rect', { key: 'a', x: 5, y: 5, width: 8, height: 8, rx: 1 }), h('path', { key: 'b', d: 'M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2' })]
            : kind === 'attach'
              ? [h('path', { key: 'a', d: 'M13 3a3 3 0 0 1 4 4l-6 6a5 5 0 0 1-7-7l6-6' }), h('path', { key: 'b', d: 'M6 8l6 6' })]
              : kind === 'close'
                ? [h('path', { key: 'a', d: 'M4 4l8 8M12 4l-8 8' })]
                : [h('path', { key: 'a', d: 'M3 4h10M6 4V2h4v2M5 4l.5 9h5L11 4' })]))

      /**
       * One icon card used by both the library detail and the workbench grid:
       * click the thumbnail opens the zoom modal; edit / copy / delete actions
       * match the library card's icon buttons.
       */
      const iconCard = (icon, withCheckbox) => h('div', {
        key: `${icon.id}-${viewStyle}`,
        className: 'dspg-detcard',
        'data-picked': withCheckbox ? selected.has(icon.id) : undefined,
      },
      withCheckbox ? h('input', {
        type: 'checkbox', className: 'dspg-pick',
        checked: selected.has(icon.id),
        onChange: () => togglePick(icon.id),
        'aria-label': icon.id,
      }) : null,
      h('button', {
        type: 'button', className: 'dspg-thumb', title: copy.zoomIcon,
        onClick: () => { setZoomIcon(icon); setZoomStyle(viewStyle); setZoomGrid(library?.tokens?.grid ?? 24) },
      }, h('img', { src: srcFor(icon.files[viewStyle]), alt: icon.id, loading: 'lazy', decoding: 'async' })),
      h('span', { className: 'dspg-name' }, icon.id),
      icon.stale ? h('span', { className: 'dspg-stale' }, copy.stale) : null,
      h('div', { className: 'dspg-detacts' },
        h('button', {
          type: 'button', className: 'dspg-iconbtn', title: copy.editIcon,
          'aria-label': copy.editIcon, onClick: () => openWorkbench(active, icon),
        }, miniIcon('edit')),
        h('button', {
          type: 'button', className: 'dspg-iconbtn', title: copy.copySvg,
          'aria-label': copy.copySvg, onClick: () => copySvg(icon),
        }, miniIcon('copy')),
        h('button', {
          type: 'button', className: 'dspg-iconbtn', title: copy.del,
          'aria-label': copy.del, disabled: Boolean(busy),
          onClick: () => removeIcons([icon.id]),
        }, miniIcon('delete'))))

      // Shared Chinese-labelled style radio: the generator writes three variants
      // (outline / filled / duotone); this switches which one the grid shows.
      const styleRadio = h('div', { className: 'dspg-styleradio', role: 'radiogroup', 'aria-label': copy.styleLabel },
        ...['outline', 'filled', 'duotone'].map((id) =>
          h('label', { key: id },
            h('input', {
              type: 'radio', name: `dspg-style-${view}`, value: id,
              checked: viewStyle === id,
              onChange: () => setViewStyle(id),
            }),
            h('span', null, STYLE_NAMES[id].zh))))

      // ---- view 1: library card grid ----
      const listView = h('div', { className: 'dspg-root' },
        h('div', { className: 'dspg-head' },
          h('span', { className: 'dspg-title' }, copy.title),
          h('span', { className: 'dspg-grow' }),
          h('button', {
            type: 'button', className: 'dspg-btn', 'data-kind': 'primary', disabled: Boolean(busy),
            onClick: () => { setForm('new'); setFormValue('') },
          }, copy.newLibrary)),
        workspaceBar,
        viewTabs,
        nameForm,
        noticeBar,
        h('div', { className: 'dspg-cards' },
          libraries.map((item) => h('div', {
            key: item.name,
            className: 'dspg-libcard',
            'data-selected': item.name === active,
            role: 'button', tabIndex: 0,
            onClick: () => openDetail(item.name),
            onKeyDown: (event) => { if (event.key === 'Enter') openDetail(item.name) },
          },
          h('div', { className: 'dspg-libcard-top' },
            h('span', { className: 'dspg-swatch', style: { background: item.tokens?.palette?.primary ?? '#2563EB' } }),
            h('span', { className: 'dspg-libcard-name' }, item.name)),
          // First three icons, always the outline variant, as thumbnails.
          h('div', { className: 'dspg-libcard-thumbs' },
            ...(item.icons ?? []).slice(0, 3).map((icon) => {
              const file = icon.files?.outline
              return file ? h('img', {
                key: icon.id, className: 'dspg-libcard-thumb',
                src: srcFor(file), alt: icon.id, loading: 'lazy', decoding: 'async',
              }) : null
            })),
          h('div', { className: 'dspg-libcard-meta' }, `${item.count ?? 0} ${copy.icons} · ${item.tokens?.grid ?? 24}×${item.tokens?.grid ?? 24}`),
          h('div', { className: 'dspg-libcard-actions', onClick: (event) => event.stopPropagation() },
            h('button', {
              type: 'button', className: 'dspg-btn', disabled: Boolean(busy),
              onClick: () => { setActive(item.name); setForm('rename'); setFormValue(item.name) },
            }, copy.rename),
            h('button', {
              type: 'button', className: 'dspg-btn', disabled: Boolean(busy),
              onClick: () => { setActive(item.name); setForm('copy'); setFormValue('') },
            }, copy.copy),
            h('button', {
              type: 'button', className: 'dspg-btn', disabled: Boolean(busy),
              onClick: () => removeLibrary(item.name),
            }, copy.del))))))

      // ---- view 2: one library's icon detail ----
      // Reuse `icons` (computed with all the other hooks above the early
      // returns). A useMemo here would be skipped on the first loading render,
      // breaking React's hook order and blanking the whole panel.
      const detailIcons = icons
      const detailView = h('div', { className: 'dspg-root' },
        h('div', { className: 'dspg-head' },
          h('button', { type: 'button', className: 'dspg-btn', 'data-kind': 'ghost', onClick: () => setView('list') }, copy.back),
          h('span', { className: 'dspg-count' }, library?.name ?? ''),
          h('span', { className: 'dspg-grow' }),
          h('button', {
            type: 'button', className: 'dspg-btn', disabled: Boolean(busy),
            onClick: () => { setExportOpen(true); setExportResult(null) },
          }, copy.exportFont),
          h('button', {
            type: 'button', className: 'dspg-btn', 'data-kind': 'primary',
            onClick: () => openWorkbench(active),
          }, copy.openWorkbench)),
        workspaceBar,
        viewTabs,
        noticeBar,
        h('div', { className: 'dspg-detailbar' },
          h('label', { className: 'dspg-checkall', title: copy.selectAllLabel },
            h('input', {
              type: 'checkbox',
              checked: detailIcons.length > 0 && selected.size === detailIcons.length,
              onChange: () => setSelected(selected.size === detailIcons.length
                ? new Set() : new Set(detailIcons.map((icon) => icon.id))),
              'aria-label': copy.selectAllLabel,
            }),
            copy.selectAll),
          h('button', {
            type: 'button', className: 'dspg-btn', disabled: selected.size === 0 || Boolean(busy),
            onClick: () => removeIcons([...selected]),
          }, copy.deleteSelected),
          h('span', { className: 'dspg-grow' }),
          styleRadio),
        h('div', { className: 'dspg-grid-wrap' },
          detailIcons.length === 0
            ? h('div', { className: 'dspg-empty' }, copy.empty)
            : h('div', { className: 'dspg-grid' },
              detailIcons.map((icon) => iconCard(icon, true)))))

      // ---- view 3: workbench (prompt, upload, AI draw, tokens, colours, grid) ----
      // Only the two colours the duotone (双色) style actually uses are exposed.
      // ink/paper/accent keep their library defaults for outline/filled styles.
      const colorKeys = [
        ['colorPrimary', 'primary'], ['colorSecondary', 'secondary'], ['baseFill', 'base'],
      ]
      const workbenchView = h('div', { className: 'dspg-root', 'data-scroll': 'true' },
        h('div', { className: 'dspg-head' },
          h('span', { className: 'dspg-title' }, copy.tabWorkbench),
          h('span', { className: 'dspg-count' }, `${library?.name ?? ''} · ${library?.count ?? 0}`),
          h('span', { className: 'dspg-grow' })),
        workspaceBar,
        viewTabs,
        noticeBar,

        // Style parameters and colour settings share one row (two columns).
        h('div', { className: 'dspg-rowcards' },
        h('div', { className: 'dspg-card' },
          h('div', { className: 'dspg-card-h' },
            h('span', { className: 'dspg-card-t' }, copy.sizeParams),
            h('span', { className: 'dspg-card-sub' }, copy.spec),
            h('span', { className: 'dspg-grow' }),
            h('button', {
              type: 'button', className: 'dspg-btn', 'data-kind': 'ghost',
              disabled: !tokens || Boolean(busy),
              onClick: () => {
                if (showTokens) { setEditingTokens(false); setDraftTokens(null); return }
                setDraftTokens({
                  iconSpec: tokens.iconSpec ?? 'antd', grid: tokens.grid,
                  strokeWidth: tokens.strokeWidth, radius: tokens.radius, padding: tokens.padding,
                  knockout: tokens.knockout !== false,
                })
                setEditingTokens(true)
              },
            }, showTokens ? copy.cancel : copy.adjust)),
          showTokens
            ? h('div', { className: 'dspg-form', style: { padding: '10px 12px 12px' } },
              h('div', { className: 'dspg-row' },
                h('label', { className: 'dspg-param-k', style: { width: 72 } }, copy.iconSpec),
                h('select', {
                  className: 'dspg-select', value: draftTokens.iconSpec ?? 'antd',
                  onChange: (event) => setDraftTokens({ ...draftTokens, iconSpec: event.target.value }),
                }, ...ICON_SPECS.map(([id, name]) => h('option', { key: id, value: id }, name)))),
              h('div', { className: 'dspg-row' },
                h('label', { className: 'dspg-param-k', style: { width: 72 } }, copy.gridPreset),
                h('select', {
                  className: 'dspg-select', value: GRID_PRESETS.includes(draftTokens.grid) ? draftTokens.grid : 24,
                  onChange: (event) => setDraftTokens({ ...draftTokens, grid: Number(event.target.value) }),
                }, ...GRID_PRESETS.map((g) => h('option', { key: g, value: g }, `${g} px`)))),
              ...[['strokeWidth', copy.stroke, 1, 4, 0.5],
                ['radius', copy.radius, 0, 4, 0.5],
                ['padding', copy.padding, 0, 3, 1]].map(([key, label, min, max, step]) =>
                h('div', { className: 'dspg-row', key },
                  h('label', { className: 'dspg-param-k', style: { width: 72 } }, label),
                  h('input', {
                    className: 'dspg-input', type: 'number', min, max, step,
                    value: draftTokens[key],
                    onChange: (event) => setDraftTokens({ ...draftTokens, [key]: Number(event.target.value) }),
                  }))),
              h('div', { className: 'dspg-row' },
                h('label', { className: 'dspg-param-k', style: { width: 72 } }, copy.knockout),
                h('button', {
                  type: 'button', role: 'switch', 'aria-checked': draftTokens.knockout !== false,
                  className: 'dspg-switch', 'data-on': draftTokens.knockout !== false ? 'true' : 'false',
                  title: copy.knockoutHint,
                  onClick: () => setDraftTokens({ ...draftTokens, knockout: draftTokens.knockout === false }),
                }, h('span', { className: 'dspg-switch-knob' })),
                h('span', { className: 'dspg-meta' }, copy.knockoutHint)),
              h('div', { className: 'dspg-row' },
                h('button', { type: 'button', className: 'dspg-btn', 'data-kind': 'primary', disabled: Boolean(busy), onClick: saveTokens },
                  busy === 'tokens' ? copy.working : copy.confirm),
                h('span', { className: 'dspg-meta' }, copy.savedNote)))
            : h('div', { className: 'dspg-params' },
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.iconSpec), h('span', { className: 'dspg-param-v' }, (ICON_SPECS.find(([id]) => id === (tokens?.iconSpec ?? 'antd')) ?? ['', 'Ant Design'])[1])),
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.grid), h('span', { className: 'dspg-param-v' }, `${tokens?.grid ?? 24} × ${tokens?.grid ?? 24}`)),
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.stroke), h('span', { className: 'dspg-param-v' }, `${tokens?.strokeWidth ?? 2} px`)),
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.radius), h('span', { className: 'dspg-param-v' }, `${tokens?.radius ?? 2} px`)),
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.padding), h('span', { className: 'dspg-param-v' }, `${tokens?.padding ?? 1} px`)),
              h('div', { className: 'dspg-param' }, h('span', { className: 'dspg-param-k' }, copy.knockout), h('span', { className: 'dspg-param-v' }, tokens?.knockout === false ? copy.off : copy.on)))),
        h('div', { className: 'dspg-card' },
          h('div', { className: 'dspg-card-h' },
            h('span', { className: 'dspg-card-t' }, copy.colors),
            h('span', { className: 'dspg-grow' }),
            h('button', {
              type: 'button', className: 'dspg-btn', 'data-kind': 'ghost', disabled: !tokens || Boolean(busy),
              onClick: () => {
                if (colorDraft) { setColorDraft(null); setActivePreset(null); return }
                setColorDraft({ ...tokens.palette })
              },
            }, colorDraft ? copy.cancel : copy.adjust)),
          // Colour settings are expanded by default; the draft is seeded from the
          // library palette on the first render so all five swatches are visible.
          (colorDraft ?? tokens?.palette)
            ? h('div', null,
              h('div', { className: 'dspg-presetrow' },
                h('select', {
                  className: 'dspg-select', value: activePreset ?? '',
                  onChange: (event) => {
                    const name = event.target.value
                    if (name) applyColorPreset(name)
                  },
                },
                h('option', { value: '' }, `${copy.colorPreset}…`),
                h('optgroup', { label: copy.builtinPreset },
                  ...Object.keys(COLOR_PRESETS).map((name) =>
                    h('option', { key: name, value: name }, name))),
                h('optgroup', { label: copy.customPresetGroup },
                  ...Object.keys(palettePresets).filter((name) => !COLOR_PRESETS[name]).map((name) =>
                    h('option', { key: name, value: name }, name)))),
                h('button', {
                  type: 'button', className: 'dspg-iconbtn',
                  title: copy.deletePreset, 'aria-label': copy.deletePreset,
                  disabled: !activePreset || Boolean(COLOR_PRESETS[activePreset]),
                  onClick: () => deleteColorPreset(activePreset),
                }, miniIcon('delete'))),
              h('div', { className: 'dspg-colors' },
                ...colorKeys.map(([label, key]) =>
                  h('div', { className: 'dspg-colorrow', key },
                    h('label', null, copy[label]),
                    h('input', {
                      type: 'color', value: (colorDraft ?? tokens.palette)[key] ?? '#000000',
                      onChange: (event) => {
                        setColorDraft({ ...(colorDraft ?? tokens.palette), [key]: event.target.value })
                        setActivePreset(null)
                      },
                    })))),
              h('div', { className: 'dspg-presetname' },
                h('input', {
                  className: 'dspg-input', placeholder: copy.presetName,
                  value: presetName, onChange: (event) => setPresetName(event.target.value),
                }),
                h('button', {
                  type: 'button', className: 'dspg-btn', disabled: !presetName.trim(),
                  onClick: saveColorPreset,
                }, copy.saveAsPreset)),
              h('div', { className: 'dspg-form', style: { padding: '8px 12px 10px' } },
                h('button', {
                  type: 'button', className: 'dspg-btn', 'data-kind': 'primary', disabled: Boolean(busy),
                  onClick: async () => {
                    const palette = colorDraft ?? tokens.palette
                    const done = await runAction('colors', () => post(ROUTE_TOKENS, { library: active, tokens: { palette } }, context))
                    if (done) {
                      setColorDraft(null)
                      setNotice({ kind: 'ok', text: done.stale?.length > 0 ? copy.savedNote : copy.saveColors })
                      if (done.stale?.length > 0) setPrompt(`按新配色重画：${done.stale.slice(0, 6).join('、')}`)
                    }
                  },
                }, copy.saveColors)))
            : null)),

        // Standalone preview block: one row, all three styles from the live palette.
        h('div', { className: 'dspg-samplecard' },
          h('div', { className: 'dspg-samplecard-h' }, copy.duotonePreview ?? '双色预览'),
          h('div', { className: 'dspg-samples' },
            ...['outline', 'filled', 'duotone'].map((style) =>
              h('div', { className: 'dspg-sample', key: style },
                playSample(colorDraft ?? tokens?.palette, style),
                h('span', null, STYLE_NAMES[style].zh))))),

        // Ant Design X Sender-style composer: one box with the textarea, an
        // attachment strip, and a bottom action bar (attach / draw / export).
        h('div', { className: 'dspg-compose', 'data-thinking': pending !== null ? 'true' : 'false' },
          h('span', { className: 'ag-halo', 'aria-hidden': 'true' }),
          h('span', { className: 'ag-beam', 'aria-hidden': 'true' }),
          h('textarea', {
            className: 'dspg-prompt', rows: 3, placeholder: copy.promptPlaceholder,
            value: prompt, onChange: (event) => setPrompt(event.target.value),
          }),
          h('div', { className: 'dspg-sender-att' },
            h('button', {
              type: 'button', className: 'dspg-drop',
              'data-has': reference ? 'true' : 'false', 'data-drag': dragging ? 'true' : 'false',
              onClick: () => {
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = 'image/svg+xml,image/png'
                input.onchange = () => { if (input.files?.[0]) uploadReference(input.files[0]) }
                input.click()
              },
              onDragOver: (event) => { event.preventDefault(); setDragging(true) },
              onDragLeave: () => setDragging(false),
              onDrop: (event) => {
                event.preventDefault()
                setDragging(false)
                const file = [...(event.dataTransfer?.files ?? [])].find((item) => item.type === 'image/svg+xml' || item.type === 'image/png')
                if (file) uploadReference(file)
              },
            },
            reference?.preview ? h('img', { src: reference.preview, alt: '' }) : null,
            h('span', { className: 'dspg-drop-name' }, reference ? `${copy.dropReady} · ${reference.name}` : copy.drop)),
          // The remove button is a SIBLING of .dspg-drop, never its child:
          // a nested <button> is invalid HTML and its click bubbles to the drop
          // zone, which would reopen the file picker right after removing.
          reference ? h('button', {
            type: 'button', className: 'dspg-att-remove',
            title: copy.removeRef, 'aria-label': copy.removeRef,
            onClick: (event) => { event.stopPropagation(); removeReference() },
          }, '×') : null),
          h('div', { className: 'dspg-sender-bar' },
            h('button', {
              type: 'button', className: 'dspg-iconbtn', title: copy.attachRef, 'aria-label': copy.attachRef,
              onClick: () => {
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = 'image/svg+xml,image/png'
                input.onchange = () => { if (input.files?.[0]) uploadReference(input.files[0]) }
                input.click()
              },
            }, miniIcon('attach')),
            h('span', { className: 'dspg-grow' }),
            h('button', {
              type: 'button', className: 'dspg-btn dspg-ag-act', 'data-kind': 'primary',
              'aria-label': pending !== null ? copy.drawingNow : copy.draw,
              'data-thinking': pending !== null ? 'true' : 'false',
              disabled: !prompt.trim() || !active || Boolean(busy) || pending !== null,
              onClick: requestDraw,
            },
              h('svg', { className: 'ag-up', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
                h('path', { d: 'M12 19V5M6.5 10.5 12 5l5.5 5.5' })),
              h('span', { className: 'ag-stop', 'aria-hidden': 'true' }),
              h('span', { className: 'dspg-ag-label' }, pending !== null ? copy.drawingNow : copy.draw)))),

        pending !== null
          ? h('div', { className: 'dspg-think', role: 'status', 'aria-live': 'polite' },
            h('span', { className: 'dspg-spark', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
            h('span', { className: 'dspg-think-text' },
              h('b', null, running ? copy.drawingNow : copy.thinking),
              h('span', { className: 'dspg-think-sub' }, copy.thinkingHint)))
          : null,

        exported
          ? h('div', { className: 'dspg-export' },
            h('div', { className: 'dspg-export-h' },
              h('span', null, copy.exported),
              h('span', { className: 'ok' }, `· ${exported.glyphs} ${copy.glyphs}`)),
            h('div', { className: 'dspg-files' },
              exported.files.map((file) => h('div', { className: 'dspg-file', key: file.path },
                h('b', null, String(file.path).split('/').pop()),
                h('a', { href: file.download, download: '' }, copy.download)))))
          : null,

        // Pending icons: staged by commit, awaiting the user's decision.
        pendingIcons.length > 0
          ? h('div', { className: 'dspg-pending' },
            h('div', { className: 'dspg-pending-h' },
              copy.pendingTitle,
              h('span', { className: 'dspg-pending-hint' }, copy.pendingHint)),
            h('div', { className: 'dspg-pending-list' },
              ...pendingIcons.map((item) => h('div', { className: 'dspg-pending-item', key: item.id },
                h('div', { className: 'dspg-pending-previews' },
                  ...['outline', 'filled', 'duotone'].filter((s) => item.files?.[s]).map((s) =>
                    h('button', {
                      key: s, type: 'button', className: 'dspg-pending-thumb', title: copy.zoomIcon,
                      'aria-label': `${item.id} ${s}`,
                      onClick: () => { setZoomIcon(item); setZoomStyle(s); setZoomGrid(library?.tokens?.grid ?? 24) },
                    }, h('img', { src: srcFor(item.files[s]), alt: `${item.id} ${s}` })))),
                h('span', { className: 'dspg-pending-name' }, item.id),
                h('div', { className: 'dspg-pending-acts' },
                  h('button', {
                    type: 'button', className: 'dspg-btn',
                    disabled: Boolean(busy), onClick: redrawPending,
                  }, copy.redrawPending),
                  h('button', {
                    type: 'button', className: 'dspg-btn', 'data-kind': 'primary',
                    disabled: Boolean(busy), onClick: () => decidePending(item.id, true),
                  }, copy.addIcon),
                  h('button', {
                    type: 'button', className: 'dspg-btn',
                    disabled: Boolean(busy), onClick: () => decidePending(item.id, false),
                  }, copy.discardIcon))))))
          : null,

        // Style filter sits directly above the icon list it controls.
        h('div', { className: 'dspg-detailbar' },
          h('span', { className: 'dspg-param-k' }, copy.styleLabel),
          styleRadio),
        h('div', { className: 'dspg-grid-wrap' },
          !library || (icons.length === 0 && pending === null)
            ? h('div', { className: 'dspg-empty' }, copy.empty)
            : h('div', { className: 'dspg-grid' },
              pending !== null
                ? h('span', { className: 'dspg-cell', 'data-pending': 'true', 'aria-hidden': 'true' },
                  h('span', { className: 'dspg-thumb' }, h('span', { className: 'dspg-spark' }, h('i', null), h('i', null), h('i', null))),
                  h('span', { className: 'dspg-name' }, copy.drawingNow))
                : null,
              icons.map((icon) => iconCard(icon, false)))))

      // Zoom modal: enlarged icon over a grid whose cell size can be adjusted
      // live, so the user can compare proportions against the drawing grid.
      const zoomModal = zoomIcon
        ? h('div', {
          className: 'dspg-modal', role: 'dialog', 'aria-modal': 'true',
          onClick: () => setZoomIcon(null),
        },
        h('div', { className: 'dspg-modal-card', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'dspg-modal-h' },
            h('b', null, zoomIcon.id),
            h('span', { className: 'dspg-grow' }),
            h('button', { type: 'button', className: 'dspg-iconbtn', title: copy.cancel, 'aria-label': copy.cancel, onClick: () => setZoomIcon(null) }, miniIcon('close'))),
          h('div', { className: 'dspg-viewer', style: { '--dspg-grid': String(zoomGrid) } },
            h('img', { src: srcFor(zoomIcon.files[zoomStyle] ?? zoomIcon.files.outline), alt: zoomIcon.id }),
            h('div', { className: 'dspg-gridlines' })),
          h('div', { className: 'dspg-modal-slider' },
            h('label', null, `${copy.grid}: ${zoomGrid} × ${zoomGrid}`),
            h('select', {
              className: 'dspg-select', value: zoomGrid,
              'aria-label': copy.grid,
              onChange: (event) => setZoomGrid(Number(event.target.value)),
            }, ...GRID_PRESETS.map((g) => h('option', { key: g, value: g }, `${g} × ${g}`)))),
          h('div', { className: 'dspg-modal-actions' },
            h('button', { type: 'button', className: 'dspg-btn', onClick: () => copySvg(zoomIcon) }, copy.copySvg),
            h('button', { type: 'button', className: 'dspg-btn', 'data-kind': 'primary', onClick: () => setZoomIcon(null) }, copy.confirm))))
        : null

      // Iconfont export dialog: pick size and colour, then build a timestamped
      // .zip. The result offers a download link; the library itself is unchanged.
      const exportModal = exportOpen
        ? h('div', {
          className: 'dspg-modal', role: 'dialog', 'aria-modal': 'true',
          onClick: () => setExportOpen(false),
        },
        h('div', { className: 'dspg-modal-card', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'dspg-modal-h' },
            h('b', null, copy.exportSettings),
            h('span', { className: 'dspg-grow' }),
            h('button', { type: 'button', className: 'dspg-iconbtn', title: copy.cancel, 'aria-label': copy.cancel, onClick: () => setExportOpen(false) }, miniIcon('close'))),
          h('div', { className: 'dspg-export-form' },
            h('label', { className: 'dspg-export-row' },
              h('span', null, copy.exportSize),
              h('input', {
                className: 'dspg-input', type: 'number', min: 16, max: 512, step: 8,
                value: exportSize, onChange: (event) => setExportSize(Number(event.target.value)),
              })),
            h('label', { className: 'dspg-export-row' },
              h('span', null, copy.exportColor),
              h('input', {
                className: 'dspg-color-input', type: 'color', value: exportColor,
                onChange: (event) => setExportColor(event.target.value),
              })),
            h('div', { className: 'dspg-export-row' },
              h('span', null, copy.exportStyles),
              h('div', { className: 'dspg-export-styles' },
                ...STYLE_IDS.filter((id) => id !== 'solid').map((id) => h('label', {
                  key: id, className: 'dspg-export-style',
                },
                h('input', {
                  type: 'checkbox', checked: exportStyles.includes(id),
                  onChange: () => setExportStyles((current) => current.includes(id)
                    ? current.filter((item) => item !== id)
                    : STYLE_IDS.filter((s) => s !== 'solid' && (current.includes(s) || s === id))),
                }),
                STYLE_NAMES[id].zh)))),
          h('p', { className: 'dspg-export-note' }, copy.exportNote),
          exportResult
            ? h('div', { className: 'dspg-export-result' },
              h('div', null, `${copy.exportReady} · ${exportResult.name}`),
              h('div', { className: 'dspg-export-sub' }, `${exportResult.glyphs} ${copy.glyphs} · ${exportResult.files} ${copy.exportFiles} · ${exportResult.size}px · ${(exportResult.styles ?? []).map((s) => STYLE_NAMES[s]?.zh ?? s).join('/')} · ${exportResult.color}`),
              h('a', {
                className: 'dspg-btn', 'data-kind': 'primary',
                href: exportResult.download, download: exportResult.name,
              }, copy.download))
            : null,
          h('div', { className: 'dspg-modal-actions' },
            h('button', {
              type: 'button', className: 'dspg-btn', 'data-kind': 'primary',
              disabled: Boolean(busy) || !active, onClick: exportPack,
            }, busy === 'export-pack' ? copy.exporting : copy.exportStart)))))
        : null

      const currentView = view === 'list' ? listView : view === 'detail' ? detailView : workbenchView
      return h('div', { className: 'dspg-rootwrap' }, currentView, zoomModal, exportModal)

    }

    return {
      name: 'dsh-svg-gen',
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get?.('locale')
        const uiWorkspace = ctx.get?.('uiWorkspace')
        ctx.effect(() => {
          const styleElement = document.createElement('style')
          styleElement.dataset.plugin = 'dsh-svg-gen'
          styleElement.textContent = STYLE_CSS
          document.head.appendChild(styleElement)
          return () => styleElement.remove()
        }, 'dsh-svg-gen: gallery styles')

        ctx.inject(['sidebarRightTabs'], (owner) => {
          const registry = owner.get('sidebarRightTabs')
          if (!registry || typeof registry.register !== 'function') return
          owner.effect(() => registry.register({
            id: TAB_ID,
            kind: TAB_KIND,
            priority: 'extension',
            title: () => (activeLanguage(locale) === 'en' ? 'Icon library' : '图标库'),
            guide: [{
              order: 60,
              title: () => (activeLanguage(locale) === 'en' ? 'Icon library' : '图标库'),
            }],
          }), 'dsh-svg-gen: sidebar tab type')
          owner.slots.inject('sidebar.right.pane.tab', () => owner.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
            inject: () => ({ locale, uiWorkspace }),
          }, Gallery))
        })

        ctx.inject(['sidebarRight'], (owner) => {
          const sidebarRight = owner.get('sidebarRight')
          if (!sidebarRight) return
          owner.slots.inject('conversation.input.right', () => owner.slots.register({
            name: 'conversation.input.right',
            id: 'dsh-svg-gen-gallery',
            order: 15,
            inject: () => ({ locale }),
          }, function GalleryShortcut(shortcutProps) {
            const lang = activeLanguage(shortcutProps.locale)
            return h('button', {
              type: 'button',
              className: 'dspg-btn',
              title: lang === 'en' ? 'Icon library' : '图标库',
              'aria-label': lang === 'en' ? 'Icon library' : '图标库',
              onClick: () => sidebarRight.openTab(TAB_KIND, { revealIfOpened: true }),
            }, lang === 'en' ? 'Icons' : '图标库')
          }))
        })
      },
    }
  },
})
