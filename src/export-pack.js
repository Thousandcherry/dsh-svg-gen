/**
 * Timestamped iconfont export bundle.
 *
 * Builds the font into a throwaway directory, renders recoloured / resized SVG
 * copies of each icon from its stored geometry, and packs everything into a
 * .zip whose name carries the export time. The library's own icon files and
 * manifest are never overwritten — colour and size apply only to the copies
 * inside the archive.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { DEFAULT_OUTPUT_DIR, displayPath, ensureInsideWorkspace, workspacePath } from './fsx.js'
import { exportLibraryFont } from './iconfont.js'
import { loadLibrary } from './library-ops.js'
import { renderIcon } from './icon-style.js'
import { makeZip } from './zip.js'

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
const ALL_STYLES = ['outline', 'filled', 'duotone']

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
}

/**
 * @param {object} input
 * @param {string} input.root workspace root
 * @param {string} input.library library name
 * @param {number} [input.size] exported SVG pixel size (16–512)
 * @param {string} [input.color] hex colour applied to exported SVG copies
 * @param {string[]} [input.styles] which variants to include; defaults to all three
 * @returns {Promise<{zip:string, name:string, directory:string, size:number, color:string, styles:string[], glyphs:number, files:number, bytes:number}>}
 */
export async function buildExportPack({ root, library: name, size, color, styles }) {
  const px = Math.round(Number(size) || 48)
  if (px < 16 || px > 512) throw new Error(`Export size must be between 16 and 512, got ${px}.`)
  const ink = typeof color === 'string' && color.trim() ? color.trim() : '#1A1A1A'
  if (!HEX.test(ink)) throw new Error(`Export colour must be a hex value like #2563EB, got "${ink}".`)
  const wanted = Array.isArray(styles) && styles.length > 0
    ? ALL_STYLES.filter((style) => styles.includes(style))
    : [...ALL_STYLES]
  if (wanted.length === 0) throw new Error('Select at least one style to export: outline, filled or duotone.')

  const base = DEFAULT_OUTPUT_DIR
  const library = await loadLibrary(root, base, name)
  if (library.icons.length === 0) throw new Error(`Library "${name}" has no icons to export.`)

  const id = `${stamp()}-${Math.random().toString(36).slice(2, 6)}`
  const relDir = `${base}/${name}/iconfont/exports/${id}`
  const outDir = workspacePath(root, relDir)
  await ensureInsideWorkspace(root, outDir)
  await mkdir(outDir, { recursive: true })

  // Font build writes into the throwaway directory only; the library's own
  // iconfont folder and manifest unicode map stay untouched.
  const font = await exportLibraryFont({ root, library: name, exportDir: relDir })

  // Render recoloured / resized SVG copies straight from stored geometry so the
  // originals are never modified. The font itself is monochrome, so its colour
  // is controlled by CSS; here colour applies to the packaged SVG previews.
  const tokens = {
    ...library.tokens,
    palette: { ...library.tokens.palette, primary: ink, ink, secondary: ink },
  }
  const entries = []
  for (const file of font.files) {
    const abs = workspacePath(root, file.path)
    const data = await readFile(abs)
    entries.push({ name: `font/${file.path.split('/').pop()}`, data })
  }
  for (const icon of library.icons) {
    if (!icon.geometry?.parts?.length) continue
    for (const style of wanted) {
      if (!icon.styles?.includes(style)) continue
      const svg = renderIcon({ symbol: { parts: icon.geometry.parts }, style, tokens, size: px })
      entries.push({ name: `icons/${icon.id}.${style}.svg`, data: Buffer.from(svg, 'utf8') })
    }
  }

  const archive = makeZip(entries)
  const zipName = `${name}-iconfont-${id}.zip`
  const zipRel = `${base}/${name}/iconfont/exports/${zipName}`
  const zipPath = workspacePath(root, zipRel)
  await ensureInsideWorkspace(root, zipPath)
  await writeFile(zipPath, archive)

  return {
    zip: displayPath(root, zipPath),
    name: zipName,
    directory: displayPath(root, outDir),
    size: px,
    color: ink,
    styles: wanted,
    glyphs: font.glyphs,
    files: entries.length,
    bytes: archive.length,
  }
}
