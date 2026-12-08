/**
 * Reference-viewer routes for the icon gallery.
 *
 * The gallery runs in the browser and cannot read the host filesystem, so the
 * Host serves two read-only endpoints under the plugin's own path:
 *
 *   GET /plugins/dsh-svg-gen/libraries          → every library + its icons
 *   GET /plugins/dsh-svg-gen/library?name=<n>   → one library manifest
 *   GET /plugins/dsh-svg-gen/svg?path=<workspace-relative>
 *        → one generated SVG file, with its provenance comment stripped
 *
 * The workspace is pinned by the panel's session: every request carries the
 * `sessionId` it belongs to (plus an optional explicit `root` when the user
 * switched workspaces). The Host resolves that id to the session's cwd, so two
 * workspaces open at once never read or write each other's libraries. A legacy
 * `pickRoot` remains only as a fallback for requests with no session id.
 *
 * SVG reads and every write are additionally confined to `assets/svg-gen/`
 * inside the chosen workspace, and `resolveRoot` only accepts already-known
 * roots — a browser cannot invent a path to write to.
 */

import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import {
  loadLibrary, listLibraries, openLibrary, updateLibraryTokens,
  listPendingIcons, acceptPendingIcon, discardPendingIcon,
} from './library-ops.js'
import {
  copyLibrary,
  createLibrary,
  deleteIcon,
  deleteIcons,
  deleteLibrary,
  renameLibrary,
  updateIconPrompt,
} from './library-actions.js'
import { exportLibraryFont } from './iconfont.js'
import { buildExportPack } from './export-pack.js'
import { runPictureGen } from './tool.js'
import { DEFAULT_OUTPUT_DIR, WORKSPACE_NAME_RE, containsPath, displayPath, writeBytes } from './fsx.js'

export const ROUTE_LIBRARIES = '/plugins/dsh-svg-gen/libraries'
export const ROUTE_LIBRARY = '/plugins/dsh-svg-gen/library'
export const ROUTE_SVG = '/plugins/dsh-svg-gen/svg'
export const ROUTE_GENERATE = '/plugins/dsh-svg-gen/generate'
export const ROUTE_COPY = '/plugins/dsh-svg-gen/copy'
export const ROUTE_EXPORT = '/plugins/dsh-svg-gen/export'
export const ROUTE_EXPORT_PACK = '/plugins/dsh-svg-gen/export-pack'
export const ROUTE_FILE = '/plugins/dsh-svg-gen/file'
export const ROUTE_UPLOAD = '/plugins/dsh-svg-gen/upload'
export const ROUTE_TOKENS = '/plugins/dsh-svg-gen/tokens'
export const ROUTE_ICON = '/plugins/dsh-svg-gen/icon'
export const ROUTE_ICONS = '/plugins/dsh-svg-gen/icons'
export const ROUTE_LIBRARY_DELETE = '/plugins/dsh-svg-gen/library-delete'
export const ROUTE_LIBRARY_RENAME = '/plugins/dsh-svg-gen/library-rename'
export const ROUTE_PENDING = '/plugins/dsh-svg-gen/pending'
export const ROUTE_WORKSPACES = '/plugins/dsh-svg-gen/workspaces'
export const ROUTE_WORKSPACE_TRUST = '/plugins/dsh-svg-gen/workspace-trust'

/** Extensions the download route will serve; everything else is refused. */
const DOWNLOAD_TYPES = {
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
}

/**
 * Read a JSON request body, bounded so a stray large body cannot exhaust memory.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [limit] maximum bytes
 */
async function readJsonBody(req, limit = 64 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limit) throw new Error(`request body exceeds ${limit} bytes`)
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('body must be a JSON object')
    return value
  } catch (error) {
    throw new Error(error instanceof Error && error.message === 'body must be a JSON object'
      ? error.message
      : 'request body is not valid JSON')
  }
}

const sameOrigin = (req) => {
  const origin = req.headers.origin
  if (origin === undefined) return true
  const host = req.headers.host
  return host !== undefined && (origin === `http://${host}` || origin === `https://${host}`)
}

