/**
 * Icon font export.
 *
 * Fonts cannot stroke, so each icon is converted from our outline geometry into
 * an equivalent filled path (`strokeToFill`) and then packed into an SVG font,
 * a TTF and a WOFF, plus the CSS and demo page a web project needs.
 *
 * Unicode code points are stored in the library manifest so a second export
 * keeps the same mapping. Without that, adding one icon would shift every other
 * code point and silently break a page that already shipped.
 */

import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { displayPath, readText, writeText, writeBytes } from './fsx.js'
import { strokeToFill } from './outline.js'
import { renderIcon } from './icon-style.js'
import { loadLibrary, saveLibrary } from './library-ops.js'
import { manifestPath } from './fsx.js'
import { resolveSymbol } from './symbols.js'
import { DEFAULT_OUTPUT_DIR } from './fsx.js'

const require = createRequire(import.meta.url)

/**
 * Load a CommonJS dependency, trying every place it may legitimately live.
 *
 * The plugin runs from the profile's `node_modules` (installed as a bundle) but
 * tests and development runs execute from the package checkout, and a linked
 * bundle resolves dependencies from the profile. Trying both keeps every one of
 * those layouts working without a build step or a bundler.
 */
/**
 * Directories a dependency may be resolved from, most specific first.
 *
 * A linked bundle sits in the profile's `node_modules`, so resolving from the
 * module's own URL already finds profile-installed packages. The extra anchors
 * cover a checkout run from a workspace and a Harness that sets no env vars:
 * walk up from this module to the nearest `node_modules` parent.
 */
