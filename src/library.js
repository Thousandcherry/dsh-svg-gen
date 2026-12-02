import { normalizeTokens, DEFAULT_TOKENS, STYLE_NAMES, STYLE_LABELS } from './tokens.js'

/**
 * Library-level state for one icon set.
 *
 * The token record is authoritative. `icons[]` is an index kept for the gallery
 * and the audit; it is rewritten from the same token values every time an icon
 * is added, which is how "later additions stay consistent" is enforced rather
 * than merely encouraged.
 */

export const LIBRARY_SCHEMA = 1

/**
 * Optional per-icon path data.
 *
 * Icons generated from a reference image or a wordmark have no symbol id that
 * can be re-resolved later, so their geometry is stored here. A wordmark also
 * keeps its placed `glyphs` (each with its own transform) because flattening
 * them into `parts` would stack every letter at the origin.
 */
function readGeometry(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const parts = Array.isArray(raw.parts) ? raw.parts.filter((d) => typeof d === 'string' && d.length > 0) : []
  const holes = Array.isArray(raw.holes) ? raw.holes.filter((d) => typeof d === 'string' && d.length > 0) : []
  const glyphs = Array.isArray(raw.glyphs)
    ? raw.glyphs
      .filter((glyph) => glyph && Array.isArray(glyph.parts) && typeof glyph.transform === 'string')
      .map((glyph) => ({ parts: glyph.parts.filter((d) => typeof d === 'string' && d.length > 0), transform: glyph.transform }))
      .filter((glyph) => glyph.parts.length > 0)
    : []
  if (parts.length === 0 && holes.length === 0 && glyphs.length === 0) return undefined
  const geometry = {}
  if (parts.length > 0) geometry.parts = parts
  if (holes.length > 0) geometry.holes = holes
  if (glyphs.length > 0) geometry.glyphs = glyphs
  return geometry
}

export function emptyLibrary(name, tokens = DEFAULT_TOKENS, now = new Date()) {
  return {
    schema: LIBRARY_SCHEMA,
    name,
    createdAt: now.toISOString(),
    tokens: normalizeTokens(tokens),
    // Distinct looks captured as `variant` are part of the library identity.
    variants: [],
    icons: [],
  }
}

/**
 * Validate and normalize a library read from disk.
 *
 * A legacy or hand-edited record without tokens is upgraded with the defaults
 * so an older folder keeps working; a record naming an unknown style is
 * rejected instead of silently rendering something else.
 */
export function readLibrary(raw, name) {
  if (!raw || typeof raw !== 'object') throw new Error(`Library "${name}" has an unreadable icon-library.json.`)
  const tokens = normalizeTokens(raw.tokens ?? {})
  // A library written before the iconfont-spec parameters has a percentage
  // radius (18 meant 18% of the tile) and a wider safe border. Both are clamped
  // above, which would silently change the look, so record the migration so the
  // panel can say the library needs a redraw instead of pretending nothing moved.
  const legacy = raw.tokens && typeof raw.tokens === 'object'
    && (Number(raw.tokens.radius) > 4 || Number(raw.tokens.padding) > 3)
  const icons = Array.isArray(raw.icons) ? raw.icons.map((icon) => ({
    id: String(icon?.id ?? ''),
    symbol: String(icon?.symbol ?? ''),
    variant: icon?.variant ? String(icon.variant) : undefined,
    styles: Array.isArray(icon.styles) ? icon.styles.filter((style) => STYLE_NAMES.includes(style)) : [...STYLE_NAMES],
    files: icon?.files && typeof icon.files === 'object' ? icon.files : {},
    geometry: readGeometry(icon?.geometry),
    // How the icon came to exist: a model drawn it, a reference was traced, or
    // an id from the built-in catalog was rendered.
    source: ['ai', 'reference', 'symbol', 'derived'].includes(icon?.source) ? icon.source : undefined,
    prompt: typeof icon?.prompt === 'string' ? icon.prompt : undefined,
    // A token change after a model-drawn icon was stored leaves it stale.
    stale: icon?.stale === true ? true : undefined,
    palette: icon?.palette && typeof icon.palette === 'object' ? icon.palette : undefined,
    addedAt: icon?.addedAt ? String(icon.addedAt) : undefined,
  })).filter((icon) => icon.id.length > 0) : []
  return {
    schema: LIBRARY_SCHEMA,
    name: String(raw.name ?? name),
    createdAt: String(raw.createdAt ?? new Date(0).toISOString()),
    tokens,
    variants: Array.isArray(raw.variants) ? raw.variants.map(String) : [],
    icons,
    // Written before the spec parameters; the panel offers to normalise it.
    legacyTokens: legacy ? true : undefined,
    // Font code points survive re-exports; a hand-edited value is discarded.
    font: raw.font && typeof raw.font === 'object' && raw.font.unicode && typeof raw.font.unicode === 'object'
      ? { family: String(raw.font.family ?? ''), unicode: raw.font.unicode, updatedAt: raw.font.updatedAt ? String(raw.font.updatedAt) : undefined }
      : undefined,
  }
}

/** Add or replace one icon entry, keeping the list ordered by id. */
export function upsertIcon(library, entry) {
  const icons = library.icons.filter((icon) => icon.id !== entry.id)
  icons.push(entry)
  icons.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { ...library, icons }
}

const fmt = (value) => Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10)

/**
 * Compare one library against a candidate token set.
 *
 * Returns the differences a caller would see in the rendered files, phrased so
 * the model can act on them, and never lists differences that do not change
 * output (for example the tile shape in the outline style, which paints none).
 */
export function diffTokens(expected, candidate, styles) {
  const differences = []
  const e = normalizeTokens(expected)
  const c = normalizeTokens(candidate)
  const check = (field, label) => {
    if (e[field] !== c[field]) differences.push(`${label}: library ${fmt(e[field])} / requested ${fmt(c[field])}`)
  }
  check('grid', 'grid')
  check('strokeWidth', 'strokeWidth')
  check('linecap', 'linecap')
  check('linejoin', 'linejoin')
  if (styles.some((style) => style === 'filled' || style === 'solid')) {
    check('radius', 'radius')
    check('tile', 'tile')
  }
  for (const key of Object.keys(DEFAULT_TOKENS.palette)) {
    if (e.palette[key] !== c.palette[key]) differences.push(`palette.${key}: library ${e.palette[key]} / requested ${c.palette[key]}`)
  }
  for (const key of ['body', 'accent']) {
    if (styles.includes('duotone') && e.duotone[key] !== c.duotone[key]) {
      differences.push(`duotone.${key}: library ${e.duotone[key]} / requested ${c.duotone[key]}`)
    }
  }
  for (const key of ['body', 'hole']) {
    if (styles.includes('filled') && e.filled[key] !== c.filled[key]) {
      differences.push(`filled.${key}: library ${e.filled[key]} / requested ${c.filled[key]}`)
    }
  }
  if (styles.includes('outline') && e.outline.color !== c.outline.color) {
    differences.push(`outline.color: library ${e.outline.color} / requested ${c.outline.color}`)
  }
  return differences
}

/** Human summary of one icon's styles, used by the tool text and the gallery. */
export function describeIcon(icon) {
  const styles = icon.styles.map((style) => STYLE_LABELS[style] ?? style).join('/')
  return `${icon.id} (${icon.symbol}${icon.variant ? `:${icon.variant}` : ''}, ${styles})`
}
