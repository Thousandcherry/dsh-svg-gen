/**
 * Library-level actions shared by the panel routes and the agent tool.
 *
 * Both callers run the same functions, so a button in the panel and a tool call
 * cannot drift apart in behaviour or error messages.
 */

import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  DEFAULT_OUTPUT_DIR,
  assertIconName,
  assertLibraryName,
  containsPath,
  displayPath,
  libraryDir,
  manifestPath,
  readText,
  removeDirectory,
  removeFile,
  renameDirectory,
  writeText,
} from './fsx.js'
import { emptyLibrary, readLibrary, diffTokens } from './library.js'
import { normalizeTokens } from './tokens.js'
import { openLibrary, saveLibrary } from './library-ops.js'

/**
 * Create an empty library.
 *
 * A library is just a folder with a manifest, so "already exists" is decided by
 * the manifest, not by the directory (an empty folder is not a library yet).
 *
 * @param {object} input
 * @param {string} input.root workspace root
 * @param {string} [input.outputDir]
 * @param {string} input.name library name
 * @param {object} [input.tokens] optional starting style; defaults apply otherwise
 */
export async function createLibrary({ root, outputDir, name, tokens }) {
  const library = assertLibraryName(name)
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const manifest = manifestPath(root, base, library)
  const existing = await readText(root, manifest)
  if (existing !== undefined) {
    throw new Error(`Library "${library}" already exists. Pick another name, or copy into it after deleting it.`)
  }
  const record = emptyLibrary(library, normalizeTokens(tokens ?? {}))
  await writeText(root, manifest, `${JSON.stringify(record, null, 2)}\n`)
  return {
    library: record,
    directory: displayPath(root, libraryDir(root, base, library)),
    manifest: displayPath(root, manifest),
  }
}

/**
 * Copy a library into a new one, keeping its tokens and every icon file.
 *
 * The token record is copied as data rather than re-normalized from defaults, so
 * the copy is visually identical to the source no matter what the source holds.
 * Icon file names are kept, so a copied library's paths only differ by folder.
 *
 * @param {object} input
 * @param {string} input.root
 * @param {string} [input.outputDir]
 * @param {string} input.from source library name
 * @param {string} input.to target library name
 */
export async function copyLibrary({ root, outputDir, from, to }) {
  const source = assertLibraryName(from)
  const target = assertLibraryName(to)
  if (source === target) throw new Error('Source and target are the same library; pick a different name for the copy.')
  const base = outputDir ?? DEFAULT_OUTPUT_DIR

  const sourceManifest = manifestPath(root, base, source)
  const sourceText = await readText(root, sourceManifest)
  if (sourceText === undefined) throw new Error(`Library "${source}" does not exist.`)
  const library = readLibrary(JSON.parse(sourceText), source)

  const targetManifest = manifestPath(root, base, target)
  if ((await readText(root, targetManifest)) !== undefined) {
    throw new Error(`Library "${target}" already exists. Pick another name for the copy.`)
  }

  const sourceDir = displayPath(root, libraryDir(root, base, source))
  const targetDir = displayPath(root, libraryDir(root, base, target))

  // Copy every icon file the manifest points at, then rewrite its path.
  const icons = []
  for (const icon of library.icons) {
    const files = {}
    for (const [style, relative] of Object.entries(icon.files ?? {})) {
      if (typeof relative !== 'string') continue
      const fileName = relative.slice(relative.lastIndexOf('/') + 1)
      const content = await readText(root, resolve(root, relative))
      if (content === undefined) continue
      const nextRelative = `${targetDir}/${fileName}`
      await writeText(root, resolve(root, nextRelative), content)
      files[style] = nextRelative
    }
    icons.push({ ...icon, files })
  }

  const copy = {
    ...library,
    name: target,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    icons,
    // Code points belong to the font the source exported; a copy starts fresh so
    // its own font can be built without inheriting a stale mapping.
    font: undefined,
  }
  await saveLibrary(root, targetManifest, copy)
  return {
    library: copy,
    from: sourceDir,
    directory: targetDir,
    copied: icons.length,
  }
}

/**
 * Report how a library differs from a candidate token set.
 *
 * Used by the panel to warn before a restyle, so the message matches what the
 * tool would refuse.
 */
export async function describeDrift({ root, outputDir, name, tokens }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const { library } = await openLibrary(root, base, name, undefined, false)
  return diffTokens(library.tokens, normalizeTokens(tokens ?? {}), ['outline', 'filled', 'duotone', 'solid'])
}

/** List the files inside one library folder (used by the panel's export summary). */
export async function listLibraryFiles({ root, outputDir, name, subdir }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const dir = resolve(root, displayPath(root, libraryDir(root, base, assertLibraryName(name))), subdir ?? '')
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort()
}

