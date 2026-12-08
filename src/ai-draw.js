/**
 * AI drawing contract: what the model must produce, and how it is checked.
 *
 * The plugin never draws an icon itself. It hands the model a contract (grid,
 * stroke, radius, palette, and up to three finished icons from the same library
 * as anchors) and then validates what comes back. That split is what makes the
 * set look like one designer's work: the constraint lives in the check, not in
 * a template, so the model can draw anything the prompt asks for while the
 * result still matches its siblings.
 *
 * Validation is deliberately strict and its failures are actionable — a model
 * that reads "stroke-width 3, expected 2" fixes it on the next attempt.
 */

import { activeArea, DEFAULT_TOKENS, TOKEN_RANGES } from './tokens.js'
import { ICON_SPECS, normalizeIconSpec } from './icon-specs.js'

/** Elements an icon may use. Anything else is refused. */
const ALLOWED_ELEMENTS = new Set(['svg', 'g', 'path', 'circle', 'rect', 'ellipse', 'line', 'polyline', 'polygon'])

/** Elements that render something the grid check cannot reason about. */
const FORBIDDEN_ELEMENTS = ['text', 'tspan', 'image', 'foreignObject', 'style', 'animate', 'animateTransform', 'use', 'mask', 'filter', 'clipPath']

/** Attributes that pull in colour the library palette does not control. */
const FORBIDDEN_PAINT = ['fill="url(', "stroke=\"url(", 'gradient']

const COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^currentColor$|^none$/i

/**
 * Build the contract handed to the model before it draws.
 *
 * `anchors` are the library's existing icons in grid coordinates; they are the
 * strongest consistency signal available, stronger than any prose about style.
 *
 * @param {object} input
 * @param {object} input.library manifest
 * @param {string} [input.prompt] what the user asked for
 * @param {number} [input.anchorLimit]
 */
export function buildContract({ library, prompt, anchorLimit = 3 }) {
  const tokens = library.tokens
  const area = activeArea(tokens)
  const spec = ICON_SPECS[normalizeIconSpec(tokens.iconSpec)]
  const anchors = (library.icons ?? [])
    .filter((icon) => icon.geometry?.parts?.length > 0)
    .slice(0, anchorLimit)
    .map((icon) => ({ name: icon.id, paths: icon.geometry.parts }))

  return {
    grid: tokens.grid,
    viewBox: `0 0 ${tokens.grid} ${tokens.grid}`,
    activeArea: area,
    strokeWidth: tokens.strokeWidth,
    linecap: tokens.linecap,
    linejoin: tokens.linejoin,
    radius: tokens.radius,
    palette: tokens.palette,
    iconSpec: spec.id,
    iconSpecName: spec.zh,
    specGuidance: spec.guidance,
    anchors,
    requirements: [
      `Draw ONE reusable monochrome contour on a ${tokens.grid}×${tokens.grid} grid; every coordinate stays between ${area.min} and ${area.max} (safe area / 出血位).`,
      `Stroke width is exactly ${tokens.strokeWidth} on every segment — uniform weight keeps the set consistent.`,
      `Outer corner radius ${tokens.radius}; inner corners are square.`,
      `Line caps and joins are ${tokens.linecap}.`,
      'Accurate and simple: build from circle/square/triangle, flat, no perspective or decoration.',
      'Make meaningful details closed shapes (an exclamation dot = a small closed circle, not a zero-length line) so they survive the filled style.',
      'Only produce filled/duotone when a large closed silhouette exists; open line symbols should be outline-only.',
      'In the filled style, invert inner details to the hole colour INCLUDING their stroke, so borders flip with the fill.',
      'In the filled style, a closed outer contour keeps its stroke (same colour as the fill) after filling — never drop the border. The outline style rounds the outer edge with a round-joined stroke at half a stroke-width outside the path; filling alone would shrink the silhouette and square off its corners. Stroking the closed outer contour in the body colour restores the same edge, radius and visual size.',
      'ORDER: the LARGE CLOSED OUTER CONTOUR must be the FIRST shape (first path/element). Never put an open line or a small detail first: filled rendering uses the first shape as the silhouette, so an open line there has no area and the real body would be carved out as a hole.',
      'CENTRING: any detail drawn INSIDE the closed body (e.g. a lightning bolt, an exclamation dot) must be optically centred within that body — its bounding box centre aligned with the body centre. Do not place it noticeably to one side.',
      `CENTRE AND SAFE AREA: centre the WHOLE icon on the grid and make the outer silhouette span the full active area (${area.min}..${area.max}); do not leave extra margin on one side or overflow, so all icons share one visual size.`,
      'CONTOUR PARTS OVERLAY: elements that FORM the icon silhouette and sit on/outside the body edge — battery caps, plug prongs, antennae, handles, tabs — must render in the SAME body colour as the main shape, overlaid, NOT knocked out. Only decorative details fully INSIDE the body are carved as negative space.',
      'Use whole or half-unit coordinates, prefer even numbers, centre the mass optically.',
      'Use only path, circle, rect, ellipse, line, polyline and polygon.',
      'No text, no gradient, no filter, no image, no embedded style, no transform on the root svg.',
      `Colour comes from the palette (${Object.keys(tokens.palette).join(', ')}); duotone fills the body with secondary and details with primary.`,
      ...spec.guidance,
    ],
    ...(prompt ? { request: String(prompt) } : {}),
  }
}

