import { DEFAULT_TOKENS, STYLE_LABELS, STYLE_NAMES } from './tokens.js'
import { extractCoordinates } from './ai-draw.js'
import { esc, gridTransform, headerComment, num, svgDocument } from './svg.js'

const BOX = 48
const TILE = 44
const INSET = (BOX - TILE) / 2
/** Grid units are converted to this 48-box, so a 2-unit radius is 2 × this. */
const UNIT = TILE / 24

const col = (tokens, role) => tokens.palette[role] ?? DEFAULT_TOKENS.palette.ink
const fill = (color) => `fill="${esc(color)}"`

/**
 * Rounded tile for the 48-box. `tile` mirrors the library's declared shape so
 * filled and solid styles share one silhouette with the gallery preview.
 *
 * `radius` is declared in grid units (per the iconfont spec), so it is scaled
 * into the 48-box here rather than stored pre-scaled.
 */
function tileD(tokens) {
  const shape = tokens.tile === 'none' ? 'squircle' : tokens.tile
  const size = TILE
  const r = Math.min((tokens.radius * UNIT * size) / 24, size / 2)
  if (shape === 'circle') {
    const c = INSET + size / 2
    const rr = size / 2
    return `M${num(c)} ${num(INSET)}a${num(rr)} ${num(rr)} 0 1 0 0 ${num(size)}a${num(rr)} ${num(rr)} 0 1 0 0 ${num(-size)}z`
  }
  if (shape === 'square' || r === 0) return `M${num(INSET)} ${num(INSET)}h${num(size)}v${num(size)}h${num(-size)}z`
  const x = INSET
  const y = INSET
  const right = x + size - r
  const bottom = y + size - r
  return [
    `M${num(x + r)} ${num(y)}h${num(right - x - r)}`,
    `a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(r)}`,
    `v${num(bottom - y - r)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(r)}`,
    `h${num(x + r - right)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(-r)}`,
    `v${num(y + r - bottom)}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(-r)}z`,
  ].join('')
}

const paths = (list) => list.map((d) => `<path d="${esc(d)}"/>`).join('')

/**
 * A path is closed when its data ends with a close command (z/Z). Open paths
 * (e.g. an exclamation mark drawn as a line plus a dot) have no fill area, so
 * the filled style must carve them with a stroke rather than a fill — otherwise
 * they vanish against the solid tile.
 */
function isClosedPath(d) {
  return /z\s*$/i.test(String(d ?? '').trim())
}

/**
 * Bounding box of a path from its coordinate pairs. Used in the filled style
 * to tell an inner detail (carve it) from a silhouette-forming part such as a
 * battery cap or plug prong (overlay it in the body colour).
 */
function boundsOf(d) {
  const pts = extractCoordinates(d)
  if (pts.length === 0) return null
  const xs = pts.map(([x]) => x)
  const ys = pts.map(([, y]) => y)
  let minX = Math.min(...xs)
  let maxX = Math.max(...xs)
  let minY = Math.min(...ys)
  let maxY = Math.max(...ys)
  // Arc commands report only their endpoint in extractCoordinates; their radius
  // can bulge well beyond it (e.g. a half-circle bowl). Expand by any arc radius
  // so an inner detail is not mistaken for an outside part.
  for (const m of String(d).matchAll(/a\s*([\d.]+)\s*([\d.]+)/gi)) {
    const rx = Number(m[1]) || 0
    const ry = Number(m[2]) || 0
    minX -= rx; maxX += rx
    minY -= ry; maxY += ry
  }
  return { minX, maxX, minY, maxY }
}

/** True when `inner` lies fully inside `outer` with a small inset margin. */
function insideBounds(inner, outer, margin = 0) {
  if (!inner || !outer) return false
  return inner.minX >= outer.minX + margin
    && inner.maxX <= outer.maxX - margin
    && inner.minY >= outer.minY + margin
    && inner.maxY <= outer.maxY - margin
}

function strokeGroup(transform, list, tokens, color, width = tokens.strokeWidth) {
  return `<g transform="${transform}" stroke="${esc(color)}" stroke-width="${num(width)}"`
    + ` stroke-linecap="${esc(tokens.linecap)}" stroke-linejoin="${esc(tokens.linejoin)}">`
    + paths(list)
    + '</g>'
}

