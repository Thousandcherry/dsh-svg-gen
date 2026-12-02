/**
 * Non-icon templates: badge, background, og-card, placeholder.
 *
 * These produce a single SVG document rather than a styled set, so they read
 * the same color tokens as an icon library when one is supplied and fall back
 * to a neutral developer palette otherwise.
 */

import { DEFAULT_TOKENS } from './tokens.js'
import { esc, gradientDef, headerComment, num, svgDocument } from './svg.js'

const paletteOf = (colors) => {
  const list = (Array.isArray(colors) ? colors : []).filter((c) => typeof c === 'string' && /^#(?:[0-9a-fA-F]{3,8})$/.test(c.trim()))
  const fallback = [DEFAULT_TOKENS.palette.primary, DEFAULT_TOKENS.palette.ink]
  while (list.length < 2) list.push(fallback[list.length])
  return list
}

const withAlpha = (hex, alpha) => {
  if (hex.length === 7) return `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`
  return hex
}

const textLength = (text) => String(text ?? '').length

/** Badge: mirrors shields.io's flat style so it drops into READMEs. */
export function renderBadge({ label, value, color, labelColor = '#555555', style = 'flat', scale = 1 }) {
  const text = String(value ?? '')
  const left = String(label ?? '')
  if (text.length === 0) throw new Error('badge value must not be empty')
  if (textLength(left) > 40 || textLength(text) > 40) throw new Error('badge label and value are limited to 40 characters each')
  const leftWidth = Math.round(6 + textLength(left) * 6.2)
  const rightWidth = Math.round(6 + textLength(text) * 6.2)
  const height = 20
  const width = (left ? leftWidth : 0) + rightWidth
  const radius = style === 'flat-square' ? 0 : 3
  const s = Math.max(1, Number(scale) || 1)
  const labelX = left ? Math.round(leftWidth / 2) : 0
  const valueX = Math.round((left ? leftWidth : 0) + rightWidth / 2)
  const parts = []
  parts.push(`<rect width="${num(width)}" height="${height}" rx="${num(radius)}" ry="${num(radius)}" fill="#${esc(String(labelColor).replace(/^#/, ''))}"/>`)
  if (left) {
    parts.push(`<rect x="${num(Math.max(0, left ? 0 : 0))}" width="${num(leftWidth)}" height="${height}" rx="0" fill="#555"/>`)
  }
  parts.push(`<rect x="${num(left ? leftWidth : 0)}" width="${num(rightWidth + (left ? 0 : 0))}" height="${height}" rx="${num(left ? 0 : radius)}" ry="${num(left ? 0 : radius)}" fill="${esc(color ?? DEFAULT_TOKENS.palette.primary)}"/>`)
  if (left) {
    // Round only the left corners of the label block.
    parts.push(`<path d="M${num(radius)} 0h${num(leftWidth - radius)}v${height}H${num(radius)}a${radius} ${radius} 0 0 1 -${radius} -${radius}V${radius}a${radius} ${radius} 0 0 1 ${radius} -${radius}z" fill="#555"/>`)
    parts.push(`<text x="${num(labelX)}" y="14" fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">${esc(left)}</text>`)
  }
  parts.push(`<text x="${num(valueX)}" y="14" fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" font-weight="bold" text-anchor="middle">${esc(text)}</text>`)
  const body = `<g>${parts.join('')}</g>`
  const header = headerComment(['template=badge', `style=${style}`])
  return header + svgDocument({ width, height, viewBox: `0 0 ${width} ${height}`, body, title: `${left} ${text}`.trim() })
}

const PATTERNS = {
  none: () => '',
  grid: ({ w, h, colors }) => {
    const size = Math.max(8, Math.round(Math.min(w, h) / 28))
    const stroke = withAlpha(colors[2] ?? '#ffffff', 0.16)
    return `<defs><pattern id="pg-grid" width="${size * 2}" height="${size * 2}" patternUnits="userSpaceOnUse">`
      + `<path d="M${size * 2} 0H0v${size * 2}" fill="none" stroke="${esc(stroke)}" stroke-width="1"/></pattern></defs>`
      + `<rect width="${w}" height="${h}" fill="url(#pg-grid)"/>`
  },
  dots: ({ w, h, colors }) => {
    const size = Math.max(10, Math.round(Math.min(w, h) / 24))
    return `<defs><pattern id="pg-dots" width="${size}" height="${size}" patternUnits="userSpaceOnUse">`
      + `<circle cx="${size / 2}" cy="${size / 2}" r="${num(size / 10)}" fill="${esc(withAlpha(colors[2] ?? '#ffffff', 0.2))}"/></pattern></defs>`
      + `<rect width="${w}" height="${h}" fill="url(#pg-dots)"/>`
  },
  waves: ({ w, h, colors }) => {
    const step = Math.max(24, Math.round(h / 14))
    const lines = []
    for (let y = step; y < h; y += step) {
      lines.push(`M0 ${y}q${w / 8} ${-step / 2} ${w / 4} 0t${w / 4} 0t${w / 4} 0t${w / 4} 0`)
    }
    return `<g fill="none" stroke="${esc(withAlpha(colors[2] ?? '#ffffff', 0.16))}" stroke-width="2">`
      + lines.map((d) => `<path d="${d}"/>`).join('') + '</g>'
  },
  glow: ({ w, h, colors }) => {
    const r = Math.min(w, h) * 0.7
    return `<defs><radialGradient id="pg-glow" cx="50%" cy="35%" r="60%">`
      + `<stop offset="0" stop-color="${esc(withAlpha(colors[2] ?? '#ffffff', 0.35))}"/>`
      + `<stop offset="1" stop-color="${esc(withAlpha(colors[2] ?? '#ffffff', 0))}"/></radialGradient></defs>`
      + `<circle cx="${w / 2}" cy="${h * 0.35}" r="${num(r)}" fill="url(#pg-glow)"/>`
  },
}

export const BACKGROUND_PATTERNS = Object.keys(PATTERNS)

/** Background: gradient + optional decorative pattern. */
export function renderBackground({ width = 1920, height = 1080, colors, angle = 135, pattern = 'grid' }) {
  const w = Math.round(Number(width))
  const h = Math.round(Number(height))
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 16 || h < 16) throw new Error('background width and height must be at least 16px')
  if (w > 8192 || h > 8192) throw new Error('background width and height must not exceed 8192px')
  const list = paletteOf(colors)
  const paint = PATTERNS[pattern] ? PATTERNS[pattern] : PATTERNS.grid
  const body = `<defs>${gradientDef('bg-grad', Number(angle) || 0, list[0], list[1])}</defs>`
    + `<rect width="${w}" height="${h}" fill="url(#bg-grad)"/>`
    + paint({ w, h, colors: list })
  const header = headerComment(['template=background', `pattern=${pattern}`, `size=${w}x${h}`])
  return header + svgDocument({ width: w, height: h, body, title: 'Background' })
}

