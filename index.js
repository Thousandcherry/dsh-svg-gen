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
import { dirname, resolve } from 'node:path'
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
    for (const candidate of candidates) {
      if (typeof candidate !== 'string' || candidate.length === 0) continue
      const root = resolve(candidate)
      // A session may point at a workspace folder that was renamed or removed
      // (e.g. after a plugin rename). Serving it would fail at realpath when a
      // library is created, so skip stale roots and try the next candidate.
      if (existsSync(root)) return root
    }
    // Every remembered root was renamed/removed (e.g. the workspace folder was
    // renamed along with the plugin). Fall back to the bundle's own directory,
    // which is where this project's `assets/svg-gen/` libraries live.
    const own = resolve(dirname(fileURLToPath(import.meta.url)))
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

/** Answer only for roots the user already has open (session cwd or configured). */
function makeRootResolver(active, registered) {
  return (requested) => {
    const value = String(requested ?? '').trim()
    if (value.length === 0) return undefined
    const candidate = resolve(value)
    if (!existsSync(candidate)) return undefined
    for (const root of active) {
      if (resolve(root) === candidate) return candidate
    }
    for (const root of registered) {
      if (resolve(root) === candidate) return candidate
    }
    return undefined
  }
}

/** Register the tool and the gallery routes. */
export function apply(ctx, config = {}) {
  const settings = resolveSettings(config)
  const knownRoots = new Set(settings.registeredRoots)
  const activeSessions = new Set()
  /** Workspace the most recent tool call wrote to; the gallery shows this one. */
  let lastWorkspace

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
      const cwd = exec?.agent?.session?.header?.cwd ?? exec?.cwd
      if (typeof cwd === 'string' && cwd.length > 0) {
        const resolved = resolve(cwd)
        activeSessions.add(resolved)
        knownRoots.add(resolved)
        lastWorkspace = resolved
      }
      return runPictureGen(args ?? {}, { cwd, signal: exec?.signal })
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
      const cwd = exec?.agent?.session?.header?.cwd ?? exec?.cwd
      if (typeof cwd === 'string' && cwd.length > 0) {
        const resolved = resolve(cwd)
        activeSessions.add(resolved)
        knownRoots.add(resolved)
        lastWorkspace = resolved
      }
      return runPictureGenAi(args ?? {}, { cwd, signal: exec?.signal })
    },
  }), 'dsh-svg-gen: svg_gen_ai tool')

  if (settings.routesEnabled === false) return

  // `webServer` is optional: a headless or custom composition has no browser
  // surface, and the tool keeps working there.
  ctx.inject(['webServer'], (webCtx) => {
    const routes = pictureGenRoutes({
      // The browser never names the workspace: a right-sidebar tab has no
      // session prop, so the Host decides from what it already knows.
      pickRoot: makeRootPicker({
        lastWorkspace: () => lastWorkspace,
        liveSessions: liveSessionDirs(ctx),
        active: activeSessions,
        known: knownRoots,
        resolve,
      }),
      resolveRoot: makeRootResolver(activeSessions, knownRoots),
    })
    for (const route of routes) {
      webCtx.effect(() => webCtx.webServer.register(route), `dsh-svg-gen: ${route.path}`)
    }
  })
}

export { ROUTE_LIBRARY, ROUTE_SVG }
