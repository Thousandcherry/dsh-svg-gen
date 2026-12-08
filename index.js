/**
 * Host half of the dsh-svg-gen bundle.
 *
 * Registers one model-facing tool and two read-only gallery routes. Everything
 * is created inside `ctx.effect`, so unloading the plugin (or a profile switch)
 * removes the tool, the routes, and any listeners with it.
 *
 * The row declares no `Config`: a hand-written schema object is validated by the
 * Loader's own schema machinery (`schema.validate`), which only a real
 * schemastery instance provides. Both settings are optional and default in code
 * instead, so the plugin activates without a schema dependency at all.
 */

import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PARAMETERS, OUTPUT, runPictureGen } from './src/tool.js'
import { PARAMETERS as AI_PARAMETERS, OUTPUT as AI_OUTPUT, runPictureGenAi } from './src/tool-ai.js'
import { ROUTE_LIBRARY, ROUTE_SVG, pictureGenRoutes } from './src/routes.js'

export const name = 'dsh-svg-gen'
export const inject = ['tools']

const readArg = (value) => (value && typeof value.get === 'function' ? value.get() : value)

/** Flatten a Loader config value; volatile fields expose `.get()`. */
function plainConfig(config) {
  const out = {}
  for (const [key, value] of Object.entries(config ?? {})) out[key] = readArg(value)
  return out
}

const DEFAULT_SETTINGS = { routesEnabled: true, registeredRoots: [] }

function resolveSettings(config) {
  const raw = plainConfig(config)
  return {
    routesEnabled: typeof raw.routesEnabled === 'boolean' ? raw.routesEnabled : DEFAULT_SETTINGS.routesEnabled,
    registeredRoots: Array.isArray(raw.registeredRoots)
      ? raw.registeredRoots.filter((entry) => typeof entry === 'string')
      : DEFAULT_SETTINGS.registeredRoots,
  }
}

/**
 * Pick the workspace the gallery should show.
 *
 * Order matters, because a resumed session fires no creation event:
 *   1. the workspace the last `svg_gen` call wrote to,
 *   2. the session directory of a live agent (the sessions the user has open),
 *   3. anything remembered from session/agent creation,
 *   4. the configured roots.
 *
 * The working-directory *service* is deliberately not consulted: its default is
 * the profile directory, which never holds a workspace's `assets/`.
 */
function makeRootPicker({ lastWorkspace, liveSessions, active, known, resolve }) {
  return () => {
    const candidates = [lastWorkspace?.(), ...liveSessions?.(), ...active, ...known]
    const own = resolve(dirname(fileURLToPath(import.meta.url)))
    // A live session may point at a folder that merely contains the plugin's
    // source (or an unrelated project) while the icon libraries actually live
    // in another workspace. Prefer a candidate that really holds an icon
    // library root; otherwise fall back to the first existing folder.
    const roots = candidates
      .filter((c) => typeof c === 'string' && c.length > 0)
      .map((c) => resolve(c))
      .filter((root) => existsSync(root))
    for (const root of roots) {
      if (existsSync(join(root, 'assets', 'svg-gen'))) return root
    }
    if (roots.length > 0) return roots[0]
    // Every remembered root was renamed/removed. As a last resort return the
    // bundle directory, but only for reading: libraries actually live in the
    // user's workspace, and the bundle's own assets/ is just a test fixture.
    return existsSync(own) ? own : undefined
  }
}

/** Workspace directory of every live agent, newest last. */
function liveSessionDirs(ctx) {
  return () => {
    const agents = ctx?.get?.('agents')
    if (!agents || typeof agents.list !== 'function') return []
    const dirs = []
    for (const agent of agents.list()) {
      const cwd = agent?.session?.header?.cwd
      if (typeof cwd === 'string' && cwd.length > 0) dirs.push(cwd)
    }
    return dirs
  }
}

/**
 * Answer only for roots the user already has open (session cwd or configured).
 * The allow-list is read on every call so roots learned after startup (a live
 * session, or a directory the panel just trusted) are accepted immediately.
 */