function dependencyAnchors() {
  const anchors = [import.meta.url]
  const asFileUrl = (dir) => `file:///${String(dir).replace(/\\/g, '/').replace(/\/$/, '')}/noop.js`
  if (process.env.DSH_PROFILE_DIR) anchors.push(asFileUrl(process.env.DSH_PROFILE_DIR))
  if (process.env.DSH_INSTALL_DIR) anchors.push(asFileUrl(process.env.DSH_INSTALL_DIR))
  // Walk up from this module: `<pkg>/src/iconfont.js` → `<pkg>` → its parent.
  try {
    const here = fileURLToPath(import.meta.url)
    let dir = dirname(here)
    for (let i = 0; i < 6; i += 1) {
      anchors.push(asFileUrl(dir))
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  } catch {
    // import.meta.url is a file URL in Node; nothing to add if it is not.
  }
  return anchors
}

function loadDependency(name) {
  for (const anchor of dependencyAnchors()) {
    try {
      return createRequire(anchor)(name)
    } catch {
      // Try the next anchor.
    }
  }
  // Last resort: the global module paths, which is where an app-bundled
  // Electron install keeps its production dependencies.
  try {
    const globalRequire = createRequire(join(process.cwd(), 'noop.js'))
    return globalRequire(name)
  } catch {
    return undefined
  }
}

/** Font metrics, in font units (1000 upem keeps the maths exact). */
const UNITS_PER_EM = 1000
const ASCENT = 800
const DESCENT = -200
/** Uniform advance width: icons are square, so every glyph is the same width. */
const ADVANCE = 1000
/**
 * How much of the em box one glyph occupies.
 *
 * Icon fonts conventionally fill most of the em so that `font-size: 24px` draws
 * a ~24px icon. The remainder is the optical breathing room a square icon needs
 * next to text.
 */
const GLYPH_FILL_RATIO = 0.92
/** First code point handed out; keeps clear of ASCII and common symbol blocks. */
const FIRST_CODE_POINT = 0xe001
const LAST_CODE_POINT = 0xf8ff

export const FONT_FILES = {
  svg: 'iconfont.svg',
  ttf: 'iconfont.ttf',
  woff: 'iconfont.woff',
  css: 'iconfont.css',
  html: 'demo.html',
  json: 'iconfont.json',
}

const escapeXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const num = (value) => String(Math.round(value * 1000) / 1000)

/** Family name derived from the library, so two libraries never collide. */
export function fontFamilyFor(library) {
  return `svg-gen-${library}`.replace(/[^a-zA-Z0-9-]/g, '-')
}

/**
 * Give every icon a stable code point, assigning new ones in id order.
 *
 * @param {object} library manifest
 * @returns {{unicode: Record<string, number>, changed: boolean}}
 */
export function assignUnicode(library) {
  const existing = library.font?.unicode && typeof library.font.unicode === 'object'
    ? library.font.unicode
    : {}
  const unicode = {}
  let changed = false
  let next = FIRST_CODE_POINT
  // Preserve every code point that is still a valid, unique number.
  for (const icon of library.icons) {
    const raw = existing[icon.id]
    const value = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : Number.NaN
    if (Number.isInteger(value) && value >= FIRST_CODE_POINT && value <= LAST_CODE_POINT) {
      unicode[icon.id] = value
      if (value >= next) next = value + 1
    } else {
      changed = true
    }
  }
  // Hand out the missing ones in a stable order.
  for (const icon of library.icons) {
    if (unicode[icon.id] !== undefined) continue
    while (Object.values(unicode).includes(next)) next += 1
    if (next > LAST_CODE_POINT) throw new Error(`Library has too many icons for a font (limit ${LAST_CODE_POINT - FIRST_CODE_POINT + 1}).`)
    unicode[icon.id] = next
    next += 1
    changed = true
  }
  return { unicode, changed }
}

/**
 * Geometry for one icon, as filled path data in font units.
 *
 * Uses the icon's own outline geometry when it has one (that is what the library
 * looks like), otherwise whatever filled geometry it does have.
 */
function glyphGeometry(icon, library, style) {
  const tokens = library.tokens
  const geometry = symbolGeometry(icon)
  // A font glyph is always the icon's own shape, so both style choices convert
  // the outlined geometry; `sourceStyle` only records which file was the source.
  const fill = strokeToFill({
    paths: geometry.parts,
    glyphs: geometry.glyphs,
    strokeWidth: tokens.strokeWidth,
  })
  return { fill }
}

/**
 * Rebuild a symbol's geometry from the manifest.
 *
 * The manifest stores which symbol an icon came from, and derived icons (a
 * wordmark or a traced reference) store their own path data, so a font export
 * never re-reads the SVG files. A wordmark's placed `glyphs` are preferred over
 * its flat `parts` because each glyph carries its own transform.
 */
function symbolGeometry(icon) {
  const stored = icon.geometry
  const glyphs = Array.isArray(stored?.glyphs) ? stored.glyphs : []
  const parts = Array.isArray(stored?.parts) ? stored.parts : []
  const holes = Array.isArray(stored?.holes) ? stored.holes : []
  if (glyphs.length > 0) return { glyphs }
  if (parts.length > 0) return { parts, holes }
  if (icon.symbol === 'derived' || icon.symbol === 'text') {
    throw new Error(
      `Icon "${icon.id}" was derived from a reference or wordmark and its geometry was not recorded. `
      + 'Regenerate it, or export a library that contains only symbol icons.',
    )
  }
  return resolveSymbol(icon.symbol, icon.variant)
}

/**
 * Convert grid-unit path data into font units, y-flipped and scaled to fill the
 * em box.
 *
 * The glyph authoring area is `grid` units wide, so scaling by `upem / grid`
 * would leave the icon at 100% only if the em equalled the grid. Because it does
 * not, the shape is centred in the em and scaled so the icon's own extent fills
 * `GLYPH_FILL_RATIO` of the em — the same optical size every icon font uses,
 * where a 24px icon renders at roughly 1em.
 *
 * The scale is shared by the whole font (`scale` is computed once from the
 * library's grid), so every glyph keeps one stroke weight; only the centring
 * offset is per glyph, which is what lets a wordmark wider than the grid still
 * sit inside the em box.
 */
function toFontUnits(pathData, { tokens, scale, center }) {
  let index = 0
  return pathData.replace(/(-?\d+(?:\.\d+)?)/g, (match) => {
    const value = Number(match)
    // Coordinates alternate x, y; y is flipped because font space grows upward.
    const transformed = index % 2 === 0
      ? center.x + value * scale
      : UNITS_PER_EM - (center.y + value * scale)
    index += 1
    return num(transformed)
  })
}

/** Bounding box of a path-data string, or undefined when it has no numbers. */
export function pathBounds(pathData) {
  const numbers = String(pathData ?? '').match(/-?\d+(?:\.\d+)?/g)
  if (!numbers) return undefined
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < numbers.length; i += 2) {
    const x = Number(numbers[i])
    const y = Number(numbers[i + 1] ?? numbers[i])
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

/**
 * One scale plus one centring offset per glyph.
 *
 * A wordmark can be wider than the library grid, so the font-wide scale keeps
 * stroke weight consistent while each glyph is centred on its own extent.
 */
export function layoutGlyphs(glyphs, tokens) {
  const widest = glyphs.reduce((max, glyph) => Math.max(max, pathBounds(glyph.grid)?.width ?? 0), 0)
  const tallest = glyphs.reduce((max, glyph) => Math.max(max, pathBounds(glyph.grid)?.height ?? 0), 0)
  const extent = Math.max(tokens.grid, widest, tallest)
  const scale = (UNITS_PER_EM / extent) * GLYPH_FILL_RATIO
  return glyphs.map((glyph) => {
    const bounds = pathBounds(glyph.grid)
    const center = bounds
      ? {
        x: (UNITS_PER_EM - bounds.width * scale) / 2 - bounds.minX * scale,
        y: (UNITS_PER_EM - bounds.height * scale) / 2 - bounds.minY * scale,
      }
      : { x: 0, y: 0 }
    return { ...glyph, scale, center }
  })
}

/** Build the SVG font document. */
export function buildSvgFont({ family, glyphs, ascent = ASCENT, descent = DESCENT, advance = ADVANCE }) {
  const head = [
    '<?xml version="1.0" standalone="no"?>',
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">',
    `<svg xmlns="http://www.w3.org/2000/svg">`,
    '<defs>',
    `  <font id="${escapeXml(family)}" horiz-adv-x="${advance}">`,
    `    <font-face font-family="${escapeXml(family)}" units-per-em="${UNITS_PER_EM}" ascent="${ascent}" descent="${descent}" />`,
    `    <missing-glyph horiz-adv-x="${advance}" />`,
  ].join('\n')
  const body = glyphs.map((glyph) => {
    const name = escapeXml(glyph.name)
    return `    <glyph glyph-name="${name}" unicode="&#x${glyph.codePoint.toString(16)};" horiz-adv-x="${advance}" d="${glyph.d}" />`
  }).join('\n')
  const tail = ['  </font>', '</defs>', '</svg>', ''].join('\n')
  return `${head}\n${body}\n${tail}`
}

/** CSS a project can drop in, using whatever formats the export produced. */
export function buildCss({ family, className = 'iconfont', glyphs }) {
  const classes = glyphs.map((glyph) => [
    `.${className}-${glyph.name}:before { content: "\\${glyph.codePoint.toString(16)}"; }`,
  ].join('\n')).join('\n')
  return [
    '@font-face {',
    `  font-family: "${family}";`,
    `  src: url("./iconfont.woff") format("woff"), url("./iconfont.ttf") format("truetype");`,
    '  font-weight: normal;',
    '  font-style: normal;',
    '  font-display: block;',
    '}',
    '',
    `.${className} {`,
    `  font-family: "${family}" !important;`,
    '  speak: never;',
    '  font-style: normal;',
    '  font-weight: normal;',
    '  font-variant: normal;',
    '  text-transform: none;',
    '  line-height: 1;',
    '  -webkit-font-smoothing: antialiased;',
    '  -moz-osx-font-smoothing: grayscale;',
    '}',
    '',
    classes,
    '',
  ].join('\n')
}

/** A self-contained demo page: real <i> glyphs, so the font is genuinely exercised. */
export function buildDemo({ family, className = 'iconfont', glyphs, libraryName }) {
  const items = glyphs.map((glyph) => `    <li><i class="${className} ${className}-${glyph.name}"></i><span>${escapeXml(glyph.name)}</span><code>\\${glyph.codePoint.toString(16)}</code></li>`).join('\n')
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<title>${escapeXml(libraryName)} · iconfont</title>
<link rel="stylesheet" href="./iconfont.css">
<style>
  body { margin: 0; padding: 32px; font: 13px/1.6 -apple-system, "Segoe UI", sans-serif; color: #111827; background: #fff; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  p { margin: 0 0 24px; color: #6b7280; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px; }
  li { border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px 8px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  i { font-size: 28px; line-height: 1; color: #111827; }
  span { font-size: 11px; color: #374151; }
  code { font-size: 10px; color: #9ca3af; }
</style>
</head>
<body>
  <h1>${escapeXml(libraryName)} · ${glyphs.length} 个图标</h1>
  <p>字体族 <code>${escapeXml(family)}</code>。用法：<code>&lt;i class="${className} ${className}-图标名"&gt;&lt;/i&gt;</code></p>
  <ul>
${items}
  </ul>
</body>
</html>
`
}

/**
 * Export one library as an icon font.
 *
 * Writes into `assets/svg-gen/<library>/iconfont/` and returns the file
 * list. Nothing is written when a glyph cannot be built, so a failed export
 * never leaves a half-written font behind.
 *
 * @param {object} input
 * @param {string} input.root workspace root
 * @param {string} [input.outputDir]
 * @param {string} input.library library name
 * @param {'outline'|'filled'} [input.sourceStyle] which geometry to convert
 * @param {string} [input.className] CSS class prefix
 * @param {string} [input.exportDir] workspace-relative directory to write into,
 *   instead of the library's own iconfont folder (used by timestamped exports).
 */
export async function exportLibraryFont({ root, outputDir, library: name, sourceStyle = 'outline', className = 'iconfont', exportDir }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const library = await loadLibrary(root, base, name)
  if (library.icons.length === 0) {
    throw new Error(`Library "${name}" has no icons yet, so there is nothing to put in a font. Generate at least one icon first.`)
  }

  const { unicode, changed } = assignUnicode(library)
  const family = fontFamilyFor(library.name)

  // Build every glyph before writing anything. Each is converted to grid-space
  // fill geometry first, then laid out on one shared scale.
  const built = library.icons.map((icon) => {
    const fill = glyphGeometry(icon, library, sourceStyle).fill
    if (!fill || fill.length === 0) throw new Error(`Icon "${icon.id}" produced no fillable geometry for the font.`)
    return { name: icon.id, codePoint: unicode[icon.id], grid: fill, svg: icon.files?.[sourceStyle] }
  })
  const glyphs = layoutGlyphs(built, library.tokens).map((glyph) => ({
    name: glyph.name,
    codePoint: glyph.codePoint,
    svg: glyph.svg,
    d: toFontUnits(glyph.grid, { tokens: library.tokens, scale: glyph.scale, center: glyph.center }),
  }))

  const svgFont = buildSvgFont({ family, glyphs })

  // svg2ttf/ttf2woff are CommonJS; load them through require so this module
  // stays ESM without a build step.
  const svg2ttf = loadDependency('svg2ttf')
  if (!svg2ttf) {
    throw new Error('The icon font builder is unavailable: the "svg2ttf" package is not installed for this profile.')
  }
  const ttf2woff = loadDependency('ttf2woff')

  const ttf = Buffer.from(svg2ttf(svgFont, {}).buffer)
  let woff
  if (ttf2woff) {
    try {
      woff = Buffer.from(ttf2woff(new Uint8Array(ttf), {}).buffer)
    } catch {
      // A WOFF failure is not fatal: CSS also lists the TTF.
      woff = undefined
    }
  }

  const css = buildCss({ family, className, glyphs })
  const demo = buildDemo({ family, className, glyphs, libraryName: library.name })
  const manifest = {
    name: library.name,
    family,
    className,
    unitsPerEm: UNITS_PER_EM,
    ascent: ASCENT,
    descent: DESCENT,
    advance: ADVANCE,
    glyphs: glyphs.map((glyph) => ({ name: glyph.name, codePoint: glyph.codePoint, code: `\\${glyph.codePoint.toString(16)}` })),
    formats: { svg: true, ttf: true, woff: Boolean(woff), css: true },
  }

  const dir = exportDir
    ? displayPath(root, resolve(root, exportDir))
    : `${displayPath(root, resolve(root, base))}/${library.name}/iconfont`
  const files = []
  const put = async (fileName, content) => {
    const relative = `${dir}/${fileName}`
    if (typeof content === 'string') await writeText(root, resolve(root, relative), content)
    else await writeBytes(root, resolve(root, relative), content)
    files.push({ path: relative, bytes: typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength })
  }

  await put(FONT_FILES.svg, svgFont)
  await put(FONT_FILES.ttf, ttf)
  if (woff) await put(FONT_FILES.woff, woff)
  await put(FONT_FILES.css, css)
  await put(FONT_FILES.html, demo)
  await put(FONT_FILES.json, `${JSON.stringify(manifest, null, 2)}\n`)

  // Record the mapping so the next export keeps the same code points.
  if (changed || library.font?.family !== family) {
    const next = { ...library, font: { family, unicode, updatedAt: new Date().toISOString() } }
    await saveLibrary(root, manifestPath(root, base, library.name), next)
  }

  return { library: library.name, family, directory: dir, files, glyphs: glyphs.length, woff: Boolean(woff) }
}

export { UNITS_PER_EM, FIRST_CODE_POINT }
