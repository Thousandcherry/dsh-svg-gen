/**
 * Text 鈫?SVG paths.
 *
 * Live SVG text depends on the viewer having the font, so a generated icon
 * would change shape on someone else's machine. Every glyph is therefore drawn
 * as geometry on the same 24-unit grid as the symbols, which also forces
 * letterforms to follow the library's stroke, cap and baseline.
 *
 * Coverage is deliberately small: uppercase A鈥揨, digits and a handful of
 * marks. Anything else is rejected with a hint, never silently dropped.
 */

const S = 3.2 // default advance per glyph, in grid units
const H = 14 // glyph height (cap height)
const W = 12 // glyph width
const X0 = 6 // left edge of one glyph
const Y0 = 5 // top edge (baseline at Y0 + H)

const seg = (x1, y1, x2, y2) => `M${x1} ${y1}L${x2} ${y2}`
const box = (x1, y1, x2, y2) => `M${x1} ${y1}H${x2}V${y2}H${x1}Z`

/** Glyph table. Keys are the only accepted characters. */
export const GLYPHS = {
  A: [seg(X0, Y0 + H, X0 + W / 2, Y0), seg(X0 + W / 2, Y0, X0 + W, Y0 + H), seg(X0 + 2.5, Y0 + H - 4.5, X0 + W - 2.5, Y0 + H - 4.5)],
  B: [`M${X0} ${Y0 + H}V${Y0}h${W - 3}a${3} ${3} 0 0 1 0 ${H / 2}h${-W + 3}`, `M${X0} ${Y0 + H / 2}h${W - 2.5}a${3.5} ${3.5} 0 0 1 0 ${H / 2}h${-W + 2.5}`],
  C: [`M${X0 + W} ${Y0 + 3}a${8} ${8} 0 0 0 -${W} ${H / 2 - 3}a${8} ${8} 0 0 0 ${W} ${H / 2 - 3}`],
  D: [`M${X0} ${Y0}h${4.5}a${6} ${6} 0 0 1 0 ${H}h${-4.5}z`],
  E: [`M${X0 + W} ${Y0}H${X0}V${Y0 + H}H${X0 + W}`, seg(X0, Y0 + H / 2, X0 + W - 2, Y0 + H / 2)],
  F: [`M${X0 + W} ${Y0}H${X0}V${Y0 + H}`, seg(X0, Y0 + H / 2 - 1, X0 + W - 2.5, Y0 + H / 2 - 1)],
  G: [`M${X0 + W} ${Y0 + 3}a${8} ${8} 0 0 0 -${W} ${H / 2 - 3}v${H / 2}h${W * 0.6}`],
  H: [seg(X0, Y0, X0, Y0 + H), seg(X0 + W, Y0, X0 + W, Y0 + H), seg(X0, Y0 + H / 2, X0 + W, Y0 + H / 2)],
  I: [seg(X0 + W / 2, Y0, X0 + W / 2, Y0 + H)],
  J: [`M${X0 + W} ${Y0}v${H - 3}a${4} ${4} 0 0 1 -${W} 0`],
  K: [seg(X0, Y0, X0, Y0 + H), seg(X0, Y0 + H / 2 + 1, X0 + W, Y0), seg(X0 + 2.5, Y0 + H / 2 - 1, X0 + W, Y0 + H)],
  L: [`M${X0} ${Y0}V${Y0 + H}H${X0 + W}`],
  M: [seg(X0, Y0 + H, X0, Y0), seg(X0, Y0, X0 + W / 2, Y0 + H * 0.65), seg(X0 + W / 2, Y0 + H * 0.65, X0 + W, Y0), seg(X0 + W, Y0, X0 + W, Y0 + H)],
  N: [seg(X0, Y0 + H, X0, Y0), seg(X0, Y0, X0 + W, Y0 + H), seg(X0 + W, Y0 + H, X0 + W, Y0)],
  O: [`M${X0} ${Y0 + 4}a${6} ${6} 0 0 1 ${W} 0v${H - 8}a${6} ${6} 0 0 1 -${W} 0z`],
  P: [`M${X0} ${Y0 + H}V${Y0}h${W - 3}a${3.5} ${3.5} 0 0 1 0 ${H * 0.55}h${-W + 3}`],
  Q: [`M${X0} ${Y0 + 4}a${6} ${6} 0 0 1 ${W} 0v${H - 8}a${6} ${6} 0 0 1 -${W} 0z`, seg(X0 + W * 0.55, Y0 + H - 3.5, X0 + W, Y0 + H)],
  R: [`M${X0} ${Y0 + H}V${Y0}h${W - 3}a${3.5} ${3.5} 0 0 1 0 ${H * 0.55}h${-W + 3}`, seg(X0 + W * 0.4, Y0 + H * 0.55, X0 + W, Y0 + H)],
  S: [`M${X0 + W} ${Y0 + 2.5}a${7} ${7} 0 0 0 -${W} ${H / 2 - 2.5}a${7} ${7} 0 0 1 ${W} ${H / 2 - 2.5}`, `M${X0} ${Y0 + H - 2.5}a${7} ${7} 0 0 0 ${W} 0`],
  T: [seg(X0, Y0, X0 + W, Y0), seg(X0 + W / 2, Y0, X0 + W / 2, Y0 + H)],
  U: [`M${X0} ${Y0}v${H - 5}a${6} ${6} 0 0 1 ${W} 0v${-H + 5}`],
  V: [seg(X0, Y0, X0 + W / 2, Y0 + H), seg(X0 + W / 2, Y0 + H, X0 + W, Y0)],
  W: [
    seg(X0, Y0, X0 + W * 0.2, Y0 + H),
    seg(X0 + W * 0.2, Y0 + H, X0 + W / 2, Y0 + H * 0.35),
    seg(X0 + W / 2, Y0 + H * 0.35, X0 + W * 0.8, Y0 + H),
    seg(X0 + W * 0.8, Y0 + H, X0 + W, Y0),
  ],
  X: [seg(X0, Y0, X0 + W, Y0 + H), seg(X0 + W, Y0, X0, Y0 + H)],
  Y: [seg(X0, Y0, X0 + W / 2, Y0 + H / 2), seg(X0 + W, Y0, X0 + W / 2, Y0 + H / 2), seg(X0 + W / 2, Y0 + H / 2, X0 + W / 2, Y0 + H)],
  Z: [`M${X0} ${Y0}H${X0 + W}L${X0} ${Y0 + H}H${X0 + W}`],
  0: [`M${X0} ${Y0 + 4}a${6} ${6} 0 0 1 ${W} 0v${H - 8}a${6} ${6} 0 0 1 -${W} 0z`, seg(X0 + 1.5, Y0 + H - 2, X0 + W - 1.5, Y0 + 2)],
  1: [seg(X0 + W / 2, Y0, X0 + W / 2, Y0 + H), seg(X0 + W / 2, Y0, X0 + 2, Y0 + 2.5)],
  2: [`M${X0} ${Y0 + 3}a${6} ${6} 0 0 1 ${W} ${H * 0.4}a${8} ${8} 0 0 1 -${W} ${H * 0.6}h${W}`],
  3: [`M${X0} ${Y0 + 2.5}a${6} ${6} 0 0 1 ${W} 0v${H / 2 - 5}`, `M${X0} ${Y0 + H - 2.5}a${6} ${6} 0 0 0 ${W} 0v${-H / 2 + 5}`],
  4: [`M${X0 + W * 0.75} ${Y0 + H}V${Y0}L${X0} ${Y0 + H * 0.65}h${W}`],
  5: [`M${X0 + W} ${Y0}H${X0 + 2}v${H / 2 - 2}a${4} ${4} 0 0 1 ${W - 2} 0v${H / 2 - 4}a${4} ${4} 0 0 1 -${W - 2} 0`],
  6: [`M${X0 + W} ${Y0 + 2.5}a${6} ${6} 0 0 0 -${W} 0v${H - 5}a${6} ${6} 0 0 0 ${W} 0v${-H / 2}a${6} ${6} 0 0 0 -${W} 0`],
  7: [`M${X0} ${Y0}h${W}l${-W * 0.7} ${H}`],
  8: [`M${X0 + W / 2} ${Y0 + H / 2}a${W * 0.45} ${H * 0.25} 0 1 0 0.01 0`, `M${X0 + W / 2} ${Y0 + H / 2}a${W * 0.45} ${H * 0.25} 0 1 0 0.01 0`],
  9: [`M${X0 + W} ${Y0 + 2.5}a${6} ${6} 0 0 0 -${W} 0v${H / 2 - 2}a${6} ${6} 0 0 0 ${W} 0z`, seg(X0 + W, Y0 + H / 2 - 2, X0 + W, Y0 + H - 2)],
  '-': [seg(X0 + 2, Y0 + H / 2, X0 + W - 2, Y0 + H / 2)],
  '.': [seg(X0 + W / 2, Y0 + H - 0.6, X0 + W / 2, Y0 + H)],
  '+': [seg(X0 + 2, Y0 + H / 2, X0 + W - 2, Y0 + H / 2), seg(X0 + W / 2, Y0 + H / 2 - 4, X0 + W / 2, Y0 + H / 2 + 4)],
  '/': [seg(X0 + W, Y0, X0, Y0 + H)],
  '_': [seg(X0, Y0 + H, X0 + W, Y0 + H)],
  '#': [seg(X0 + 3, Y0 + 1, X0 + 1.5, Y0 + H - 1), seg(X0 + W - 1, Y0 + 1, X0 + W - 2.5, Y0 + H - 1), seg(X0, Y0 + 4, X0 + W, Y0 + 4), seg(X0, Y0 + H - 4, X0 + W, Y0 + H - 4)],
  '<': [`M${X0 + W} ${Y0 + 2}L${X0} ${Y0 + H / 2}l${W} ${H / 2 - 2}`],
  '>': [`M${X0} ${Y0 + 2}L${X0 + W} ${Y0 + H / 2}l${-W} ${H / 2 - 2}`],
  '=': [seg(X0, Y0 + H / 2 - 2.5, X0 + W, Y0 + H / 2 - 2.5), seg(X0, Y0 + H / 2 + 2.5, X0 + W, Y0 + H / 2 + 2.5)],
  '[': [`M${X0 + W - 2} ${Y0}H${X0 + 2}v${H}`, seg(X0 + W - 2, Y0 + H, X0 + 2, Y0 + H)],
  ']': [`M${X0 + 2} ${Y0}H${X0 + W - 2}v${H}`, seg(X0 + 2, Y0 + H, X0 + W - 2, Y0 + H)],
  '{': [`M${X0 + W - 1} ${Y0}H${X0 + W / 2 + 1}a${2} ${2} 0 0 0 -${2} ${2}v${H / 2 - 3}a${2} ${2} 0 0 1 -${2} ${2}`, `M${X0 + W - 1} ${Y0 + H}H${X0 + W / 2 + 1}a${2} ${2} 0 0 1 -${2} ${-2}v${-H / 2 + 3}a${2} ${2} 0 0 0 -${2} ${-2}`],
  '}': [`M${X0 + 1} ${Y0}h${W / 2 - 1}a${2} ${2} 0 0 1 ${2} ${2}v${H / 2 - 3}a${2} ${2} 0 0 0 ${2} ${2}`, `M${X0 + 1} ${Y0 + H}h${W / 2 - 1}a${2} ${2} 0 0 0 ${2} ${-2}v${-H / 2 + 3}a${2} ${2} 0 0 1 ${2} ${-2}`],
  ':': [seg(X0 + W / 2, Y0 + 3.6, X0 + W / 2, Y0 + 4), seg(X0 + W / 2, Y0 + H - 0.6, X0 + W / 2, Y0 + H)],
  '(': [`M${X0 + W - 2} ${Y0}a${8} ${8} 0 0 0 0 ${H}`],
  ')': [`M${X0 + 2} ${Y0}a${8} ${8} 0 0 1 0 ${H}`],
}