/**
 * OG card: 1200×630 by default. Text uses live SVG `<text>` because an OG card
 * is consumed by browsers and image pipelines that do have fonts; the icon
 * library's path-only rule applies to icons, not to posters.
 */
export function renderOgCard({
  title,
  subtitle,
  site,
  width = 1200,
  height = 630,
  colors,
  pattern = 'glow',
}) {
  const w = Math.round(Number(width))
  const h = Math.round(Number(height))
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 320 || h < 200) throw new Error('og-card width and height are too small')
  const list = paletteOf(colors)
  const body = [
    `<defs>${gradientDef('og-grad', 130, list[0], list[1])}</defs>`,
    `<rect width="${w}" height="${h}" fill="url(#og-grad)"/>`,
    pattern !== 'none' && PATTERNS[pattern] ? PATTERNS[pattern]({ w, h, colors: list }) : '',
    site ? `<text x="64" y="${h - 56}" fill="${esc(withAlpha('#ffffff', 0.72))}" font-family="Inter,'PingFang SC','Microsoft YaHei',sans-serif" font-size="24" letter-spacing="2">${esc(String(site).toUpperCase())}</text>` : '',
    `<text x="64" y="${h / 2 - (subtitle ? 10 : -18)}" fill="#ffffff" font-family="Inter,'PingFang SC','Microsoft YaHei',sans-serif" font-size="64" font-weight="700" letter-spacing="-1">${esc(trimText(title, 34))}</text>`,
    subtitle
      ? `<text x="64" y="${h / 2 + 62}" fill="${esc(withAlpha('#ffffff', 0.8))}" font-family="Inter,'PingFang SC','Microsoft YaHei',sans-serif" font-size="30">${esc(trimText(subtitle, 48))}</text>`
      : '',
    `<rect x="64" y="${h / 2 - 70}" width="72" height="6" rx="3" fill="${esc(withAlpha('#ffffff', 0.9))}"/>`,
  ].join('')
  const header = headerComment(['template=og-card', `size=${w}x${h}`])
  return header + svgDocument({ width: w, height: h, body, title: String(title ?? 'Card') })
}

const trimText = (value, max) => {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Placeholder: labelled box for missing assets and layout drafts. */
export function renderPlaceholder({ text = 'IMAGE', width = 640, height = 360, colors }) {
  const w = Math.round(Number(width))
  const h = Math.round(Number(height))
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 8 || h < 8) throw new Error('placeholder width and height must be at least 8px')
  const list = paletteOf(colors)
  const label = trimText(text || 'IMAGE', 24)
  const fontSize = Math.max(10, Math.min(48, Math.round(Math.min(w, h) / 6)))
  const body = [
    `<rect width="${w}" height="${h}" fill="${esc(list[0])}"/>`,
    `<path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${esc(withAlpha('#ffffff', 0.2))}" stroke-width="2"/>`,
    `<text x="${w / 2}" y="${h / 2 + fontSize / 3}" fill="#ffffff" font-family="Inter,'PingFang SC','Microsoft YaHei',monospace" font-size="${fontSize}" font-weight="600" text-anchor="middle" opacity="0.9">${esc(label)}</text>`,
    `<text x="${w / 2}" y="${h / 2 + fontSize + 18}" fill="${esc(withAlpha('#ffffff', 0.6))}" font-family="Inter,monospace" font-size="${Math.max(10, fontSize / 3)}" text-anchor="middle">${w} × ${h}</text>`,
  ].join('')
  const header = headerComment(['template=placeholder', `size=${w}x${h}`])
  return header + svgDocument({ width: w, height: h, body, title: label })
}