function makeRootResolver(active, registered, extraRoots = new Set()) {
  return (requested) => {
    const value = String(requested ?? '').trim()
    if (value.length === 0) return undefined
    const candidate = resolve(value)
    if (!existsSync(candidate)) return undefined
    for (const root of [...active, ...registered, ...extraRoots]) {
      if (resolve(root) === candidate) return candidate
    }
    return undefined
  }
}

/** Every workspace this DSH instance has a legitimate reason to write to. */
function collectRoots(active, registered, extraRoots = new Set()) {
  const out = new Map()
  for (const root of [...active, ...registered, ...extraRoots]) {
    if (typeof root !== 'string' || root.trim().length === 0) continue
    const candidate = resolve(root)
    if (!existsSync(candidate)) continue
    if (!out.has(candidate)) out.set(candidate, basename(candidate) || candidate)
  }
  return [...out].map(([root, label]) => ({ root, label }))
}

/** Register the tool and the gallery routes. */
export function apply(ctx, config = {}) {
  const settings = resolveSettings(config)
  const knownRoots = new Set(settings.registeredRoots)
  const activeSessions = new Set()
  /** Roots the panel explicitly trusted via the native directory picker (session-scoped). */
  const trustedRoots = new Map()
  /** Workspace the most recent tool call wrote to; the gallery shows this one. */
  let lastWorkspace

  /** Resolve a workspace for a panel/session id using the live agent registry. */
  const resolveSessionRoot = (sessionId) => {
    const id = String(sessionId ?? '').trim()
    if (id.length === 0) return undefined
    const agent = ctx?.get?.('agents')?.get?.(id)
    const cwd = agent?.session?.header?.cwd ?? agent?.session?.cwd
    if (typeof cwd !== 'string' || cwd.length === 0) return undefined
    const candidate = resolve(cwd)
    return existsSync(candidate) ? candidate : undefined
  }

  // Remember every live session workspace so the browser can only read folders
  // this DSH instance is actually working in.
  const remember = (payload) => {
    const agent = payload?.agent ?? payload
    const session = payload?.session ?? agent?.session ?? payload
    const cwd = session?.header?.cwd ?? session?.cwd ?? agent?.session?.header?.cwd
    if (typeof cwd === 'string' && cwd.length > 0) knownRoots.add(cwd)
  }
  ctx.effect(() => ctx.on('agent/created', remember), 'dsh-svg-gen: track agent workspaces')
  ctx.effect(() => ctx.on('session/created', remember), 'dsh-svg-gen: track session workspaces')

  // Resolve an explicit workspace from a tool call: only an already-known root
  // is accepted, so a model cannot write outside the DSH workspaces.
  const resolveRequestedRoot = makeRootResolver(activeSessions, knownRoots, new Set(trustedRoots.values()))

  ctx.effect(() => ctx.tools.register({
    name: 'svg_gen',
    description: [
      'Generate SVG images a codebase needs — icons, letter wordmarks, badges, backgrounds, OG cards and placeholders —',
      'and keep one icon library visually consistent. Every icon in a library renders from that library\'s stored style',
      'tokens (grid, stroke width, corner radius, palette), so icons added in a later session look like the first ones;',
      'a request that would change a library\'s look is refused unless drift=true. Use one `library` name per product.',
      'Text uses built-in glyph geometry. Output goes to assets/svg-gen/<library>/.',
    ].join(' '),
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT,
      render: (_args, value) => [{ type: 'text', text: String(value?.summary ?? '') }],
    },
    isConcurrencySafe: (args) => args?.action === 'styles' || args?.action === 'library' || args?.action === 'audit',
    async execute(args, exec) {
      const sessionCwd = exec?.agent?.session?.header?.cwd ?? exec?.cwd
      if (typeof sessionCwd === 'string' && sessionCwd.length > 0) {
        const resolved = resolve(sessionCwd)
        activeSessions.add(resolved)
        knownRoots.add(resolved)
      }
      const chosen = resolveRequestedRoot(args?.workspace) ?? (typeof sessionCwd === 'string' && sessionCwd.length > 0 ? resolve(sessionCwd) : undefined)
      if (typeof chosen === 'string' && chosen.length > 0) lastWorkspace = chosen
      return runPictureGen(args ?? {}, { cwd: chosen, signal: exec?.signal })
    },
  }), 'dsh-svg-gen: svg_gen tool')

  // The AI drawing tool. It hands the model a contract and validates what comes
  // back, so the artwork is model-drawn while the set stays uniform.
  ctx.effect(() => ctx.tools.register({
    name: 'svg_gen_ai',
    description: [
      'Draw an SVG icon with your own model capability, then have it validated and stored in an icon library.',
      'Call action="begin" with the library and the user\'s prompt to receive the drawing contract: grid size, exact',
      'stroke width, corner radius, allowed elements, the palette, and up to three finished icons from the same',
      'library to match in weight and detail. Draw the icon yourself as a complete <svg> element, then call',
      'action="commit" with name and svg. The commit checks viewBox, stroke width, radius, colours, allowed',
      'elements and that every coordinate sits inside the safe area; if it rejects, fix each listed item and',
      'commit again. Several styles are rendered from your geometry, so the icon matches its siblings.',
    ].join(' '),
    parameters: AI_PARAMETERS,
    output: {
      schema: AI_OUTPUT,
      render: (_args, value) => [{ type: 'text', text: String(value?.summary ?? '') }],
    },
    isConcurrencySafe: (args) => args?.action === 'begin' || args?.action === 'tokens' || args?.action === 'refs',
    async execute(args, exec) {
      const sessionCwd = exec?.agent?.session?.header?.cwd ?? exec?.cwd
      if (typeof sessionCwd === 'string' && sessionCwd.length > 0) {
        const resolved = resolve(sessionCwd)
        activeSessions.add(resolved)
        knownRoots.add(resolved)
      }
      const chosen = resolveRequestedRoot(args?.workspace) ?? (typeof sessionCwd === 'string' && sessionCwd.length > 0 ? resolve(sessionCwd) : undefined)
      if (typeof chosen === 'string' && chosen.length > 0) lastWorkspace = chosen
      return runPictureGenAi(args ?? {}, { cwd: chosen, signal: exec?.signal })
    },
  }), 'dsh-svg-gen: svg_gen_ai tool')

  if (settings.routesEnabled === false) return

  // `webServer` is optional: a headless or custom composition has no browser
  // surface, and the tool keeps working there.
  ctx.inject(['webServer'], (webCtx) => {
    const routes = pictureGenRoutes({
      // Fallback only: a panel without a session id (e.g. a resumed view) keeps
      // working, but every normal request pins the workspace via sessionId/root.
      pickRoot: makeRootPicker({
        lastWorkspace: () => lastWorkspace,
        liveSessions: liveSessionDirs(ctx),
        active: activeSessions,
        known: knownRoots,
        resolve,
      }),
      resolveRoot: makeRootResolver(activeSessions, knownRoots, new Set(trustedRoots.values())),
      resolveSessionRoot,
      listWorkspaces: () => collectRoots(activeSessions, knownRoots, new Set(trustedRoots.values())),
      // A directory chosen through the native picker is trusted only for the
      // session that chose it; it never becomes a global write target.
      trustRoot: (sessionId, root) => {
        const id = String(sessionId ?? '').trim()
        const candidate = resolve(String(root ?? '').trim())
        if (id.length === 0 || candidate.length === 0 || !existsSync(candidate)) return undefined
        trustedRoots.set(id, candidate)
        knownRoots.add(candidate)
        return candidate
      },
    })
    for (const route of routes) {
      webCtx.effect(() => webCtx.webServer.register(route), `dsh-svg-gen: ${route.path}`)
    }
  })
}

export { ROUTE_LIBRARY, ROUTE_SVG }