export const SUPPORTED_TEXT = Object.keys(GLYPHS).join('')

/** Advance of one rendered text string in grid units. */
export function textAdvance(text) {
  return text.length * (W + 1) - 1
}

/**
 * Wrap one glyph's absolute path commands in a transform.
 *
 * The glyph table is authored in a fixed box, so scaling and offsetting it is a
 * pure matrix operation: instead of rewriting every coordinate (and risking a
 * malformed path), each glyph becomes its own `<path>` inside a group.
 */
export function glyphTransform(scale, dx, dy) {
  return `translate(${round(dx)} ${round(dy)}) scale(${round(scale)})`
}

/**
 * Convert text into path geometry centred on the 24-unit grid.
 *
 * @param {string} input characters to draw
 * @returns {{parts: string[], glyphs: Array<{parts: string[], transform: string}>, advance: number}}
 */
export function textToParts(input) {
  const text = String(input ?? '')
  if (text.length === 0) throw new Error('text must not be empty')
  if (text.length > 8) throw new Error(`text "${text}" is too long for an icon (max 8 characters)`)
  const unsupported = [...new Set([...text].filter((ch) => !Object.hasOwn(GLYPHS, ch)))]
  if (unsupported.length > 0) {
    throw new Error(
      `Characters ${unsupported.map((ch) => JSON.stringify(ch)).join(', ')} have no built-in glyph. Supported: ${SUPPORTED_TEXT}`,
    )
  }
  const advance = textAdvance(text)
  const scale = advance > 18 ? 18 / advance : 1
  const offsetX = (24 - advance * scale) / 2
  const offsetY = (24 - H * scale) / 2
  const glyphs = [...text].map((ch, index) => ({
    parts: GLYPHS[ch],
    transform: glyphTransform(scale, offsetX + index * (W + 1) * scale, offsetY),
  }))
  return { parts: glyphs.flatMap((glyph) => glyph.parts), glyphs, advance }
}

const round = (value) => String(Math.round(value * 100) / 100)