function fillGroup(transform, list, color, rule) {
  return `<g transform="${transform}" ${fill(color)}${rule ? ` fill-rule="${rule}"` : ''}>`
    + paths(list)
    + '</g>'
}

function dotMarkup(dot, transform, color) {
  if (!dot) return ''
  return `<g transform="${transform}" ${fill(color)}>`
    + dot.map(([cx, cy, r]) => `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}"/>`).join('')
    + '</g>'
}

function glyphMarkup(glyphs, color, paint = true) {
  if (!glyphs) return ''
  return glyphs.map((glyph) => `<g transform="${glyph.transform}"${paint ? ` fill="${esc(color)}"` : ` stroke="${esc(color)}" fill="none" stroke-linejoin="round" stroke-linecap="round"`}>`
    + glyph.parts.map((d) => `<path d="${esc(d)}"/>`).join('')
    + '</g>').join('')
}

/**
 * Render one icon in exactly one style.
 *
 * @param {object} input
 * @param {{parts?:string[],holes?:string[],dot?:number[][],glyphs?:Array,raw?:string}} input.symbol geometry
 * @param {'outline'|'filled'|'duotone'|'solid'} input.style
 * @param {object} input.tokens normalized library tokens
 * @param {number} [input.size] exported pixel size
 * @param {string} [input.title] accessible name
 * @returns {string} standalone SVG document
 */
