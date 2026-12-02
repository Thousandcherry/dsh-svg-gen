/**
 * Stroke → fill conversion for icon fonts.
 *
 * A font glyph can only be filled, never stroked. Our outline icons are drawn as
 * centred strokes (`<g stroke fill="none">`), so exporting them as a font
 * requires turning each stroke into an equivalent filled outline.
 *
 * Rather than offsetting the polyline (which needs careful handling of self
 * intersections at tight corners), the stroke is emitted as the **union of the
 * primitives it is made of**: one rectangle per segment plus one circle per
 * vertex. Every subpath is wound the same direction, so a font renderer applying
 * the non-zero fill rule unions them into the exact round-join, round-cap
 * stroke. That is both simpler and more robust than offsetting, and it is what
 * makes tight joins like a gear's teeth come out clean.
 *
 * Coordinates stay in the library's grid units (24 by default); the font
 * exporter scales them to em units.
 */

/** Commands this converter understands; the symbol library and glyph table stay inside it. */
const COMMAND_ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

const CURVE_STEPS = 12
const ARC_STEPS = 16

const num = (value) => Math.round(value * 1000) / 1000

/**
 * Tokenize a path attribute into commands with numeric arguments.
 *
 * @param {string} d SVG path data
 * @returns {Array<{command: string, args: number[]}>}
 */
export function tokenizePath(d) {
  const source = String(d ?? '')
  const tokens = []
  // Anything that is neither a known command nor a number is an error, not
  // something to skip: silently dropping it would shift every later coordinate.
  const re = /([A-Za-z])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([\s,]+)/y
  let current = null
  let index = 0
  while (index < source.length) {
    re.lastIndex = index
    const match = re.exec(source)
    if (match === null) {
      throw new Error(`unexpected character ${JSON.stringify(source[index])} in path data`)
    }
    index = re.lastIndex
    if (match[1] !== undefined) {
      const command = match[1]
      const upper = command.toUpperCase()
      if (!(upper in COMMAND_ARGS)) throw new Error(`unsupported path command "${command}"`)
      current = { command, args: [] }
      tokens.push(current)
    } else if (match[2] !== undefined) {
      if (current === null) throw new Error('path data starts with a number instead of a command')
      current.args.push(Number(match[2]))
    }
    // Separators are consumed and ignored.
  }
  // Split commands that repeat their arguments (e.g. "M0 0 10 10" is M then L).
  const expanded = []
  for (const token of tokens) {
    const upper = token.command.toUpperCase()
    const size = COMMAND_ARGS[upper]
    if (size === 0) {
      expanded.push({ command: token.command, args: [] })
      continue
    }
    if (token.args.length === 0 || token.args.length % size !== 0) {
      throw new Error(`path command "${token.command}" has ${token.args.length} arguments, expected a multiple of ${size}`)
    }
    let first = true
    for (let i = 0; i < token.args.length; i += size) {
      const slice = token.args.slice(i, i + size)
      // A repeated moveto becomes a lineto, per the SVG grammar.
      const command = !first && upper === 'M'
        ? (token.command === 'M' ? 'L' : 'l')
        : token.command
      expanded.push({ command, args: slice })
      first = false
    }
  }
  return expanded
}

/**
 * Convert one path into flat subpaths of points.
 *
 * @param {string} d SVG path data
 * @returns {Array<{points: Array<[number, number]>, closed: boolean}>}
 */
