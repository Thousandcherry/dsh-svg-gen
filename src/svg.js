/**
 * SVG building blocks shared by every template and style renderer.
 *
 * Everything here is a pure function returning inert SVG markup. Attribute
 * values are escaped at the point of interpolation so callers can pass model
 * text (titles, colors) without opening an injection path.
 */

const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Escape one interpolated value for an XML attribute or text node. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPE[ch])
}

/** Round to two decimals without emitting `-0` or exponent notation. */
export function num(value) {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** A tile path for the icon background shape, in a 0..size box. */
export function tilePath(shape, size, radiusPercent) {
  const r = (radiusPercent / 100) * size
  switch (shape) {
    case 'circle': {
      const c = size / 2
      return `M${num(c)} 0a${num(c)} ${num(c)} 0 1 0 0 ${num(size)}a${num(c)} ${num(c)} 0 1 0 0 ${num(-size)}z`
    }
    case 'square':
      return `M0 0h${num(size)}v${num(size)}h${num(-size)}z`
    case 'none':
      return ''
    case 'squircle':
    default: {
      // Rounded square drawn as arcs: identical proportions at every export size.
      const right = size - r
      return [
        `M${num(r)} 0h${num(right - r)}`,
        `a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(r)}`,
        `v${num(right - r)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(r)}`,
        `h${num(r - right)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(-r)}`,
        `v${num(r - right)}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(-r)}z`,
      ].join('')
    }
  }
}

/** Wrapper for a standalone SVG document. */
export function svgDocument({ width, height, viewBox, body, title }) {
  const label = title ? `<title>${esc(title)}</title>` : ''
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}"`,
    ` viewBox="${esc(viewBox ?? `0 0 ${num(width)} ${num(height)}`)}" fill="none">`,
    label,
    body,
    '</svg>',
    '',
  ].join('')
}

/** First line of generated files: the library tokens that produced them. */
export function headerComment(lines) {
  return `<!-- ${lines.map((line) => String(line).replace(/--/g, '- -')).join(' | ')} -->\n`
}

/**
 * Group transform mapping the 24-unit grid onto the output box.
 *
 * Keeping path definitions at grid coordinates is what lets the outline and
 * filled styles share geometry exactly.
 */
export function gridTransform(tokens, box) {
  const scale = box / tokens.grid
  return `translate(${num((box - tokens.grid * scale) / 2)} ${num((box - tokens.grid * scale) / 2)}) scale(${num(scale)})`
}

/** Simple linear gradient definition, reused by background and OG templates. */
export function gradientDef(id, angle, from, to) {
  const radians = (angle * Math.PI) / 180
  const x1 = 0.5 - Math.cos(radians) / 2
  const y1 = 0.5 - Math.sin(radians) / 2
  const x2 = 0.5 + Math.cos(radians) / 2
  const y2 = 0.5 + Math.sin(radians) / 2
  return `<linearGradient id="${esc(id)}" x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}">`
    + `<stop offset="0" stop-color="${esc(from)}"/><stop offset="1" stop-color="${esc(to)}"/></linearGradient>`
}