export function renderIcon({ symbol, style, tokens, size = 48, title }) {
  if (!STYLE_NAMES.includes(style)) {
    throw new Error(`unknown style "${style}"; expected one of ${STYLE_NAMES.join(', ')}`)
  }
  const transform = gridTransform(tokens, BOX)
  const parts = symbol.parts ?? []
  const holes = symbol.holes ?? []
  const glyphs = symbol.glyphs
  const raw = symbol.raw
  let body = ''

  if (raw) {
    // A reference SVG already carries its own group transform; paint it with the
    // library's stroke and fill rules so the derived icon keeps the set's weight.
    if (style === 'outline') {
      const ink = col(tokens, tokens.outline.color)
      body = `<g stroke="${esc(ink)}" stroke-width="${num(tokens.strokeWidth)}" stroke-linecap="${esc(tokens.linecap)}" stroke-linejoin="${esc(tokens.linejoin)}">${raw}</g>`
    } else if (style === 'filled') {
      body = `<path d="${tileD(tokens)}" ${fill(col(tokens, tokens.filled.body))}/>`
        + `<g fill="${esc(col(tokens, tokens.filled.hole))}">${raw}</g>`
    } else if (style === 'duotone') {
      body = `<g ${fill(col(tokens, tokens.duotone.body))}>${raw}</g>`
        + `<g stroke="${esc(col(tokens, tokens.duotone.accent))}" stroke-width="${num(tokens.strokeWidth)}" fill="none">${raw}</g>`
    } else {
      body = `<path d="${tileD(tokens)}" ${fill(col(tokens, 'primary'))}/>`
        + `<g stroke="${esc(col(tokens, 'paper'))}" stroke-width="${num(Math.max(2, tokens.strokeWidth))}" fill="none" stroke-linecap="round" stroke-linejoin="round">${raw}</g>`
    }
  } else if (style === 'outline') {
    const ink = col(tokens, tokens.outline.color)
    body = strokeGroup(transform, parts, tokens, ink) + dotMarkup(symbol.dot, transform, ink)
  } else if (style === 'filled') {
    const bodyColor = col(tokens, tokens.filled.body)
    // With knockout on, inner details are carved in the hole colour. With it
    // off, details are painted over the body with palette.base (never the paper
    // cutout), so the icon stays solid and no background shows through.
    const holeColor = tokens.knockout === false
      ? (tokens.palette.base ?? DEFAULT_TOKENS.palette.base)
      : col(tokens, tokens.filled.hole)
    // Filled style = a solid silhouette with inner details knocked out — NOT a
    // solid tile with the whole icon reversed. The first part is the outer
    // contour (e.g. the warning triangle); fill it with the body colour. Every
    // later part is an inner detail (exclamation bar/dot); carve it in the hole
    // colour. Open strokes have no area, so carve them with a hole-coloured
    // stroke instead. This keeps the same silhouette and details as outline.
    const outer = parts.length > 0 ? [parts[0]] : []
    const details = parts.slice(1)
    const outerBox = boundsOf(parts[0])
    // Split trailing shapes into two groups:
    //  - carved details: fully inside the outer silhouette → knocked out in the
    //    hole colour (including stroke), so they read the same as outline.
    //  - overlay parts: silhouette-forming elements on/outside the body edge
    //    (battery caps, plug prongs, antennae) or open lines → drawn in the BODY
    //    colour over the shape, never carved away.
    // Open lines have no fill area and are silhouette strokes in outline style
    // (prongs, antennae); they must overlay in the body colour, never be carved.
    // Closed shapes fully inside the body are carved as negative space.
    const carved = details.filter((d) => isClosedPath(d) && insideBounds(boundsOf(d), outerBox))
    const overlay = details.filter((d) => !isClosedPath(d) || !insideBounds(boundsOf(d), outerBox))
    const closedDetails = carved.filter(isClosedPath)
    const openDetails = carved.filter((d) => !isClosedPath(d))
    const overlayGroup = overlay.length > 0
      ? strokeGroup(transform, overlay, tokens, bodyColor)
      : ''
    // The outer contour keeps its stroke after filling: the outline style draws
    // it as a round-joined stroke, whose outer edge sits half a stroke-width
    // outside the path and whose corners are rounded. A fill-only silhouette is
    // therefore smaller and has sharp corners. Stroking the outer contour in the
    // body colour reproduces that exact outer edge and radius, so filled and
    // outline share one silhouette and the same visual weight.
    const outerGroup = outer.length > 0
      ? `<g transform="${transform}" ${fill(bodyColor)} stroke="${esc(bodyColor)}" stroke-width="${num(tokens.strokeWidth)}"`
        + ` stroke-linecap="${esc(tokens.linecap)}" stroke-linejoin="${esc(tokens.linejoin)}">`
        + outer.map((d) => `<path d="${esc(d)}"/>`).join('')
        + '</g>'
      : ''
    body = outerGroup
      + overlayGroup
      // Inner details are inverted to the hole colour INCLUDING their stroke,
      // so their border flips together with the fill — keeping the same visual
      // size/weight as the outline style (otherwise a stroke-width edge stays
      // body-coloured and the detail looks thinner/smaller than in outline).
      + fillGroup(transform, closedDetails, holeColor)
      + (closedDetails.length > 0 ? strokeGroup(transform, closedDetails, tokens, holeColor) : '')
      + (openDetails.length > 0 ? strokeGroup(transform, openDetails, tokens, holeColor) : '')
      + fillGroup(transform, holes, holeColor)
      + dotMarkup(symbol.dot, transform, holeColor)
  } else if (style === 'duotone') {
    const bodyColor = col(tokens, tokens.duotone.body)
    const accent = col(tokens, tokens.duotone.accent)
    body = fillGroup(transform, parts, bodyColor)
      + strokeGroup(transform, parts, tokens, accent)
      + fillGroup(transform, holes, accent)
      + dotMarkup(symbol.dot, transform, accent)
  } else {
    body = `<path d="${tileD(tokens)}" ${fill(col(tokens, 'primary'))}/>`
      + strokeGroup(transform, parts, tokens, col(tokens, 'paper'), Math.max(2, tokens.strokeWidth))
      + dotMarkup(symbol.dot, transform, col(tokens, 'paper'))
  }

  if (glyphs) {
    // Wordmarks: filled styles paint the letter bodies, outline styles stroke them.
    if (style === 'outline') body = glyphMarkup(glyphs, col(tokens, tokens.outline.color), false)
    else if (style === 'filled') body = `<path d="${tileD(tokens)}" ${fill(col(tokens, tokens.filled.body))}/>` + glyphMarkup(glyphs, col(tokens, 'paper'))
    else if (style === 'duotone') body = glyphMarkup(glyphs, col(tokens, tokens.duotone.body))
    else body = `<path d="${tileD(tokens)}" ${fill(col(tokens, 'primary'))}/>` + glyphMarkup(glyphs, col(tokens, 'paper'))
  }

  const header = headerComment([
    `style=${style}`,
    `grid=${tokens.grid}`,
    `stroke=${tokens.strokeWidth}`,
    `radius=${tokens.radius}`,
    `palette=${tokens.palette.primary}/${tokens.palette.secondary}`,
  ])
  return header + svgDocument({ width: size, height: size, viewBox: `0 0 ${BOX} ${BOX}`, body, title })
}

export { STYLE_LABELS }