export function flattenPath(d) {
  const subpaths = []
  let points = []
  let closed = false
  let cursor = [0, 0]
  let start = [0, 0]
  let lastControl = null
  let previousCommand = ''

  const push = (point) => {
    const last = points[points.length - 1]
    if (last && Math.abs(last[0] - point[0]) < 1e-9 && Math.abs(last[1] - point[1]) < 1e-9) return
    points.push(point)
  }

  const finish = () => {
    if (points.length >= 2) subpaths.push({ points, closed })
    points = []
    closed = false
  }

  for (const { command, args } of tokenizePath(d)) {
    const upper = command.toUpperCase()
    const relative = command !== upper
    const base = relative ? cursor : [0, 0]

    if (upper === 'M') {
      finish()
      cursor = [base[0] + args[0], base[1] + args[1]]
      start = cursor
      push(cursor)
      lastControl = null
    } else if (upper === 'L') {
      cursor = [base[0] + args[0], base[1] + args[1]]
      push(cursor)
      lastControl = null
    } else if (upper === 'H') {
      cursor = [base[0] + args[0], cursor[1]]
      push(cursor)
      lastControl = null
    } else if (upper === 'V') {
      cursor = [cursor[0], base[1] + args[0]]
      push(cursor)
      lastControl = null
    } else if (upper === 'C' || upper === 'S') {
      const control1 = upper === 'C'
        ? [base[0] + args[0], base[1] + args[1]]
        : reflect(lastControl, cursor, previousCommand)
      const offset = upper === 'C' ? 2 : 0
      const control2 = [base[0] + args[offset], base[1] + args[offset + 1]]
      const end = [base[0] + args[offset + 2], base[1] + args[offset + 3]]
      sampleCubic(cursor, control1, control2, end, push)
      lastControl = control2
      cursor = end
    } else if (upper === 'Q' || upper === 'T') {
      const control = upper === 'Q'
        ? [base[0] + args[0], base[1] + args[1]]
        : reflect(lastControl, cursor, previousCommand)
      const offset = upper === 'Q' ? 2 : 0
      const end = [base[0] + args[offset], base[1] + args[offset + 1]]
      sampleQuadratic(cursor, control, end, push)
      lastControl = control
      cursor = end
    } else if (upper === 'A') {
      const end = [base[0] + args[5], base[1] + args[6]]
      arcToPoints(cursor, args[0], args[1], args[2], args[3] === 1, args[4] === 1, end, push)
      lastControl = null
      cursor = end
    } else if (upper === 'Z') {
      closed = true
      finish()
      cursor = start
      points = [cursor]
      lastControl = null
    }
    previousCommand = upper
  }
  finish()
  return subpaths.filter((subpath) => subpath.points.length >= 2)
}

function reflect(control, cursor, previousCommand) {
  if (!control) return cursor
  // S/T only reflect when the previous command was the matching curve family.
  if (!['C', 'S', 'Q', 'T'].includes(previousCommand)) return cursor
  return [cursor[0] * 2 - control[0], cursor[1] * 2 - control[1]]
}

function sampleCubic(p0, p1, p2, p3, push) {
  for (let i = 1; i <= CURVE_STEPS; i += 1) {
    const t = i / CURVE_STEPS
    const u = 1 - t
    push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ])
  }
}

function sampleQuadratic(p0, p1, p2, push) {
  for (let i = 1; i <= CURVE_STEPS; i += 1) {
    const t = i / CURVE_STEPS
    const u = 1 - t
    push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ])
  }
}

/**
 * Sample an SVG elliptical arc (endpoint parameterisation) into points.
 *
 * Implements the conversion from the SVG 1.1 implementation notes; an arc with
 * zero radius, or whose endpoints coincide, degrades to a line as the spec says.
 */
export function arcToPoints(from, rxIn, ryIn, rotationDeg, largeArc, sweep, to, push) {
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) {
    push(to)
    return
  }
  const phi = (rotationDeg * Math.PI) / 180
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)
  const dx = (from[0] - to[0]) / 2
  const dy = (from[1] - to[1]) / 2
  const x1 = cosPhi * dx + sinPhi * dy
  const y1 = -sinPhi * dx + cosPhi * dy
  // Scale the radii up when they are too small to reach (spec F.6.6).
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lambda > 1) {
    const scale = Math.sqrt(lambda)
    rx *= scale
    ry *= scale
  }
  const sign = largeArc === sweep ? -1 : 1
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const factor = sign * Math.sqrt(Math.max(0, numerator / denominator))
  const cx1 = (factor * rx * y1) / ry
  const cy1 = (-factor * ry * x1) / rx
  const cx = cosPhi * cx1 - sinPhi * cy1 + (from[0] + to[0]) / 2
  const cy = sinPhi * cx1 + cosPhi * cy1 + (from[1] + to[1]) / 2
  const angle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    const value = Math.acos(Math.max(-1, Math.min(1, dot / len)))
    return ux * vy - uy * vx < 0 ? -value : value
  }
  const theta1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && delta > 0) delta -= Math.PI * 2
  if (sweep && delta < 0) delta += Math.PI * 2
  const steps = Math.max(4, Math.ceil(Math.abs(delta) / (Math.PI / ARC_STEPS)))
  for (let i = 1; i <= steps; i += 1) {
    const theta = theta1 + (delta * i) / steps
    const cosTheta = Math.cos(theta)
    const sinTheta = Math.sin(theta)
    push([
      cx + cosPhi * rx * cosTheta - sinPhi * ry * sinTheta,
      cy + sinPhi * rx * cosTheta + cosPhi * ry * sinTheta,
    ])
  }
}