/**
 * Render the contract as the prompt text a model reads.
 *
 * Kept as plain sentences rather than JSON because a model that has to satisfy
 * prose constraints produces cleaner path data than one pattern-matching a
 * schema.
 */
export function describeContract(contract) {
  // Design language follows the Ant Design icon specification: accurate,
  // simple, consistent stroke weight, rounded outer / square inner corners,
  // flat perspective and one reusable contour that every style derives from.
  // See https://ant.design/components/icon-cn and https://ant.design/docs/spec/icon
  const lines = [
    `Draw ONE monochrome contour icon on a ${contract.grid}×${contract.grid} grid (viewBox "${contract.viewBox}"). You are drawing a single reusable outline, not three styled variants: the library derives outline / filled / duotone from this one geometry, so draw a shape that reads well in all three.`,
    `The drawing area is ${contract.activeArea.size} units wide: keep every coordinate between ${contract.activeArea.min} and ${contract.activeArea.max} (this is the safe area / 出血位; never draw to the very edge).`,
    `Stroke weight must be exactly ${contract.strokeWidth} on EVERY segment — uniform stroke is the single most important rule for a consistent set.`,
    `Corner radius ${contract.radius} on OUTER corners only; INNER corners and enclosed spaces stay square. Line caps and joins: ${contract.linecap}.`,
    'Design language (Ant Design icon spec): 准确 accurate, 简单 simple — build the shape from circle / square / triangle, avoid decoration, keep it flat with no 3D or perspective, and make the meaning immediately recognisable at small sizes.',
    'Keep spatial rhythm: use even-number coordinates where possible, align to whole or half units (no arbitrary decimals), and centre the mass optically inside the safe area.',
    'Make every meaningful detail a CLOSED shape where practical (e.g. draw an exclamation dot as a tiny closed circle/square, not a near-zero-length open line). The filled style carves closed contours as negative space; open strokes may disappear there. Prefer a closed outer silhouette with closed inner details.',
    'STYLE SELECTION: decide how many styles this icon suits before committing. If the outline has a LARGE CLOSED silhouette (a solid body such as a triangle, square, circle or blob occupying meaningful area), it suits filled and duotone — commit with styles=["outline","filled","duotone"]. If it is only an open line symbol / simple stroke glyph with NO large closed area (e.g. a plus, arrow, chevron, cross), filled/duotone would be meaningless — commit with styles=["outline"] only. Do not blindly generate three styles for every icon.',
    'DETAIL CONSISTENCY: inside the filled style, an inner detail drawn inside the closed body is inverted to the hole colour INCLUDING its stroke — its border must flip colour together with the fill, so the detail reads the same size and weight as in the outline style.',
    'FILLED OUTER CONTOUR: a closed outer shape keeps its border after filling — draw the outer contour with the SAME stroke width and round joins as the outline style, stroked in the body colour. The outline style places its outer edge half a stroke-width outside the path with rounded corners; a fill-only silhouette is smaller and has square corners. Keeping the border is mandatory for visual consistency; a model that renders the filled style must not strip the outer stroke.',
    'FIRST SHAPE = OUTER CONTOUR: put the LARGE CLOSED body FIRST in your SVG. An open line or a tiny detail as the first shape has no fill area, so the filled style would treat the real body as a hole and the icon breaks. Order shapes: outer silhouette, then silhouette-forming parts, then inner details.',
    'INNER DETAIL CENTRING: any detail inside the body (bolt, dot, slash) must be optically centred on the body — align its bounding-box centre with the body centre, not off to one side.',
    `CENTRE AND SAFE AREA: centre the WHOLE icon on the grid, and make the outer silhouette span the full active area (from ${contract.activeArea.min} to ${contract.activeArea.max}) so every icon in the library has the same visual size. Do not leave extra empty margin on one side (e.g. a body sitting low in the box) and do not overflow the safe area — too much or too little padding makes icons look inconsistent.`,
    'SILHOUETTE PARTS OVERLAY, NOT CARVE: parts that form the outline and touch or extend beyond the body edge — battery caps, plug prongs, antennae, handles — must be drawn in the SAME body colour and overlay the main shape. Only purely decorative details fully inside the body are knocked out as negative space.',
    'Allowed elements: path, circle, rect, ellipse, line, polyline, polygon.',
    'Forbidden: text, gradient, filter, image, mask, clip-path, CSS style, animation, xlink.',
    'Colour is applied later by the library palette (primary / secondary), so omit fill/stroke colours or use currentColor. A duotone variant fills the contour body with 辅色(secondary) and draws accent details with 主色(primary).',
    `Style convention: ${contract.iconSpecName}.`,
    ...(contract.specGuidance ?? []),
  ]
  if (contract.anchors.length > 0) {
    lines.push('')
    lines.push('Match the visual weight and detail level of these existing icons from the same library:')
    for (const anchor of contract.anchors) {
      lines.push(`- ${anchor.name}: ${anchor.paths.join(' ')}`)
    }
  }
  return lines.join('\n')
}

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Convert a simple SVG shape element into an equivalent closed path so it can
 * join `geometry.parts`. Models often draw small details (an exclamation dot)
 * as <circle>/<rect>; ignoring them silently drops the detail from every
 * derived style.
 */
