/**
 * Workspace-scoped file helpers.
 *
 * The plugin writes only inside the session workspace. Every path is resolved
 * lexically against the workspace root and rejected when it escapes; the caller
 * additionally re-checks the real path of the final parent directory so a
 * symlinked folder cannot redirect writes outside the workspace.
 */

import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep, dirname } from 'node:path'

export const WORKSPACE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const ICON_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const DEFAULT_OUTPUT_DIR = 'assets/svg-gen'

export function containsPath(parent, child) {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** Assert the active session has a workspace and return its absolute root. */
export function requireWorkspace(cwd) {
  if (typeof cwd !== 'string' || cwd.trim().length === 0) {
    throw new Error('svg_gen needs an active session workspace to save files. Open a workspace folder and retry.')
  }
  return resolve(cwd)
}

/**
 * Resolve a workspace-relative path, rejecting escapes.
 *
 * @param {string} root absolute workspace root
 * @param {string} requested workspace-relative path
 */
export function workspacePath(root, requested) {
  const trimmed = String(requested ?? '').trim()
  if (trimmed.length === 0) throw new Error('path must not be empty')
  const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(root, trimmed)
  if (!containsPath(root, candidate)) throw new Error(`path "${trimmed}" leaves the session workspace`)
  return candidate
}

/** Re-validate the real path of the file's directory before writing into it. */
export async function ensureInsideWorkspace(root, target) {
  const realRoot = await realpath(root)
  let probe = dirname(target)
  for (;;) {
    try {
      const realParent = await realpath(probe)
      if (!containsPath(realRoot, realParent)) {
        throw new Error(`path resolves outside the session workspace: ${target}`)
      }
      return
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      const parent = dirname(probe)
      if (parent === probe) throw error
      probe = parent
    }
  }
}

/** Write a UTF-8 text file, creating parents. */
export async function writeText(root, target, text) {
  await ensureInsideWorkspace(root, target)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, text, 'utf8')
}

/** Write bytes, creating parents. */
export async function writeBytes(root, target, bytes) {
  await ensureInsideWorkspace(root, target)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, bytes)
}

/** Read UTF-8 text, or return undefined when absent. */
export async function readText(root, target) {
  try {
    return await readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined
    throw error
  }
}

/** Read JSON, or return undefined when absent. Malformed content throws. */
export async function readJson(root, target) {
  const text = await readText(root, target)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${relative(root, target) || target} is not valid JSON; fix or delete the file and retry.`)
  }
}

export async function fileSize(target) {
  try {
    return (await stat(target)).size
  } catch (error) {
    if (error?.code === 'ENOENT') return 0
    throw error
  }
}

/** Workspace-relative display path with forward slashes. */
export function displayPath(root, target) {
  return relative(root, target).split(sep).join('/')
}

/** Validate one library folder name. */
export function assertLibraryName(name) {
  const value = String(name ?? '').trim()
  if (!WORKSPACE_NAME_RE.test(value)) {
    throw new Error(`library name "${value}" must be lowercase letters, digits, ".", "_" or "-" (max 64 characters).`)
  }
  return value
}

/** Validate one icon file name (without extension). */
export function assertIconName(name) {
  const value = String(name ?? '').trim()
  if (!ICON_NAME_RE.test(value)) {
    throw new Error(`icon name "${value}" must be lowercase letters, digits and "-" (max 64 characters).`)
  }
  return value
}

/**
 * Delete one workspace file after checking it still resolves inside the
 * workspace. Symlinks are resolved before the containment check so a link
 * cannot redirect a delete outside the workspace.
 */
export async function removeFile(root, target) {
  await ensureInsideWorkspace(root, target)
  await rm(target, { force: false })
}

/**
 * Recursively delete one workspace directory, confined to the workspace.
 * The real path is checked before removal so a symlinked folder cannot make a
 * delete escape the workspace.
 */
export async function removeDirectory(root, target) {
  await ensureInsideWorkspace(root, target)
  const realRoot = await realpath(root)
  const realTarget = await realpath(target).catch((error) => {
    if (error?.code === 'ENOENT') return undefined
    throw error
  })
  if (realTarget !== undefined && !containsPath(realRoot, realTarget)) {
    throw new Error(`path resolves outside the session workspace: ${target}`)
  }
  await rm(target, { recursive: true, force: true })
}

/** Rename/move one workspace directory, rejecting a target that exists. */
export async function renameDirectory(root, from, to) {
  await ensureInsideWorkspace(root, from)
  await ensureInsideWorkspace(root, to)
  let exists = false
  try {
    await stat(to)
    exists = true
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  if (exists) throw new Error(`target already exists: ${to}`)
  await rename(from, to)
}

/** Library directory for one workspace and library name. */
export function libraryDir(root, outputDir, name) {
  return workspacePath(root, `${outputDir}/${name}`)
}

/** Expose the library manifest path. */
export function manifestPath(root, outputDir, name) {
  return resolve(libraryDir(root, outputDir, name), 'icon-library.json')
}
