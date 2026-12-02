/**
 * Library operations: create, load, add icons, audit.
 *
 * Every mutation funnels through `addIcons` so the invariants live in one
 * place: an existing library's stored tokens win, a request that would change
 * the visible look is refused with the exact differences, and the manifest
 * records every file that was written.
 */

import { readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  DEFAULT_OUTPUT_DIR,
  assertIconName,
  assertLibraryName,
  containsPath,
  displayPath,
  libraryDir,
  manifestPath,
  readJson,
  readText,
  writeText,
} from './fsx.js'
import { emptyLibrary, readLibrary, upsertIcon, diffTokens } from './library.js'
import { STYLE_NAMES, normalizeTokens } from './tokens.js'
import { renderIcon } from './icon-style.js'
import { resolveSymbol } from './symbols.js'
import { buildContract, validateIconSvg } from './ai-draw.js'

export const DEFAULT_STYLES = ['outline', 'filled', 'duotone']

/**
 * Load a library, creating it when absent and allowed.
 *
 * @param {string} root workspace root
 * @param {string} outputDir workspace-relative base folder
 * @param {string} name library name
 * @param {object} [tokens] tokens used when the library is created
 * @param {boolean} [createIfMissing]
 */
export async function openLibrary(root, outputDir, name, tokens, createIfMissing = true) {
  const libName = assertLibraryName(name)
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const dir = libraryDir(root, base, libName)
  const manifest = manifestPath(root, base, libName)
  const raw = await readJson(root, manifest)
  if (raw === undefined) {
    if (!createIfMissing) {
      throw new Error(`Library "${libName}" does not exist yet. Create it by generating at least one icon into it.`)
    }
    const library = emptyLibrary(libName, tokens)
    await writeText(root, manifest, `${JSON.stringify(library, null, 2)}\n`)
    return { library, created: true, dir, manifest }
  }
  return { library: readLibrary(raw, libName), created: false, dir, manifest }
}

/** Load one library without creating it. */
export async function loadLibrary(root, outputDir, name) {
  return (await openLibrary(root, outputDir, name, undefined, false)).library
}