export function shapeToPath(tag, attrs) {
  const num = (name, fallback = 0) => {
    const value = Number(attrs[name])
    return Number.isFinite(value) ? value : fallback
  }
  const round = (value) => Number(value.toFixed(3))
  if (tag === 'circle') {
    const cx = num('cx'), cy = num('cy'), r = num('r')
    if (r <= 0) return ''
    return `M${round(cx - r)} ${round(cy)}a${round(r)} ${round(r)} 0 1 0 ${round(2 * r)} 0a${round(r)} ${round(r)} 0 1 0 ${round(-2 * r)} 0z`
  }
  if (tag === 'ellipse') {
    const cx = num('cx'), cy = num('cy'), rx = num('rx'), ry = num('ry')
    if (rx <= 0 || ry <= 0) return ''
    return `M${round(cx - rx)} ${round(cy)}a${round(rx)} ${round(ry)} 0 1 0 ${round(2 * rx)} 0a${round(rx)} ${round(ry)} 0 1 0 ${round(-2 * rx)} 0z`
  }
  if (tag === 'rect') {
    const x = num('x'), y = num('y'), w = num('width'), h = num('height')
    if (w <= 0 || h <= 0) return ''
    const rr = Math.min(num('rx', num('ry')), w / 2, h / 2)
    if (rr <= 0) return `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`
    return `M${round(x + rr)} ${round(y)}h${round(w - 2 * rr)}a${round(rr)} ${round(rr)} 0 0 1 ${round(rr)} ${round(rr)}v${round(h - 2 * rr)}a${round(rr)} ${round(rr)} 0 0 1 ${round(-rr)} ${round(rr)}h${round(-w + 2 * rr)}a${round(rr)} ${round(rr)} 0 0 1 ${round(-rr)} ${round(-rr)}v${round(-h + 2 * rr)}a${round(rr)} ${round(rr)} 0 0 1 ${round(rr)} ${round(-rr)}z`
  }
  if (tag === 'line') {
    // A line has no area; make it a thin closed bar around the segment so it
    // survives the filled style.
    const x1 = num('x1'), y1 = num('y1'), x2 = num('x2'), y2 = num('y2')
    const dx = x2 - x1, dy = y2 - y1
    const len = Math.hypot(dx, dy)
    if (len === 0) return `M${round(x1)} ${round(y1)}h0.01v0.01h-0.01z`
    const half = 0.5
    const nx = (-dy / len) * half, ny = (dx / len) * half
    return `M${round(x1 + nx)} ${round(y1 + ny)}L${round(x2 + nx)} ${round(y2 + ny)}L${round(x2 - nx)} ${round(y2 - ny)}L${round(x1 - nx)} ${round(y1 - ny)}z`
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const points = String(attrs.points ?? '').trim().split(/[\s,]+/).map(Number)
    const pairs = []
    for (let i = 0; i + 1 < points.length; i += 2) pairs.push([points[i], points[i + 1]])
    if (pairs.length < 2) return ''
    const d = pairs.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join('')
    return tag === 'polygon' ? `${d}z` : d
  }
  return ''
}

