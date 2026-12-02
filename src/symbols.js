/**
 * Built-in symbol library for `svg_gen`.
 *
 * Every symbol draws on a 24×24 grid so all three icon styles (outline,
 * filled, duotone) can share the same geometry: the renderers only change how a
 * path is painted, never where it sits. Coordinates follow the Feather/Lucide
 * convention (stroke width 2, round caps and joins) which is what our default
 * library tokens reproduce.
 *
 * A symbol may declare:
 *   - `parts`: every path painted with the style's foreground (and background
 *     in the duotone style).
 *   - `holes`: paths subtracted from the filled style so the shape keeps its
 *     negative space instead of turning into a solid blob.
 *   - `dot`: a small filled circle (grid units) that stays filled in every
 *     style; useful for terminal dots and notification badges.
 *   - `variants`: alternative geometries selected by `variant` (they inherit
 *     everything not declared).
 *   - `w|<n>`: an optional weight tuning per style (`thin` / `thick`).
 */

const S = (id, label, parts, extra = {}) => ({ id, label, parts, ...extra })

export const SYMBOLS = [
  S('code', '代码', ['M9 8l-4 4 4 4', 'M15 8l4 4-4 4'], { holes: ['M10.5 6.5l3 11'] }),
  S('terminal', '终端', ['M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'M8 10l2 2-2 2', 'M12.5 14h3.5'], {
    holes: ['M4 9h16'],
  }),
  S('database', '数据库', [
    'M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z',
    'M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7',
    'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  ]),
  S('cloud', '云', ['M7 19a5 5 0 0 1 0-10 6 6 0 0 1 11.5 1.6A4.2 4.2 0 0 1 17.5 19H7z']),
  S('server', '服务器', ['M6 4h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M6 12h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z', 'M8 8h.01', 'M8 16h.01']),
  S('api', '接口', ['M8.5 7a5 5 0 1 0 0 10', 'M15.5 7a5 5 0 1 1 0 10', 'M9 12h6']),
  S('branch', '分支', ['M6 4v10a4 4 0 0 0 4 4h8', 'M6 20v.01', 'M18 4v4', 'M18 14v6'], {
    // Git branch: three nodes and two connectors.
    variants: {},
    dot: [[6, 4, 2.4], [18, 4, 2.4], [18, 20, 2.4], [6, 20, 2.4]],
  }),
  S('rocket', '火箭', ['M12 3c3.2 2.4 5 6.1 5 10l-2.6 3.2H9.6L7 13c0-3.9 1.8-7.6 5-10z', 'M9.6 16.2c-1.6 1.6-1.9 4.2-1.9 4.2s2.6-.3 4.2-1.9', 'M14.4 16.2c1.6 1.6 1.9 4.2 1.9 4.2s-2.6-.3-4.2-1.9'], {
    holes: ['M12 8.6a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8z'],
  }),
  S('deploy', '部署', ['M12 3.2l8 4.3-8 4.3-8-4.3 8-4.3z', 'M4 7.5v8.8l8 4.3v-8.8L4 7.5z', 'M20 7.5v8.8l-8 4.3v-8.8L20 7.5z']),
  S('package', '依赖包', ['M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9']),
  S('container', '容器', ['M3 8h18v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z', 'M3 8l2-4h14l2 4', 'M9 12h6']),
  S('bug', '缺陷', ['M8 9h8v5a4 4 0 0 1-8 0V9z', 'M8 9a4 4 0 0 1 8 0', 'M4 10h3', 'M17 10h3', 'M4 15h3', 'M17 15h3', 'M6 5l2 2', 'M18 5l-2 2']),
  S('shield', '安全', ['M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9.5-4.1-1.9-7-5.2-7-9.5V6l7-3z'], { holes: ['M9 12l2.2 2.2L15.5 10'] }),
  S('key', '密钥', ['M14.5 4a5.5 5.5 0 1 0 2.8 10.2L21 18v2h-2l-1-1h-2v-2l-2.2-2.2A5.5 5.5 0 0 0 14.5 4z'], {
    holes: ['M15.4 7.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z'],
  }),
  S('lock', '锁', ['M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M8 11V8a4 4 0 0 1 8 0v3']),
  S('user', '用户', ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M4 21c0-4 3.6-6 8-6s8 2 8 6']),
  S('team', '团队', ['M9 4a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 9 4z', 'M2.5 20c0-3.4 2.9-5.2 6.5-5.2s6.5 1.8 6.5 5.2', 'M16 4.5a3 3 0 0 1 0 5.6', 'M17.5 14.6c2.4.6 4 2.2 4 5.4']),
  S('settings', '设置', [
    // 8-tooth gear: trapezoid teeth over arc valleys, plus the hub.
    'M10.93 5.79L10.53 3.43L13.47 3.43L13.07 5.79A6.3 6.3 0 0 1 15.64 6.86L17.02 4.9L19.1 6.98L17.14 8.36A6.3 6.3 0 0 1 18.21 10.93L20.57 10.53L20.57 13.47L18.21 13.07A6.3 6.3 0 0 1 17.14 15.64L19.1 17.02L17.02 19.1L15.64 17.14A6.3 6.3 0 0 1 13.07 18.21L13.47 20.57L10.53 20.57L10.93 18.21A6.3 6.3 0 0 1 8.36 17.14L6.98 19.1L4.9 17.02L6.86 15.64A6.3 6.3 0 0 1 5.79 13.07L3.43 13.47L3.43 10.53L5.79 10.93A6.3 6.3 0 0 1 6.86 8.36L4.9 6.98L6.98 4.9L8.36 6.86A6.3 6.3 0 0 1 10.93 5.79Z',
    'M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z',
  ]),
  S('search', '搜索', ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M16 16l4 4']),
  S('chart', '图表', ['M4 4v16h16', 'M8 16v-4', 'M12 16V9', 'M16 16v-6']),
  S('spark', '智能', ['M12 3l1.8 4.9L18.7 9.7l-4.9 1.8L12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8L12 3z', 'M18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z']),
  S('bolt', '性能', ['M13 3L5 14h6l-1 7 8-11h-6l1-7z']),
  S('globe', '全球', ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.6 2.4 4 5.6 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.6-4-9s1.4-6.6 4-9z']),
  S('link', '链接', ['M10 13a4.5 4.5 0 0 0 6.4 0l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4L11.4 5', 'M14 11a4.5 4.5 0 0 0-6.4 0L5 13.6a4.5 4.5 0 0 0 6.4 6.4L12.6 19']),
  S('mail', '邮件', ['M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z', 'M3.4 6.8l8.6 6 8.6-6']),
  S('clock', '时间', ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4.2l2.8 1.8']),
  S('file', '文件', ['M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M14 3v5h5']),
  S('folder', '目录', ['M4 6h6l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z']),
  S('download', '下载', ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5 19h14']),
  S('upload', '上传', ['M12 15V4', 'M7.5 8.5L12 4l4.5 4.5', 'M5 19h14']),
  S('refresh', '刷新', ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4v4.5h-4.5']),
  S('plus', '新增', ['M12 5v14', 'M5 12h14']),
  S('check', '完成', ['M5 12.5l4.5 4.5L19 7']),
  S('close', '关闭', ['M6 6l12 12', 'M18 6L6 18']),
  S('menu', '菜单', ['M4 7h16', 'M4 12h16', 'M4 17h16']),
  S('home', '首页', ['M4 11l8-7 8 7', 'M7 10v10h10V10', 'M10.5 20v-5h3v5']),
  S('layers', '图层', ['M12 3l9 5-9 5-9-5 9-5z', 'M3.5 12.5L12 17l8.5-4.5', 'M3.5 16.5L12 21l8.5-4.5']),
  S('flow', '流程', ['M5 4h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M14 14h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z', 'M8.5 10v4.5a2 2 0 0 0 2 2H13']),
  S('fire', '热点', ['M12 3c.6 3 2.4 4 4 6a5.5 5.5 0 0 1-9.6 3.6C5 11 5.4 9.4 6.4 8c.2 1.4 1 2.4 2 2.6C8.6 8.6 10.4 6.6 12 3z'], {
    holes: ['M12 12.6c1.1 1 1.7 1.9 1.7 2.9a1.9 1.9 0 0 1-3.8 0c0-1 .8-1.9 2.1-2.9z'],
  }),
  S('play', '启动', ['M8 5.5v13l10.5-6.5L8 5.5z']),
]

const BY_ID = new Map(SYMBOLS.map((symbol) => [symbol.id, symbol]))

/** Resolve one symbol (and its variant) or throw a model-facing error. */
export function resolveSymbol(id, variant) {
  const base = BY_ID.get(id)
  if (!base) {
    throw new Error(`Unknown symbol "${id}". Call svg_gen with action=library to list available symbols.`)
  }
  if (variant === undefined || variant.length === 0) return base
  const chosen = base.variants?.[variant]
  if (!chosen) {
    const names = Object.keys(base.variants ?? {})
    throw new Error(names.length === 0
      ? `Symbol "${id}" has no variants.`
      : `Symbol "${id}" variants: ${names.join(', ')}.`)
  }
  return { ...base, ...chosen }
}

/** Ids and labels only, for bounded model output. */
export function symbolCatalog() {
  return SYMBOLS.map(({ id, label }) => ({ id, label }))
}
