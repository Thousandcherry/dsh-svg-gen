/**
 * Style tokens: the single source of truth for how one icon library looks.
 *
 * The whole point of this plugin is that an icon set stays visually uniform,
 * including icons added much later. Nothing about an icon is hand-tuned at
 * generation time: geometry is drawn on a fixed grid and rendered from these
 * tokens. Adding an icon to an existing library reuses the stored tokens, so the
 * new file cannot drift.
 *
 * The parameter names and their defaults follow the iconfont drawing
 * specification, so a library exported as an icon font behaves like a native
 * iconfont set:
 *   - 24×24 grid, 22×22 active area, 1 gap on every side;
 *   - 2 stroke width (1.5 for dense shapes, 4 for a filled counterpart);
 *   - outer corner radius 2 / 1 / 0.5, inner corners square;
 *   - round caps and round joins.
 *
 * Lengths are in grid units (not pixels, not percentages), so an icon exported
 * at 16px or 512px keeps identical proportions.
 */

import { DEFAULT_ICON_SPEC, normalizeIconSpec } from './icon-specs.js'

export const STYLE_NAMES = ['outline', 'filled', 'duotone', 'solid']

export const STYLE_LABELS = {
  outline: '线性',
  filled: '面性',
  duotone: '多色',
  solid: '单色',
}

export const STYLE_HINTS = {
  outline: '单色描边，空心图形，适合导航与工具栏。',
  filled: '实心填充并挖出负空间，视觉更重，适合强调项。',
  duotone: '主色 + 辅色双色，适合产品区与功能入口。',
  solid: '纯色实心方块图标，适合应用角标与小尺寸。',
}

/** Common output sizes an icon library should render cleanly at. */
export const SIZE_PRESETS = [16, 20, 24, 32, 48, 64]

/** Outer corner radius steps the specification allows, in grid units. */
export const RADIUS_STEPS = [0, 0.5, 1, 2]

/** Defaults shared by every library. Overridable through the tool's `tokens` argument. */
export const DEFAULT_TOKENS = {
  // Which mainstream icon spec the library follows (prompt preset only).
  iconSpec: DEFAULT_ICON_SPEC,
  grid: 24,
  // Safe border on every side: the active drawing area is grid - 2 * padding.
  padding: 1,
  strokeWidth: 2,
  linecap: 'round',
  linejoin: 'round',
  // Outer corner radius in grid units. Inner corners stay square (0).
  radius: 2,
  // Icon tile background shape for the solid style and the gallery.
  tile: 'squircle',
  // When true (default), filled inner details are knocked out as negative
  // space. When false, they are painted with palette.base instead (no cutout).
  knockout: true,
  palette: {
    primary: '#2563EB',
    secondary: '#BFDBFE',
    accent: '#F59E0B',
    ink: '#0F172A',
    paper: '#FFFFFF',
    // Base colour used only when knockout is off, for filled detail overlay.
    base: '#FFFFFF',
  },
  duotone: {
    body: 'secondary',
    accent: 'primary',
  },
  filled: {
    body: 'primary',
    hole: 'paper',
  },
  outline: {
    // Outline icons use the library's primary colour so all three styles read
    // as one set; the older 'ink' default made previews look black-and-white.
    color: 'primary',
  },
}

/** Acceptable ranges, shared by the validator and the panel's controls. */
export const TOKEN_RANGES = {
  grid: { min: 16, max: 64, step: 8 },
  padding: { min: 0, max: 3 },
  strokeWidth: { min: 1, max: 4 },
  radius: { min: 0, max: 4 },
}

const clamp = (value, min, max, fallback) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(max, Math.max(min, n))
}

const COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

function normalizePalette(palette) {
  const out = { ...DEFAULT_TOKENS.palette }
  if (!palette || typeof palette !== 'object') return out
  for (const [key, value] of Object.entries(palette)) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (COLOR_RE.test(trimmed)) out[key] = trimmed
  }
  return out
}

/** Build complete tokens from partial input, validating each field. */
export function normalizeTokens(input = {}) {
  const source = typeof input === 'object' && input !== null ? input : {}
  const tokens = {
    iconSpec: normalizeIconSpec(source.iconSpec),
    grid: clamp(source.grid, TOKEN_RANGES.grid.min, TOKEN_RANGES.grid.max, DEFAULT_TOKENS.grid),
    padding: clamp(source.padding, TOKEN_RANGES.padding.min, TOKEN_RANGES.padding.max, DEFAULT_TOKENS.padding),
    strokeWidth: clamp(source.strokeWidth, TOKEN_RANGES.strokeWidth.min, TOKEN_RANGES.strokeWidth.max, DEFAULT_TOKENS.strokeWidth),
    linecap: ['round', 'butt', 'square'].includes(source.linecap) ? source.linecap : DEFAULT_TOKENS.linecap,
    linejoin: ['round', 'miter', 'bevel'].includes(source.linejoin) ? source.linejoin : DEFAULT_TOKENS.linejoin,
    radius: clamp(source.radius, TOKEN_RANGES.radius.min, TOKEN_RANGES.radius.max, DEFAULT_TOKENS.radius),
    tile: ['squircle', 'square', 'circle', 'none'].includes(source.tile) ? source.tile : DEFAULT_TOKENS.tile,
    knockout: typeof source.knockout === 'boolean' ? source.knockout : DEFAULT_TOKENS.knockout,
    palette: normalizePalette(source.palette),
    duotone: {
      body: ['primary', 'secondary', 'accent', 'ink'].includes(source.duotone?.body) ? source.duotone.body : DEFAULT_TOKENS.duotone.body,
      accent: ['primary', 'secondary', 'accent', 'ink'].includes(source.duotone?.accent) ? source.duotone.accent : DEFAULT_TOKENS.duotone.accent,
    },
    filled: {
      body: ['primary', 'secondary', 'accent', 'ink'].includes(source.filled?.body) ? source.filled.body : DEFAULT_TOKENS.filled.body,
      hole: ['primary', 'secondary', 'accent', 'ink', 'paper'].includes(source.filled?.hole) ? source.filled.hole : DEFAULT_TOKENS.filled.hole,
    },
    outline: {
      color: ['primary', 'secondary', 'accent', 'ink'].includes(source.outline?.color) ? source.outline.color : DEFAULT_TOKENS.outline.color,
    },
  }
  // Stroke width and radius are already grid-relative, so no rescaling happens
  // here: a 32-grid library declares a 2-unit stroke just like a 24-grid one.
  return tokens
}

/** Inner drawing area, excluding the safe border on both sides. */
export function activeArea(tokens) {
  const size = tokens.grid - tokens.padding * 2
  return { min: tokens.padding, max: tokens.grid - tokens.padding, size }
}

/** Tokens with a palette override, keeping everything else identical. */
export function withPalette(tokens, palette) {
  if (!palette || Object.keys(palette).length === 0) return tokens
  return { ...tokens, palette: normalizePalette({ ...tokens.palette, ...palette }) }
}

/** Short human-readable fingerprint used in generated file headers and the audit report. */
export function fingerprint(tokens) {
  const p = tokens.palette
  return `${tokens.grid}px/${tokens.strokeWidth}/r${tokens.radius} ${p.primary} ${p.secondary}`
}