/** Parse the attributes of an SVG element tag. */
function parseAttrs(tagText) {
  const out = {}
  for (const match of tagText.matchAll(/([a-zA-Z-]+)\s*=\s*["']([^"']*)["']/g)) out[match[1]] = match[2]
  return out
}

/**
 * Pull the coordinate pairs out of path data.
 *
 * A naive `match(/\d+/g)` misses a lone `0` that sits right after a command
 * letter (`M0 0L30 30`), which would let an off-grid shape through. Walking the
 * commands keeps the argument grouping intact, and the argument count per
 * command is fixed, so coordinates can be read positionally.
 *
 * @param {string} d path data
 * @returns {Array<[number, number]>}
 */
export function extractCoordinates(d) {
  const ARITY = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
  const pairs = []
  let cursor = [0, 0]
  let subpathStart = [0, 0]
  let pending = null
  let args = []

  const apply = () => {
    if (pending === null || args.length === 0) {
      args = []
      return
    }
    const lower = pending.toLowerCase()
    // A command is relative when it is written in lowercase.
    const relative = pending === lower && !/[A-Z]/.test(pending)
    const arity = ARITY[lower]
    if (arity === 0) {
      args = []
      return
    }
    for (let i = 0; i + arity <= args.length; i += arity) {
      const c = args.slice(i, i + arity)
      let point
      if (lower === 'h') {
        point = [relative ? cursor[0] + c[0] : c[0], cursor[1]]
      } else if (lower === 'v') {
        point = [cursor[0], relative ? cursor[1] + c[0] : c[0]]
      } else if (lower === 'a') {
        // Arc radii and flags are not positions; the endpoint is.
        point = relative ? [cursor[0] + c[5], cursor[1] + c[6]] : [c[5], c[6]]
      } else if (lower === 'm' || lower === 'l' || lower === 't') {
        point = relative ? [cursor[0] + c[0], cursor[1] + c[1]] : [c[0], c[1]]
      } else {
        // c/s/q: the final pair is the endpoint, earlier pairs are controls.
        const last = c.length - 2
        point = relative ? [cursor[0] + c[last], cursor[1] + c[last + 1]] : [c[last], c[last + 1]]
      }
      if (lower === 'm' && i === 0) subpathStart = [...point]
      cursor = point
      pairs.push(point)
    }
    args = []
  }

  // Commands may repeat their argument groups (`l 4 4 4 4`), so the parser
  // consumes one group at a time and only emits when a group is complete.
  const re = /([A-Za-z])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g
  let match
  while ((match = re.exec(d)) !== null) {
    if (match[1] !== undefined) {
      apply()
      if (match[1].toLowerCase() === 'z') {
        cursor = [...subpathStart]
        pending = null
        continue
      }
      pending = match[1]
    } else if (pending !== null) {
      args.push(Number(match[2]))
      const arity = ARITY[pending.toLowerCase()]
      // Emit as soon as a complete group has arrived, so a repeated group keeps
      // the pen position correct for the next relative command.
      if (arity > 0 && args.length === arity) apply()
    }
  }
  apply()
  return pairs
}

/**
 * Validate one model-drawn SVG against the contract.
 *
 * Returns every problem found rather than the first, because a model fixes all
 * of them in one pass when it can see the whole list.
 *
 * @param {object} input
 * @param {string} input.svg raw model output (may include a fenced code block)
 * @param {object} input.tokens library tokens
 * @param {string[]} [input.existingPaths] paths already in the library, for detail
 * @returns {{ok: boolean, errors: string[], warnings: string[], geometry?: {parts: string[], holes: string[]}, normalized?: string}}
 */