/** Load every library in the output directory (name-ordered, failures isolated). */
export async function listLibraries(root, outputDir) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const rootDir = libraryDir(root, base, '')
  let names = []
  try {
    names = (await readdir(rootDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^[a-z0-9][a-z0-9._-]*$/.test(entry.name))
      .map((entry) => entry.name)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    return []
  }
  const libraries = []
  for (const name of names) {
    try {
      const library = await loadLibrary(root, base, name)
      libraries.push({
        name: library.name,
        count: library.icons.length,
        tokens: library.tokens,
        variants: library.variants,
        font: library.font,
        // The gallery renders thumbnails straight from this list, so each icon
        // must carry its per-style file paths.
        icons: library.icons.map((icon) => ({
          id: icon.id,
          symbol: icon.symbol,
          variant: icon.variant,
          styles: icon.styles,
          files: icon.files,
        })),
        directory: `${displayPath(root, rootDir)}/${name}`,
      })
    } catch (error) {
      // A broken manifest must not hide the healthy libraries next to it.
      libraries.push({ name, count: 0, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return libraries.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Prepare a library for a write and return its tokens plus the drift verdict.
 *
 * @returns {Promise<{library: object, tokens: object, created: boolean, dir: string, manifest: string}>}
 */
export async function prepareLibrary({ root, outputDir, library, tokens, styles, allowDrift }) {
  const opened = await openLibrary(root, outputDir, library, tokens, true)
  const requested = normalizeTokens(tokens ?? opened.library.tokens)
  if (!opened.created) {
    const differences = diffTokens(opened.library.tokens, requested, styles)
    if (differences.length > 0 && !allowDrift) {
      throw new Error([
        `Library "${library}" already fixes its look, and this request would change ${differences.length} token(s):`,
        ...differences.map((line) => `  - ${line}`),
        'Omit tokens to inherit the library style (recommended), or pass drift=true to restyle the whole library.',
      ].join('\n'))
    }
  }
  return { ...opened, tokens: requested }
}

/**
 * Store one model-drawn icon.
 *
 * The SVG has already passed `validateIconSvg`, so this step only writes the
 * files and records the manifest entry. Every style variant is rendered from
 * the same geometry, which is what keeps the icon consistent with its siblings.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.library
 * @param {string} input.name icon id
 * @param {{parts: string[], holes: string[]}} input.geometry validated geometry
 * @param {string[]} [input.styles]
 * @param {number} [input.size]
 * @param {string} [input.prompt] what the user asked for
 * @param {string} [input.svg] the model's original markup, kept for traceability
 */
export async function addAiIcon({ root, outputDir, library, name, geometry, styles, size = 48, prompt, svg }) {
  const chosenStyles = (Array.isArray(styles) && styles.length > 0 ? styles : DEFAULT_STYLES)
    .filter((style) => STYLE_NAMES.includes(style))
  if (chosenStyles.length === 0) throw new Error(`styles must include at least one of ${STYLE_NAMES.join(', ')}`)

  const opened = await openLibrary(root, outputDir, library, undefined, true)
  const iconName = assertIconName(name)
  const files = {}
  const written = []
  const symbol = { parts: geometry.parts ?? [], holes: geometry.holes ?? [] }

  for (const style of chosenStyles) {
    const rendered = renderIcon({ symbol, style, tokens: opened.library.tokens, size, title: `${iconName} ${style}` })
    const relativeFile = `${displayPath(root, opened.dir)}/${iconName}.${style}.svg`
    await writeText(root, resolve(root, relativeFile), rendered)
    files[style] = relativeFile
    written.push({ path: relativeFile, style })
  }

  let working = upsertIcon(opened.library, {
    id: iconName,
    symbol: 'ai',
    source: 'ai',
    styles: chosenStyles,
    files,
    geometry: symbol,
    ...(prompt ? { prompt: String(prompt).slice(0, 500) } : {}),
    addedAt: new Date().toISOString(),
  })
  working = { ...working, updatedAt: new Date().toISOString() }
  await saveLibrary(root, opened.manifest, working)
  return { library: working, written, directory: displayPath(root, opened.dir) }
}

/**
 * Update a library's style tokens.
 *
 * Symbols can be redrawn locally because their geometry is known. Icons drawn by
 * the model cannot: their shape came from a prompt, so they are marked `stale`
 * and the panel asks for a redraw rather than silently mangling the artwork.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.library
 * @param {object} input.tokens new token values
 * @param {number} [input.size]
 */
export async function updateLibraryTokens({ root, outputDir, library, tokens, size = 48 }) {
  const opened = await openLibrary(root, outputDir, library, undefined, false)
  const next = normalizeTokens({ ...opened.library.tokens, ...tokens })
  const previous = opened.library.tokens
  const changed = Object.keys(next).some((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]))
  if (!changed) {
    return { library: opened.library, changed: false, redrawn: [], stale: [] }
  }

  const redrawn = []
  const stale = []
  const icons = []
  for (const icon of opened.library.icons) {
    const isSymbol = icon.symbol !== 'ai' && icon.symbol !== 'derived'
    const geometry = icon.geometry ?? (isSymbol ? symbolGeometryOf(icon) : undefined)
    if (isSymbol && geometry) {
      // A symbol's shape is known, so re-render it under the new tokens.
      const files = { ...icon.files }
      for (const style of icon.styles) {
        if (!STYLE_NAMES.includes(style)) continue
        const rendered = renderIcon({ symbol: geometry, style, tokens: next, size, title: `${icon.id} ${style}` })
        const relativeFile = `${displayPath(root, opened.dir)}/${icon.id}.${style}.svg`
        await writeText(root, resolve(root, relativeFile), rendered)
        files[style] = relativeFile
      }
      icons.push({ ...icon, files, stale: false })
      redrawn.push(icon.id)
    } else {
      // Model-drawn artwork keeps its shape; flag it so the user can redraw.
      icons.push({ ...icon, stale: true })
      stale.push(icon.id)
    }
  }

  const working = { ...opened.library, tokens: next, icons, updatedAt: new Date().toISOString() }
  await saveLibrary(root, opened.manifest, working)
  return { library: working, changed: true, redrawn, stale }
}

/** Resolve a stored symbol id back to its geometry, tolerating unknown ids. */
function symbolGeometryOf(icon) {
  try {
    const symbol = resolveSymbol(icon.symbol, icon.variant)
    return { parts: symbol.parts ?? [], holes: symbol.holes ?? [] }
  } catch {
    return undefined
  }
}

/**
 * Override one icon's palette entries only.
 *
 * Per the chosen scope, a single icon may retune colour but not geometry: letting
 * one icon change its stroke or grid would break the set's uniformity.
 */
export async function updateIconPalette({ root, outputDir, library, name, palette, size = 48 }) {
  const opened = await openLibrary(root, outputDir, library, undefined, false)
  const iconName = assertIconName(name)
  const icon = opened.library.icons.find((entry) => entry.id === iconName)
  if (!icon) throw new Error(`Icon "${iconName}" is not in library "${library}".`)
  const merged = { ...opened.library.tokens.palette, ...(palette ?? {}) }
  const tokens = normalizeTokens({ ...opened.library.tokens, palette: merged })

  const geometry = icon.geometry ?? symbolGeometryOf(icon)
  if (!geometry) throw new Error(`Icon "${iconName}" has no geometry to re-render.`)

  const files = { ...icon.files }
  for (const style of icon.styles) {
    if (!STYLE_NAMES.includes(style)) continue
    const rendered = renderIcon({ symbol: geometry, style, tokens, size, title: `${iconName} ${style}` })
    const relativeFile = `${displayPath(root, opened.dir)}/${iconName}.${style}.svg`
    await writeText(root, resolve(root, relativeFile), rendered)
    files[style] = relativeFile
  }
  const items = opened.library.icons.map((entry) => (entry.id === iconName
    ? { ...entry, files, palette: merged, stale: false }
    : entry))
  const working = { ...opened.library, icons: items, updatedAt: new Date().toISOString() }
  await saveLibrary(root, opened.manifest, working)
  return { library: working, icon: iconName, palette: merged }
}

/**
 * Build the AI drawing contract for one library.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.library
 * @param {string} [input.prompt]
 */
export async function beginAiDraw({ root, outputDir, library, prompt }) {
  const opened = await openLibrary(root, outputDir, library, undefined, true)
  return { library: opened.library, contract: buildContract({ library: opened.library, prompt }) }
}

/**
 * Validate and store the SVG a model drew.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.library
 * @param {string} input.name
 * @param {string} input.svg
 * @param {string[]} [input.styles]
 * @param {number} [input.size]
 * @param {string} [input.prompt]
 */
export async function commitAiDraw({ root, outputDir, library, name, svg, styles, size = 48, prompt }) {
  const opened = await openLibrary(root, outputDir, library, undefined, false)
  const result = validateIconSvg({ svg, tokens: opened.library.tokens })
  if (!result.ok) {
    const detail = [
      'The icon does not meet the library contract yet:',
      ...result.errors.map((line) => `  - ${line}`),
      '',
      'Fix every item above and call commit again with the corrected <svg>.',
    ].join('\n')
    const error = new Error(detail)
    error.validation = result
    throw error
  }
  const staged = await stageAiIcon({
    root,
    outputDir,
    library,
    name: assertIconName(name),
    geometry: result.geometry,
    styles,
    size,
    prompt,
    svg,
  })
  return { ...staged, warnings: result.warnings }
}

/* --------------------------------------------------------------------------
 * Pending icons: a commit is staged for review, never added to the library
 * automatically. The panel shows the three style previews and the user decides
 * whether to add the icon to the library or discard it.
 * ------------------------------------------------------------------------ */

function pendingPaths(root, outputDir, library) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const dir = libraryDir(root, base, assertLibraryName(library))
  const pendingDir = resolve(dir, 'pending')
  return { dir, pendingDir, index: resolve(pendingDir, 'index.json') }
}

async function readPending(root, outputDir, library) {
  const { index } = pendingPaths(root, outputDir, library)
  const raw = await readJson(root, index)
  return Array.isArray(raw) ? raw : []
}

async function writePending(root, outputDir, library, list) {
  const { index } = pendingPaths(root, outputDir, library)
  await writeText(root, index, `${JSON.stringify(list, null, 2)}\n`)
}

/** Validate and render a model-drawn icon into the staging area (not the library). */
export async function stageAiIcon({ root, outputDir, library, name, geometry, styles, size = 48, prompt, svg }) {
  const chosenStyles = (Array.isArray(styles) && styles.length > 0 ? styles : DEFAULT_STYLES)
    .filter((style) => STYLE_NAMES.includes(style))
  if (chosenStyles.length === 0) throw new Error(`styles must include at least one of ${STYLE_NAMES.join(', ')}`)
  const opened = await openLibrary(root, outputDir, library, undefined, false)
  const { dir, pendingDir } = pendingPaths(root, outputDir, library)
  const display = displayPath(root, dir)
  const symbol = { parts: geometry.parts ?? [], holes: geometry.holes ?? [] }

  const files = {}
  const written = []
  for (const style of chosenStyles) {
    const rendered = renderIcon({ symbol, style, tokens: opened.library.tokens, size, title: `${name} ${style}` })
    const relative = `${display}/pending/${name}.${style}.svg`
    await writeText(root, resolve(root, relative), rendered)
    files[style] = relative
    written.push({ path: relative, style })
  }
  const list = await readPending(root, outputDir, library)
  const entry = {
    id: name,
    prompt: prompt ? String(prompt).slice(0, 500) : undefined,
    geometry: symbol,
    styles: chosenStyles,
    files,
    svg: svg ? String(svg).slice(0, 4000) : undefined,
    stagedAt: new Date().toISOString(),
  }
  const next = list.filter((item) => item.id !== name).concat(entry)
  await writePending(root, outputDir, library, next)
  // `library` is the full manifest here, matching addAiIcon's return shape —
  // tool-ai.js reads result.library.tokens for its summary.
  return { library: opened.library, pending: entry, written, directory: `${display}/pending` }
}

/** List icons currently staged for the user's decision. */
export async function listPendingIcons({ root, outputDir, library }) {
  return readPending(root, outputDir, library)
}

function pendingFilePaths(entry) {
  return Object.values(entry?.files ?? {}).filter((value) => typeof value === 'string')
}

/** Add a staged icon to the library and clear its staging files. */
export async function acceptPendingIcon({ root, outputDir, library, name, size = 48 }) {
  const opened = await openLibrary(root, outputDir, library, undefined, false)
  const list = await readPending(root, outputDir, library)
  const entry = list.find((item) => item.id === name)
  if (!entry) throw new Error(`Pending icon "${name}" was not found in library "${library}".`)
  const stored = await addAiIcon({
    root,
    outputDir,
    library,
    name,
    geometry: entry.geometry,
    styles: entry.styles,
    size,
    prompt: entry.prompt,
    svg: entry.svg,
  })
  const { pendingDir } = pendingPaths(root, outputDir, library)
  for (const relative of pendingFilePaths(entry)) {
    const target = resolve(root, relative)
    if (containsPath(pendingDir, target)) await rm(target, { force: true })
  }
  await writePending(root, outputDir, library, list.filter((item) => item.id !== name))
  return stored
}

/** Discard a staged icon without adding it to the library. */
export async function discardPendingIcon({ root, outputDir, library, name }) {
  const list = await readPending(root, outputDir, library)
  const entry = list.find((item) => item.id === name)
  if (!entry) throw new Error(`Pending icon "${name}" was not found in library "${library}".`)
  const { pendingDir } = pendingPaths(root, outputDir, library)
  for (const relative of pendingFilePaths(entry)) {
    const target = resolve(root, relative)
    if (containsPath(pendingDir, target)) await rm(target, { force: true })
  }
  await writePending(root, outputDir, library, list.filter((item) => item.id !== name))
  return { library: assertLibraryName(library), discarded: name }
}

/** Write one library manifest. */
export async function saveLibrary(root, manifest, library) {
  await writeText(root, manifest, `${JSON.stringify(library, null, 2)}\n`)
}

/**
 * Add registry symbols to a library and write their files.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.library
 * @param {Array<{symbol:string,variant?:string,name?:string}>} input.icons
 * @param {string[]} [input.styles]
 * @param {object} [input.tokens]
 * @param {number} [input.size]
 * @param {boolean} [input.allowDrift]
 */
export async function addIcons({ root, outputDir, library, icons, styles, tokens, size = 48, allowDrift = false }) {
  const chosenStyles = (Array.isArray(styles) && styles.length > 0 ? styles : DEFAULT_STYLES)
    .filter((style) => STYLE_NAMES.includes(style))
  if (chosenStyles.length === 0) throw new Error(`styles must include at least one of ${STYLE_NAMES.join(', ')}`)
  const prepared = await prepareLibrary({ root, outputDir, library, tokens, styles: chosenStyles, allowDrift })
  let working = { ...prepared.library, tokens: prepared.tokens }
  const written = []
  const variants = new Set(working.variants)
  for (const entry of icons) {
    const symbolId = String(entry?.symbol ?? '').trim()
    if (symbolId.length === 0) {
      throw new Error('each icon needs a symbol id; call svg_gen with action=library to list the symbol catalog')
    }
    const symbol = resolveSymbol(symbolId, entry.variant)
    if (entry.variant) variants.add(entry.variant)
    const iconName = assertIconName(entry.name ?? (entry.variant ? `${symbolId}-${entry.variant}` : symbolId))
    const files = {}
    for (const style of chosenStyles) {
      const svg = renderIcon({ symbol, style, tokens: working.tokens, size, title: `${iconName} ${style}` })
      const relativeFile = `${displayPath(root, prepared.dir)}/${iconName}.${style}.svg`
      await writeText(root, resolve(root, relativeFile), svg)
      files[style] = relativeFile
      written.push({ path: relativeFile, style, symbol: symbolId })
    }
    working = upsertIcon(working, {
      id: iconName,
      symbol: symbolId,
      variant: entry.variant,
      styles: chosenStyles,
      files,
      addedAt: new Date().toISOString(),
    })
  }
  working = { ...working, variants: [...variants].sort(), updatedAt: new Date().toISOString() }
  await saveLibrary(root, prepared.manifest, working)
  return {
    library: working,
    created: prepared.created,
    written,
    manifest: displayPath(root, prepared.manifest),
    directory: displayPath(root, prepared.dir),
  }
}

/**
 * Add one derived icon (wordmark or reference-derived geometry).
 *
 * @param {object} input
 * @param {object} input.symbol geometry for the renderer
 */
export async function addDerivedIcon({ root, outputDir, library, symbol, name, styles, tokens, size = 48, allowDrift = false }) {
  const chosenStyles = (Array.isArray(styles) && styles.length > 0 ? styles : DEFAULT_STYLES)
    .filter((style) => STYLE_NAMES.includes(style))
  const prepared = await prepareLibrary({ root, outputDir, library, tokens, styles: chosenStyles, allowDrift })
  const iconName = assertIconName(name)
  const files = {}
  const written = []
  for (const style of chosenStyles) {
    const svg = renderIcon({ symbol, style, tokens: prepared.tokens, size, title: `${iconName} ${style}` })
    const relativeFile = `${displayPath(root, prepared.dir)}/${iconName}.${style}.svg`
    await writeText(root, resolve(root, relativeFile), svg)
    files[style] = relativeFile
    written.push({ path: relativeFile, style, symbol: iconName })
  }
  let working = { ...prepared.library, tokens: prepared.tokens }
  working = upsertIcon(working, {
    id: iconName,
    symbol: 'derived',
    styles: chosenStyles,
    files,
    // Keep the geometry so a later font export needs no re-generation. A
    // wordmark keeps its placed glyphs, which carry their own transforms.
    geometry: {
      parts: symbol.parts ?? [],
      holes: symbol.holes ?? [],
      ...(symbol.glyphs ? { glyphs: symbol.glyphs } : {}),
    },
    addedAt: new Date().toISOString(),
  })
  working = { ...working, updatedAt: new Date().toISOString() }
  await saveLibrary(root, prepared.manifest, working)
  return { library: working, written, directory: displayPath(root, prepared.dir), created: prepared.created }
}

/**
 * Audit a library for visual consistency.
 *
 * Beyond the manifest, each file's header comment is compared with the library
 * tokens, so a file edited by hand or generated before a restyle is caught.
 */
export async function auditLibrary(root, outputDir, name) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const { library, dir } = await openLibrary(root, base, name, undefined, false)
  const issues = []
  const tokens = library.tokens
  const expectedPalette = `${tokens.palette.primary}/${tokens.palette.secondary}`
  for (const icon of library.icons) {
    if (icon.styles.length === 0) issues.push({ icon: icon.id, problem: 'no styles recorded' })
    for (const style of icon.styles) {
      const file = icon.files[style]
      if (!file) {
        issues.push({ icon: icon.id, problem: `missing ${style} file entry in the manifest` })
        continue
      }
      const svg = await readText(root, resolve(root, file))
      if (svg === undefined) {
        issues.push({ icon: icon.id, problem: `${style} file is missing: ${file}` })
        continue
      }
      const header = svg.split('\n', 1)[0] ?? ''
      const styleMatch = /style=([a-z]+)/.exec(header)
      if (!header.startsWith('<!--') || !styleMatch || styleMatch[1] !== style) {
        issues.push({ icon: icon.id, problem: `${style} file has an unexpected header (hand-edited or from another tool)` })
        continue
      }
      const strokeMatch = /stroke=([0-9.]+)/.exec(header)
      if (strokeMatch && Number(strokeMatch[1]) !== tokens.strokeWidth) {
        issues.push({ icon: icon.id, problem: `${style} stroke ${strokeMatch[1]} differs from the library's ${tokens.strokeWidth}` })
      }
      const paletteMatch = /palette=([^ |]+)/.exec(header)
      if (paletteMatch && paletteMatch[1] !== expectedPalette) {
        issues.push({ icon: icon.id, problem: `${style} palette ${paletteMatch[1]} differs from the library's ${expectedPalette}` })
      }
      const radiusMatch = /radius=([0-9.]+)/.exec(header)
      if (radiusMatch && Number(radiusMatch[1]) !== tokens.radius) {
        issues.push({ icon: icon.id, problem: `${style} corner radius ${radiusMatch[1]} differs from the library's ${tokens.radius}` })
      }
    }
  }
  const ids = library.icons.map((icon) => icon.id)
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index)
  if (duplicates.length > 0) issues.push({ icon: [...new Set(duplicates)].join(', '), problem: 'duplicate icon ids' })
  return { library, directory: displayPath(root, dir), issues, consistent: issues.length === 0 }
}