/**
 * Delete one icon from a library: every style file plus its manifest entry.
 *
 * Only files the manifest points at are removed, and each path is re-checked
 * against the workspace before deletion, so a hand-edited manifest cannot turn
 * a delete into a path traversal.
 */
export async function deleteIcon({ root, outputDir, library, name }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const libName = assertLibraryName(library)
  const iconName = assertIconName(name)
  const opened = await openLibrary(root, base, libName, undefined, false)
  const icon = opened.library.icons.find((entry) => entry.id === iconName)
  if (!icon) throw new Error(`Icon "${iconName}" is not in library "${libName}".`)

  const removed = []
  for (const relative of Object.values(icon.files ?? {})) {
    if (typeof relative !== 'string') continue
    const target = resolve(root, relative)
    // Only touch files that belong to this library's directory.
    if (!containsPath(resolve(opened.dir), target)) continue
    await removeFile(root, target)
    removed.push(relative)
  }
  const icons = opened.library.icons.filter((entry) => entry.id !== iconName)
  const working = { ...opened.library, icons, updatedAt: new Date().toISOString() }
  await saveLibrary(root, opened.manifest, working)
  return { library: libName, icon: iconName, removed, count: icons.length }
}

/** Delete several icons in one library, reporting any that failed. */
export async function deleteIcons({ root, outputDir, library, names }) {
  const list = Array.isArray(names) ? [...new Set(names.map((value) => String(value).trim()).filter(Boolean))] : []
  if (list.length === 0) throw new Error('No icons were selected for deletion.')
  const deleted = []
  const failed = []
  for (const name of list) {
    try {
      deleted.push(await deleteIcon({ root, outputDir, library, name }))
    } catch (error) {
      failed.push({ name, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return { library: assertLibraryName(library), deleted: deleted.map((item) => item.icon), failed }
}

/**
 * Delete a whole library: its directory (icons, refs, iconfont, manifest).
 * Confined to the workspace output folder.
 */
export async function deleteLibrary({ root, outputDir, name }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const libName = assertLibraryName(name)
  const manifest = manifestPath(root, base, libName)
  if ((await readText(root, manifest)) === undefined) throw new Error(`Library "${libName}" does not exist.`)
  const dir = libraryDir(root, base, libName)
  const display = displayPath(root, dir)
  await removeDirectory(root, dir)
  return { library: libName, directory: display }
}

/**
 * Rename a library, moving its folder and rewriting the manifest name and every
 * icon file path so the library stays readable and exportable.
 */
export async function renameLibrary({ root, outputDir, from, to }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const source = assertLibraryName(from)
  const target = assertLibraryName(to)
  if (source === target) throw new Error('Source and target are the same library; pick a different name.')

  const sourceManifest = manifestPath(root, base, source)
  const sourceText = await readText(root, sourceManifest)
  if (sourceText === undefined) throw new Error(`Library "${source}" does not exist.`)
  const library = readLibrary(JSON.parse(sourceText), source)

  const sourceDir = libraryDir(root, base, source)
  const targetDir = libraryDir(root, base, target)
  const targetDisplay = displayPath(root, targetDir)
  await renameDirectory(root, sourceDir, targetDir)

  const icons = library.icons.map((icon) => {
    const files = {}
    for (const [style, relative] of Object.entries(icon.files ?? {})) {
      if (typeof relative !== 'string') continue
      const fileName = relative.slice(relative.lastIndexOf('/') + 1)
      files[style] = `${targetDisplay}/${fileName}`
    }
    return { ...icon, files }
  })
  const renamed = { ...library, name: target, icons, updatedAt: new Date().toISOString() }
  await saveLibrary(root, manifestPath(root, base, target), renamed)
  return { from: source, library: target, directory: targetDisplay, renamed: icons.length }
}

/** Update one icon's prompt (used when re-drawing a selected icon from the workbench). */
export async function updateIconPrompt({ root, outputDir, library, name, prompt }) {
  const base = outputDir ?? DEFAULT_OUTPUT_DIR
  const opened = await openLibrary(root, base, assertLibraryName(library), undefined, false)
  const iconName = assertIconName(name)
  if (!opened.library.icons.some((entry) => entry.id === iconName)) {
    throw new Error(`Icon "${iconName}" is not in library "${library}".`)
  }
  const icons = opened.library.icons.map((entry) => (entry.id === iconName
    ? { ...entry, prompt: String(prompt ?? '').slice(0, 500), stale: false }
    : entry))
  const working = { ...opened.library, icons, updatedAt: new Date().toISOString() }
  await saveLibrary(root, opened.manifest, working)
  return { library: opened.library.name, icon: iconName, prompt: String(prompt ?? '').slice(0, 500) }
}