const sendJson = (res, status, value) => {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

const snapshot = (library, workspace) => ({
  name: library.name,
  directory: `${displayPath(workspace, resolve(workspace, DEFAULT_OUTPUT_DIR))}/${library.name}`,
  tokens: library.tokens,
  variants: library.variants,
  icons: library.icons.map((icon) => ({
    id: icon.id,
    symbol: icon.symbol,
    variant: icon.variant,
    styles: icon.styles,
    files: icon.files,
  })),
})

/**
 * Build the route handlers.
 *
 * @param {object} deps
 * @param {() => string | undefined} deps.pickRoot legacy fallback workspace
 * @param {(candidate: string) => string | undefined} deps.resolveRoot normalizes
 *   an explicit `root` against the allow-list of known workspaces
 * @param {(sessionId: string) => string | undefined} [deps.resolveSessionRoot]
 *   pins a request to the cwd of the panel's session
 * @param {() => Array<{root: string, label: string}>} [deps.listWorkspaces]
 * @param {(sessionId: string, root: string) => string | undefined} [deps.trustRoot]
 */
export function pictureGenRoutes(deps) {
  /**
   * Resolve the workspace for one request.
   * Priority: explicit root (allow-listed) → session cwd → legacy fallback.
   * `ctx` is either a URLSearchParams (GET) or a parsed JSON body.
   */
  const chooseRoot = (params = new URLSearchParams(), body = {}) => {
    const get = (key) => (typeof params?.get === 'function' ? params.get(key) : undefined)
    const explicit = String(get('root') ?? body?.root ?? '').trim()
    if (explicit.length > 0) {
      const resolved = deps.resolveRoot?.(explicit)
      if (resolved !== undefined) return resolved
      // An explicit root that is not allow-listed is refused: never fall back
      // to a different workspace that the user did not ask for.
      return undefined
    }
    const sessionId = String(get('sessionId') ?? body?.sessionId ?? '').trim()
    if (sessionId.length > 0) {
      const bySession = deps.resolveSessionRoot?.(sessionId)
      if (bySession !== undefined) return bySession
    }
    return deps.pickRoot()
  }

  const libraries = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
    const url = new URL(req.url ?? '/', 'http://x')
    const root = chooseRoot(url.searchParams)
    if (root === undefined) {
      return sendJson(res, 200, { workspace: null, libraries: [], reason: 'no-workspace' })
    }
    try {
      return sendJson(res, 200, { workspace: root, libraries: await listLibraries(root, DEFAULT_OUTPUT_DIR) })
    } catch (error) {
      return sendJson(res, 500, {
        error: 'workspace-unreadable',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const library = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
    const url = new URL(req.url ?? '/', 'http://x')
    const root = chooseRoot(url.searchParams)
    if (root === undefined) return sendJson(res, 404, { error: 'no-workspace' })
    const name = String(url.searchParams.get('name') ?? '').trim()
    if (name.length === 0) return sendJson(res, 400, { error: 'name-required' })
    try {
      const one = await loadLibrary(root, DEFAULT_OUTPUT_DIR, name)
      return sendJson(res, 200, { workspace: root, library: snapshot(one, root) })
    } catch (error) {
      return sendJson(res, 404, {
        error: 'library-unreadable',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const svg = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
    const url = new URL(req.url ?? '/', 'http://x')
    const root = chooseRoot(url.searchParams)
    if (root === undefined) return sendJson(res, 404, { error: 'no-workspace' })
    const requested = url.searchParams.get('path') ?? ''
    const target = resolve(root, requested)
    if (!containsPath(root, target) || !/\.svg$/i.test(target)) return sendJson(res, 400, { error: 'invalid-path' })
    if (!containsPath(resolve(root, DEFAULT_OUTPUT_DIR), target)) return sendJson(res, 403, { error: 'outside-output' })
    try {
      const data = await readFile(target)
      const text = data.toString('utf8')
      // The generated file starts with a provenance comment; strip it so the
      // browser receives a clean document, then size the body from the final text.
      const clean = text.startsWith('<!--') ? text.slice(text.indexOf('\n') + 1) : text
      res.writeHead(200, {
        'content-type': 'image/svg+xml; charset=utf-8',
        'content-length': String(Buffer.byteLength(clean)),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      res.end(clean)
    } catch (error) {
      const code = error?.code === 'ENOENT' ? 404 : 500
      sendJson(res, code, { error: code === 404 ? 'not-found' : 'read-failed' })
    }
  }

  /**
   * Creation shares the collection URL with the listing route, so it dispatches
   * on the method: GET lists, POST creates.
   */
  const collection = async (req, res) => {
    if (req.method === 'POST') return createAction(req, res)
    return libraries(req, res)
  }

  const createAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const name = String(body.name ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(name)) {
      return sendJson(res, 400, {
        error: 'invalid-name',
        message: `Library name "${name}" must be lowercase letters, digits, ".", "_" or "-" (max 64 characters).`,
      })
    }
    try {
      const result = await createLibrary({ root, name, tokens: body.tokens })
      return sendJson(res, 200, { library: result.library.name, directory: result.directory })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /already exists/.test(message) ? 409 : 400, { error: 'create-failed', message })
    }
  }

  const copyAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const from = String(body.from ?? '').trim()
    const to = String(body.to ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(from) || !WORKSPACE_NAME_RE.test(to)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'Both library names must be lowercase letters, digits, ".", "_" or "-".' })
    }
    try {
      const result = await copyLibrary({ root, from, to })
      return sendJson(res, 200, { from: result.from, library: result.library.name, directory: result.directory, copied: result.copied })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /already exists/.test(message) ? 409 : 400, { error: 'copy-failed', message })
    }
  }

  const generateAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    try {
      // Runs the same function the agent tool runs, so panel and tool agree.
      const result = await runPictureGen({
        ...body,
        action: 'generate',
        library: String(body.library ?? '').trim(),
      }, { cwd: root })
      return sendJson(res, 200, { summary: result.summary, files: result.files ?? [] })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /already fixes its look/.test(message) ? 409 : 400, { error: 'generate-failed', message })
    }
  }

  const exportAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const library = String(body.library ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(library)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    try {
      const result = await exportLibraryFont({ root, library, sourceStyle: body.style === 'filled' ? 'filled' : 'outline' })
      return sendJson(res, 200, {
        library: result.library,
        family: result.family,
        directory: result.directory,
        glyphs: result.glyphs,
        woff: result.woff,
        files: result.files.map((file) => ({ ...file, download: `${ROUTE_FILE}?path=${encodeURIComponent(file.path)}` })),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, 400, { error: 'export-failed', message })
    }
  }

  /** Build a timestamped .zip export with caller-supplied size and colour. */
  const exportPackAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const library = String(body.library ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(library)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    try {
      const result = await buildExportPack({ root, library, size: body.size, color: body.color, styles: body.styles })
      return sendJson(res, 200, {
        ...result,
        download: `${ROUTE_FILE}?path=${encodeURIComponent(result.zip)}`,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, 400, { error: 'export-pack-failed', message })
    }
  }

  /** Serve one exported artifact, restricted to the iconfont folder and known types. */
  const download = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
    const url = new URL(req.url ?? '/', 'http://x')
    const root = chooseRoot(url.searchParams)
    if (root === undefined) return sendJson(res, 404, { error: 'no-workspace' })
    const requested = url.searchParams.get('path') ?? ''
    const target = resolve(root, requested)
    const outputRoot = resolve(root, DEFAULT_OUTPUT_DIR)
    const type = DOWNLOAD_TYPES[extname(target).toLowerCase()]
    if (!containsPath(outputRoot, target)) return sendJson(res, 403, { error: 'outside-output' })
    if (!/(^|\/)iconfont\//.test(requested.replace(/\\/g, '/')) || type === undefined) {
      return sendJson(res, 403, { error: 'not-a-font-asset' })
    }
    try {
      const data = await readFile(target)
      res.writeHead(200, {
        'content-type': type,
        'content-length': String(data.byteLength),
        'content-disposition': `attachment; filename="${target.split(/[\\/]/).pop()}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      res.end(data)
    } catch (error) {
      sendJson(res, error?.code === 'ENOENT' ? 404 : 500, { error: 'not-found' })
    }
  }

  /**
   * Accept one reference image for a library.
   *
   * The panel can select, drop or paste a file; all three arrive here as base64.
   * Only SVG and PNG are accepted (what the tracer understands), and the payload
   * is bounded so a stray large body cannot exhaust memory.
   */
  const upload = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req, 8 * 1024 * 1024)
    } catch (error) {
      return sendJson(res, 413, { error: 'body-too-large', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const library = String(body.library ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(library)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    const data = String(body.data ?? '')
    if (data.length === 0) return sendJson(res, 400, { error: 'empty-file', message: 'The uploaded file is empty.' })
    const mediaType = String(body.mediaType ?? '').toLowerCase()
    const extension = mediaType === 'image/svg+xml' ? 'svg' : mediaType === 'image/png' ? 'png' : undefined
    if (extension === undefined) {
      return sendJson(res, 415, { error: 'unsupported-type', message: 'Reference images must be SVG or PNG.' })
    }
    const bytes = Buffer.from(data, 'base64')
    if (bytes.byteLength === 0) return sendJson(res, 400, { error: 'empty-file', message: 'The uploaded file is empty.' })
    if (bytes.byteLength > 4 * 1024 * 1024) {
      return sendJson(res, 413, { error: 'file-too-large', message: 'Reference images must be 4 MB or smaller.' })
    }
    // Verify the bytes really are the declared type before storing them.
    const looksSvg = bytes.subarray(0, 512).toString('utf8').includes('<svg')
    const looksPng = bytes[0] === 0x89 && bytes[1] === 0x50
    if ((extension === 'svg' && !looksSvg) || (extension === 'png' && !looksPng)) {
      return sendJson(res, 415, { error: 'type-mismatch', message: 'The file content does not match its type.' })
    }
    const safeName = String(body.name ?? `ref-${Date.now()}`)
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `ref-${Date.now()}`
    const fileName = /\.[a-z0-9]+$/i.test(safeName) ? safeName : `${safeName}.${extension}`
    const relative = `${DEFAULT_OUTPUT_DIR}/${library}/refs/${fileName}`
    try {
      await writeBytes(root, resolve(root, relative), bytes)
      return sendJson(res, 200, { path: relative, bytes: bytes.byteLength, mediaType })
    } catch (error) {
      return sendJson(res, 500, { error: 'write-failed', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Read or update one library's style parameters. */
  const tokens = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method === 'GET') {
      const params = new URL(req.url ?? '/', 'http://x').searchParams
      const root = chooseRoot(params)
      if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
      const name = String(params.get('library') ?? '').trim()
      if (!WORKSPACE_NAME_RE.test(name)) return sendJson(res, 400, { error: 'invalid-name' })
      try {
        const { library } = await openLibrary(root, DEFAULT_OUTPUT_DIR, name, undefined, false)
        return sendJson(res, 200, { library: name, tokens: library.tokens })
      } catch (error) {
        return sendJson(res, 404, { error: 'library-unreadable', message: error instanceof Error ? error.message : String(error) })
      }
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const name = String(body.library ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(name)) return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    try {
      const result = await updateLibraryTokens({ root, library: name, tokens: body.tokens ?? {} })
      return sendJson(res, 200, {
        library: name,
        tokens: result.library.tokens,
        changed: result.changed,
        redrawn: result.redrawn,
        stale: result.stale,
      })
    } catch (error) {
      return sendJson(res, 400, { error: 'tokens-failed', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Delete one icon, or update its prompt, dispatched by HTTP method. */
  const iconAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const library = String(body.library ?? '').trim()
    const name = String(body.name ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(library) || name.length === 0) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library and icon name are required.' })
    }
    try {
      if (req.method === 'DELETE') {
        const result = await deleteIcon({ root, library, name })
        return sendJson(res, 200, result)
      }
      if (req.method === 'POST') {
        const result = await updateIconPrompt({ root, library, name, prompt: body.prompt })
        return sendJson(res, 200, result)
      }
      return sendJson(res, 405, { error: 'method-not-allowed' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /not in library/.test(message) ? 404 : 400, { error: 'icon-action-failed', message })
    }
  }

  /** Delete several icons in one library. */
  const iconsDelete = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const library = String(body.library ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(library)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    try {
      const result = await deleteIcons({ root, library, names: body.names })
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, 400, { error: 'icons-delete-failed', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Delete one library, with its whole directory. */
  const libraryDelete = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'DELETE') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const name = String(body.name ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(name)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    try {
      const result = await deleteLibrary({ root, name })
      return sendJson(res, 200, result)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /does not exist/.test(message) ? 404 : 400, { error: 'delete-failed', message })
    }
  }

  /** Rename one library. */
  const libraryRename = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const root = chooseRoot(undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const from = String(body.from ?? '').trim()
    const to = String(body.to ?? '').trim()
    if (!WORKSPACE_NAME_RE.test(from) || !WORKSPACE_NAME_RE.test(to)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'Both library names must be valid.' })
    }
    try {
      const result = await renameLibrary({ root, from, to })
      return sendJson(res, 200, result)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /already exists|same library/.test(message) ? 409 : 400, { error: 'rename-failed', message })
    }
  }

  /** Pending icons: GET lists them, POST accepts one, DELETE discards one. */
  const pendingAction = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    const url = new URL(req.url ?? '/', 'http://x')
    const library = String(req.method === 'GET' ? url.searchParams.get('library') ?? '' : '').trim()
    let body = {}
    if (req.method !== 'GET') {
      try {
        body = await readJsonBody(req)
      } catch (error) {
        return sendJson(res, 400, { error: 'invalid-body', message: error.message })
      }
    }
    const root = chooseRoot(req.method === 'GET' ? url.searchParams : undefined, body)
    if (root === undefined) return sendJson(res, 400, { error: 'no-workspace', message: 'No workspace is open.' })
    const libName = String(library || (body.library ?? '')).trim()
    if (!WORKSPACE_NAME_RE.test(libName)) {
      return sendJson(res, 400, { error: 'invalid-name', message: 'A valid library name is required.' })
    }
    try {
      if (req.method === 'GET') return sendJson(res, 200, { library: libName, pending: await listPendingIcons({ root, library: libName }) })
      const name = String(body.name ?? '').trim()
      if (!name) return sendJson(res, 400, { error: 'name-required' })
      if (req.method === 'POST') {
        return sendJson(res, 200, await acceptPendingIcon({ root, library: libName, name }))
      }
      if (req.method === 'DELETE') {
        return sendJson(res, 200, await discardPendingIcon({ root, library: libName, name }))
      }
      return sendJson(res, 405, { error: 'method-not-allowed' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(res, /not found/.test(message) ? 404 : 400, { error: 'pending-failed', message })
    }
  }

  /** List the workspaces the panel may choose from, and the current one. */
  const workspaces = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
    const params = new URL(req.url ?? '/', 'http://x').searchParams
    const current = chooseRoot(params)
    const list = typeof deps.listWorkspaces === 'function' ? deps.listWorkspaces() : []
    // Always include the current workspace so the panel's select has a matching
    // option even when no tool call has registered it yet this session.
    if (current !== undefined && !list.some((item) => item.root === current)) {
      list.unshift({ root: current, label: current.split(/[\\/]/).pop() || current })
    }
    return sendJson(res, 200, { workspaces: list, current: current ?? null })
  }

  /** Trust a directory chosen through DSH's native folder picker, for this session only. */
  const workspaceTrust = async (req, res) => {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      return sendJson(res, 400, { error: 'invalid-body', message: error.message })
    }
    const sessionId = String(body.sessionId ?? '').trim()
    const requested = String(body.root ?? '').trim()
    if (sessionId.length === 0 || requested.length === 0) {
      return sendJson(res, 400, { error: 'invalid-request', message: 'sessionId and root are required.' })
    }
    const trusted = deps.trustRoot?.(sessionId, requested)
    if (trusted === undefined) return sendJson(res, 400, { error: 'invalid-root', message: 'The directory does not exist.' })
    return sendJson(res, 200, { root: trusted })
  }

  return [
    { kind: 'exact', path: ROUTE_WORKSPACES, auth: 'required', handler: workspaces },
    { kind: 'exact', path: ROUTE_WORKSPACE_TRUST, auth: 'required', handler: workspaceTrust },
    { kind: 'exact', path: ROUTE_LIBRARIES, auth: 'required', handler: collection },
    { kind: 'exact', path: ROUTE_LIBRARY, auth: 'required', handler: library },
    { kind: 'exact', path: ROUTE_SVG, auth: 'required', handler: svg },
    { kind: 'exact', path: ROUTE_GENERATE, auth: 'required', handler: generateAction },
    { kind: 'exact', path: ROUTE_COPY, auth: 'required', handler: copyAction },
    { kind: 'exact', path: ROUTE_EXPORT, auth: 'required', handler: exportAction },
    { kind: 'exact', path: ROUTE_EXPORT_PACK, auth: 'required', handler: exportPackAction },
    { kind: 'exact', path: ROUTE_FILE, auth: 'required', handler: download },
    { kind: 'exact', path: ROUTE_UPLOAD, auth: 'required', handler: upload },
    { kind: 'exact', path: ROUTE_TOKENS, auth: 'required', handler: tokens },
    { kind: 'exact', path: ROUTE_ICON, auth: 'required', handler: iconAction },
    { kind: 'exact', path: ROUTE_ICONS, auth: 'required', handler: iconsDelete },
    { kind: 'exact', path: ROUTE_LIBRARY_DELETE, auth: 'required', handler: libraryDelete },
    { kind: 'exact', path: ROUTE_LIBRARY_RENAME, auth: 'required', handler: libraryRename },
    { kind: 'exact', path: ROUTE_PENDING, auth: 'required', handler: pendingAction },
  ]
}