/** Signed area; used to force a consistent winding direction. */
function signedArea(points) {
  let sum = 0
  for (let i = 0; i < points.length; i += 1) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

/** Force one polygon to the requested winding (+1 or -1). */
function wind(points, direction) {
  const area = signedArea(points)
  if (area === 0) return null
  return (area > 0 ? 1 : -1) === direction ? points : [...points].reverse()
}

/** Polygon approximating a circle, with the requested winding. */
export function circlePolygon(cx, cy, radius, direction, segments = 10) {
  const points = []
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2
    points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)])
  }
  return wind(points, direction)
}

/** Rectangle covering one segment, inset/outset by the half stroke on both sides. */
export function segmentRectangle(from, to, half, direction) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length = Math.hypot(dx, dy)
  if (length < 1e-9) return null
  const nx = (-dy / length) * half
  const ny = (dx / length) * half
  const points = [
    [from[0] + nx, from[1] + ny],
    [to[0] + nx, to[1] + ny],
    [to[0] - nx, to[1] - ny],
    [from[0] - nx, from[1] - ny],
  ]
  return wind(points, direction)
}

const toPathData = (polygon) => `M${polygon.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}Z`

/**
 * Convert stroked paths into one filled path.
 *
 * @param {object} input
 * @param {string[]} input.paths path data in grid units
 * @param {number} input.strokeWidth stroke width in grid units
 * @returns {string} path data using the non-zero fill rule
 */
/**
 * Convert stroked paths into one filled path.
 *
 * Accepts the two shapes the renderer already produces:
 *   - a flat `paths` list, for symbols (geometry already in grid space);
 *   - `glyphs` (`{ parts, transform }[]`), for wordmarks, where each character
 *     carries its own `translate(...) scale(...)` and so must NOT be flattened
 *     into one coordinate space — doing that stacks every letter at the origin.
 *
 * @param {object} input
 * @param {string[]} [input.paths] path data in grid units
 * @param {Array<{parts: string[], transform: string}>} [input.glyphs] placed glyphs
 * @param {number} input.strokeWidth stroke width in grid units
 * @returns {string} path data using the non-zero fill rule
 */
export function strokeToFill({ paths, glyphs, strokeWidth }) {
  const half = Math.max(0.01, Number(strokeWidth) / 2)
  const polygons = []
  const addStroke = (d, matrix) => {
    for (const subpath of flattenPath(d)) {
      const placed = subpath.points.map(([x, y]) => applyMatrix(matrix, x, y))
      const points = subpath.closed ? [...placed, placed[0]] : placed
      // The stroke width lives in the glyph's own space, so it scales with the
      // glyph; converting it here keeps the visual weight uniform.
      const scaledHalf = half * matrix.scale
      for (let i = 0; i < points.length - 1; i += 1) {
        const rect = segmentRectangle(points[i], points[i + 1], scaledHalf, 1)
        if (rect) polygons.push(rect)
      }
      const vertices = subpath.closed ? placed : points
      for (const [x, y] of vertices) {
        const circle = circlePolygon(x, y, scaledHalf, 1)
        if (circle) polygons.push(circle)
      }
    }
  }

  if (Array.isArray(glyphs) && glyphs.length > 0) {
    for (const glyph of glyphs) {
      const matrix = parseTransform(glyph.transform)
      for (const d of glyph.parts ?? []) addStroke(d, matrix)
    }
  } else {
    const identity = { tx: 0, ty: 0, scale: 1 }
    for (const d of paths ?? []) addStroke(d, identity)
  }
  if (polygons.length === 0) return ''
  return polygons.map(toPathData).join('')
}

/**
 * Parse the `translate(x y) scale(s)` form this plugin emits.
 *
 * Kept deliberately narrow: a wordmark's transform is always generated by
 * `textToParts`, so supporting the full SVG transform grammar would be dead
 * code. Anything else is treated as the identity, which renders the glyph in
 * place rather than throwing away the icon.
 */
export function parseTransform(transform) {
  const result = { tx: 0, ty: 0, scale: 1 }
  if (typeof transform !== 'string') return result
  const translate = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(transform)
  if (translate) {
    result.tx = Number(translate[1])
    result.ty = Number(translate[2])
  }
  const scale = /scale\(\s*(-?[\d.]+)/.exec(transform)
  if (scale) result.scale = Number(scale[1])
  return result
}

const applyMatrix = (matrix, x, y) => [x * matrix.scale + matrix.tx, y * matrix.scale + matrix.ty]

/**
 * Fill rule the converted paths rely on.
 *
 * Every subpath is wound the same way, so overlapping primitives union.
 */
export const STROKE_FILL_RULE = 'nonzero'