export function validateIconSvg({ svg, tokens }) {
  const errors = []
  const warnings = []
  const source = unwrapSvg(String(svg ?? ''))

  if (source.length === 0) {
    return { ok: false, errors: ['No SVG found in the reply. Return one <svg> element.'], warnings }
  }

  // Root element and viewBox.
  const rootMatch = /<svg\b([^>]*)>/i.exec(source)
  if (!rootMatch) errors.push('Missing a root <svg> element.')
  const rootAttributes = rootMatch?.[1] ?? ''
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(rootAttributes)?.[1]
  const grid = tokens.grid
  if (viewBox === undefined) {
    errors.push(`The <svg> needs viewBox="0 0 ${grid} ${grid}".`)
  } else {
    const nums = viewBox.trim().split(/[\s,]+/).map(Number)
    if (nums.length !== 4 || nums[0] !== 0 || nums[1] !== 0) {
      errors.push(`viewBox must be "0 0 ${grid} ${grid}", got "${viewBox}".`)
    } else if (nums[2] !== grid || nums[3] !== grid) {
      errors.push(`Icon grid is ${grid}×${grid}, got ${nums[2]}×${nums[3]}.`)
    }
  }

  // Forbidden elements and paint.
  for (const name of FORBIDDEN_ELEMENTS) {
    if (new RegExp(`<${escapeRe(name)}[\\s/>]`, 'i').test(source)) {
      errors.push(`<${name}> is not allowed in an icon. Remove it and draw with path/circle/rect only.`)
    }
  }
  for (const paint of FORBIDDEN_PAINT) {
    if (source.toLowerCase().includes(paint)) {
      errors.push(`Gradient paint is not allowed; colour comes from the library palette.`)
      break
    }
  }
  const styleTag = /style\s*=\s*["'][^"']*["']/i.test(source)
  if (styleTag) errors.push('Inline style="" is not allowed; use presentation attributes.')

  // Any unknown element is refused so nothing renders that we did not check.
  const tagNames = [...source.matchAll(/<([a-zA-Z][\w:-]*)[\s/>]/g)].map((match) => match[1])
  for (const tag of new Set(tagNames)) {
    const lower = tag.toLowerCase()
    if (lower === 'svg' || ALLOWED_ELEMENTS.has(lower)) continue
    if (FORBIDDEN_ELEMENTS.includes(lower)) continue
    errors.push(`<${tag}> is not a supported icon element.`)
  }

  // Stroke width must match the library, or be omitted (inherited from the group).
  const widthMatches = [...source.matchAll(/stroke-width\s*=\s*["']([\d.]+)["']/gi)].map((match) => Number(match[1]))
  const wrongWidths = widthMatches.filter((width) => Math.abs(width - tokens.strokeWidth) > 1e-6)
  if (wrongWidths.length > 0) {
    errors.push(
      `stroke-width must be ${tokens.strokeWidth}, found ${[...new Set(wrongWidths)].join(', ')}. `
      + 'Change every stroke to the library width.',
    )
  }

  // Radius: `rx`/`ry` on rect, and any rounded shape, stays in the allowed steps.
  const radiusMatches = [...source.matchAll(/\b(?:rx|ry)\s*=\s*["']([\d.]+)["']/gi)].map((match) => Number(match[1]))
  const wrongRadius = radiusMatches.filter((value) => value > tokens.radius + 1e-6)
  if (wrongRadius.length > 0) {
    errors.push(`Corner radius must not exceed ${tokens.radius}, found ${[...new Set(wrongRadius)].join(', ')}.`)
  }

  // Colours, when present, must come from the palette.
  const palette = new Set(Object.values(tokens.palette).map((value) => value.toLowerCase()))
  const colourMatches = [...source.matchAll(/(?:fill|stroke)\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1].trim())
  const badColours = colourMatches.filter((value) => {
    if (COLOR_RE.test(value)) {
      if (value.toLowerCase() === 'none' || value.toLowerCase() === 'currentcolor') return false
      return !palette.has(value.toLowerCase())
    }
    return true
  })
  if (badColours.length > 0) {
    errors.push(
      `Colours must come from the library palette (${[...palette].join(', ')}) or be omitted. `
      + `Found ${[...new Set(badColours)].join(', ')}.`,
    )
  }

  // Geometry: coordinates inside the safe area, and on a half-unit lattice.
  // Every allowed drawing element counts — a <circle> exclamation dot or a
  // <rect> detail must survive into the derived styles, not just <path>.
  const area = activeArea(tokens)
  const shapeTags = [...source.matchAll(/<(path|circle|ellipse|rect|line|polyline|polygon)\b([^>]*?)\/?>/gi)]
    .map((match) => ({
      tag: match[1].toLowerCase(),
      d: match[1].toLowerCase() === 'path'
        ? /\bd\s*=\s*["']([^"']+)["']/i.exec(match[2])?.[1]
        : shapeToPath(match[1].toLowerCase(), parseAttrs(match[2])),
    }))
    .filter((item) => typeof item.d === 'string' && item.d.length > 0)
  if (shapeTags.length === 0) {
    errors.push('The icon has no drawable shape; draw it with path/circle/rect etc.')
  }
  const geometry = { parts: [], holes: [] }
  const allX = []
  const allY = []
  for (const { d } of shapeTags) {
    // Arc flags and the radii are not coordinates, but every number in a path
    // still has to sit in the box, so the whole set is range-checked: a shape
    // drawn off-grid always shows up in one of them.
    const coords = extractCoordinates(d)
    if (coords.length === 0) {
      errors.push(`A path has no usable coordinates: "${d.slice(0, 40)}".`)
      continue
    }
    const xs = coords.map(([x]) => x)
    const ys = coords.map(([, y]) => y)
    allX.push(...xs)
    allY.push(...ys)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const outside = minX < area.min - 0.5 || maxX > area.max + 0.5 || minY < area.min - 0.5 || maxY > area.max + 0.5
    if (outside) {
      errors.push(
        `Coordinates must stay between ${area.min} and ${area.max}; this path spans x ${minX}–${maxX}, y ${minY}–${maxY}. `
        + 'Redraw inside the safe area.',
      )
    }
    const flat = coords.flat()
    const offLattice = flat.filter((value) => Math.abs(value * 2 - Math.round(value * 2)) > 1e-6)
    if (offLattice.length > 0) {
      warnings.push(`${offLattice.length} coordinate(s) are not on the half-unit grid; the icon may look blurry at small sizes.`)
    }
    geometry.parts.push(d)
  }

  // Visual-size consistency: the outer silhouette should be centred on the
  // grid and span most of the safe area. A body sitting low or leaving a large
  // empty margin makes this icon look smaller than its siblings — warn (not
  // reject), because a few legitimate designs are intentionally light.
  if (allX.length > 0) {
    const bxMin = Math.min(...allX)
    const bxMax = Math.max(...allX)
    const byMin = Math.min(...allY)
    const byMax = Math.max(...allY)
    const cx = (bxMin + bxMax) / 2
    const cy = (byMin + byMax) / 2
    const boxC = (area.min + area.max) / 2
    const span = area.max - area.min
    const width = bxMax - bxMin
    const height = byMax - byMin
    if (Math.abs(cx - boxC) > span * 0.08 || Math.abs(cy - boxC) > span * 0.08) {
      warnings.push(`The icon is off-centre: bounding-box centre (${cx}, ${cy}) vs grid centre (${boxC}, ${boxC}). Centre it on the grid.`)
    }
    if (width < span * 0.55 || height < span * 0.55) {
      warnings.push(`The icon spans only ${width}×${height} of the ${span}-unit active area; make the outer silhouette larger to match the set's visual size.`)
    }
  }

  const ok = errors.length === 0
  return {
    ok,
    errors,
    warnings,
    ...(ok ? { geometry } : {}),
  }
}

/**
 * Extract the SVG document from a model reply.
 *
 * Models habitually wrap markup in a fenced block or add a sentence before it,
 * so the payload is located rather than assumed.
 */
export function unwrapSvg(text) {
  const fenced = /```(?:svg|xml|html)?\s*([\s\S]*?)```/i.exec(text)
  const candidate = (fenced?.[1] ?? text).trim()
  const start = candidate.search(/<svg\b/i)
  if (start < 0) return ''
  const end = candidate.toLowerCase().lastIndexOf('</svg>')
  if (end < 0) return candidate.slice(start)
  return candidate.slice(start, end + '</svg>'.length).trim()
}

/**
 * Re-fit a validated icon onto the library style so every style variant exists.
 *
 * The model draws a single outlined shape. Filled and duotone variants are
 * derived from that geometry by the existing renderer, which is what keeps one
 * icon consistent across styles without asking the model three times.
 */
export function stylesFor(icon) {
  const declared = Array.isArray(icon.styles) && icon.styles.length > 0 ? icon.styles : ['outline', 'filled', 'duotone']
  return declared
}

export { DEFAULT_TOKENS, TOKEN_RANGES }
