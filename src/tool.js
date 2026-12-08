/**
 * `svg_gen` — the model-facing tool.
 *
 * One tool with an `action` parameter keeps the schema cost flat: listing
 * styles, the symbol catalog and libraries is bounded output rather than extra
 * tools. `generate` resolves the target library first, so an existing library's
 * tokens decide the look and a request that would drift is refused before any
 * file is written.
 */

import {
  DEFAULT_OUTPUT_DIR,
  assertIconName,
  assertLibraryName,
  displayPath,
  requireWorkspace,
  workspacePath,
  writeText,
} from './fsx.js'
import { DEFAULT_STYLES, addDerivedIcon, addIcons, auditLibrary, listLibraries } from './library-ops.js'
import { DEFAULT_TOKENS, STYLE_HINTS, STYLE_LABELS, STYLE_NAMES } from './tokens.js'
import { SYMBOLS, symbolCatalog } from './symbols.js'
import { renderBadge, renderBackground, renderOgCard, renderPlaceholder } from './templates.js'
import { textToParts } from './text.js'
import { deriveFromSvg, readReference, tracePng } from './reference.js'

const KINDS = ['icon', 'text', 'badge', 'background', 'og-card', 'placeholder']

const SIZES = ['16', '20', '24', '28', '32', '40', '48', '64', '96', '128', '180', '192', '256', '512', '1024']

const PRESETS = {
  'desktop-hd': [1920, 1080],
  'desktop-qhd': [2560, 1440],
  'desktop-4k': [3840, 2160],
  'mobile-portrait': [1080, 1920],
  'og-card': [1200, 630],
  'og-wide': [1600, 840],
  avatar: [1024, 1024],
  cover: [2352, 1008],
}

/**
 * Parameter schema in the shape the Harness validator accepts: a JSON-Schema
 * object whose properties carry `description` / `enum` / `type` / `items` only.
 * Required-ness is expressed by the tool body, so no `required` marker appears
 * inside a property (the validator rejects that).
 */
const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['generate', 'styles', 'library', 'audit'],
      description: 'generate writes SVG files; styles lists the icon styles; library lists symbols and icon libraries; audit checks one library for visual drift.',
    },
    kind: {
      type: 'string',
      enum: KINDS,
      description: 'What to draw. Defaults to icon, which draws a symbol icon.',
    },
    library: {
      type: 'string',
      description: 'Icon library folder. Reuse the same name for every icon that must stay visually consistent. Default: default.',
    },
    workspace: {
      type: 'string',
      description: 'Optional workspace root to write into. Must be an already-open session workspace or a registered root; defaults to the current session workspace.',
    },
    symbols: {
      type: 'array',
      items: { type: 'string' },
      description: 'Symbol ids for kind=icon; call action=library for the catalog.',
    },
    text: {
      type: 'string',
      description: 'kind=text wordmark (A-Z, 0-9 and - . + / _ # < > = [ ] { } : ( ) only, max 8 chars); badge label; og-card title; placeholder label.',
    },
    subtitle: { type: 'string', description: 'og-card secondary line.' },
    value: { type: 'string', description: 'badge right-hand value such as "passing" or "v1.4.2".' },
    site: { type: 'string', description: 'og-card site name shown at the bottom.' },
    style: {
      type: 'string',
      enum: STYLE_NAMES,
      description: 'Icon style: outline (线性), filled (面性), duotone (多色) or solid (单色实心块). Default: every style.',
    },
    colors: {
      type: 'array',
      items: { type: 'string' },
      description: 'Hex colors such as ["#2563EB","#0F172A"]; used by background/og-card/placeholder and as the new library palette.',
    },
    size: { type: 'integer', description: 'Icon export size in px (default 48).' },
    sizes: {
      type: 'array',
      items: { type: 'integer' },
      description: 'Export several icon sizes in one call, e.g. [16,32,48,128,256].',
    },
    width: { type: 'integer', description: 'Pixel width for background/og-card/placeholder.' },
    height: { type: 'integer', description: 'Pixel height for background/og-card/placeholder.' },
    preset: {
      type: 'string',
      enum: Object.keys(PRESETS),
      description: 'Named frame for background/og-card such as desktop-hd or og-card.',
    },
    pattern: { type: 'string', description: 'Background pattern: grid, dots, waves, glow or none.' },
    angle: { type: 'number', description: 'Gradient angle in degrees (default 135).' },
    reference: { type: 'string', description: 'Workspace path to an SVG or PNG to derive the icon from.' },
    variant: { type: 'string', description: 'Symbol variant name, when the symbol declares alternatives.' },
    name: { type: 'string', description: 'Output file name (lowercase letters, digits and "-").' },
    drift: {
      type: 'boolean',
      description: 'Allow this call to restyle an existing library. Leave unset to keep the library consistent.',
    },
    dry_run: { type: 'boolean', description: 'Report what would be written without writing files.' },
  },
}

const OUTPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string' },
    summary: { type: 'string' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          bytes: { type: 'integer' },
          style: { type: 'string' },
        },
      },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          detail: { type: 'string' },
        },
      },
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { icon: { type: 'string' }, problem: { type: 'string' } },
      },
    },
  },
}

const bytesOf = (text) => Buffer.byteLength(text, 'utf8')

const styleLines = () => STYLE_NAMES.map((style) => `- ${style}：${STYLE_LABELS[style]} — ${STYLE_HINTS[style]}`)

function frameOf(args) {
  if (args.preset && PRESETS[args.preset]) {
    const [w, h] = PRESETS[args.preset]
    return { width: args.width ?? w, height: args.height ?? h }
  }
  return { width: args.width, height: args.height }
}

function tokenOverride(args) {
  if (!Array.isArray(args.colors) || args.colors.length === 0) return undefined
  const [primary, secondary, accent] = args.colors
  const palette = { ...DEFAULT_TOKENS.palette }
  if (primary) palette.primary = primary
  if (secondary) palette.secondary = secondary
  if (accent) palette.accent = accent
  return { ...DEFAULT_TOKENS, palette }
}

function iconNameFor(args, fallback) {
  const raw = typeof args.name === 'string' && args.name.trim().length > 0 ? args.name : fallback
  return assertIconName(raw)
}

/**
 * Execute one `svg_gen` call.
 *
 * @param {object} args validated tool arguments
 * @param {{ cwd?: string, signal?: AbortSignal }} exec execution context
 */
export async function runPictureGen(args, exec = {}) {
  const action = String(args.action ?? 'generate')
  const outputDir = DEFAULT_OUTPUT_DIR
  if (!['generate', 'styles', 'library', 'audit'].includes(action)) {
    throw new Error(`unknown action "${action}"; expected generate, styles, library or audit`)
  }

  if (action === 'styles') {
    return {
      action,
      summary: [
        'Icon styles (all share one geometry, so a library stays consistent in every style):',
        ...styleLines(),
        'Omit style to write every style at once, or pass one for a single variant.',
      ].join('\n'),
    }
  }

  if (action === 'library') {
    const root = requireWorkspace(exec.cwd)
    const libraries = await listLibraries(root, outputDir)
    const catalog = symbolCatalog()
    return {
      action,
      summary: [
        `Symbols (${catalog.length}): ${catalog.map((symbol) => symbol.id).join(', ')}`,
        libraries.length === 0
          ? `No icon library yet under ${outputDir}. The first generate call creates one.`
          : `Icon libraries under ${outputDir}:`,
        ...libraries.map((library) => library.error
          ? `- ${library.name}: unreadable (${library.error})`
          : `- ${library.name}: ${library.count} icons, ${library.tokens.grid}px grid, stroke ${library.tokens.strokeWidth}, palette ${library.tokens.palette.primary}/${library.tokens.palette.secondary}`),
        `Export sizes in px: ${SIZES.join(', ')}`,
      ].filter(Boolean).join('\n'),
      items: catalog.map((symbol) => ({ name: symbol.id, detail: symbol.label })),
    }
  }

  if (action === 'audit') {
    const root = requireWorkspace(exec.cwd)
    const library = assertLibraryName(args.library ?? 'default')
    const result = await auditLibrary(root, outputDir, library)
    const tokens = result.library.tokens
    return {
      action,
      summary: result.consistent
        ? `Library "${library}" is consistent: ${result.library.icons.length} icons, ${tokens.grid}px grid, stroke ${tokens.strokeWidth}, radius ${tokens.radius}%, palette ${tokens.palette.primary}/${tokens.palette.secondary}.`
        : `Library "${library}" has ${result.issues.length} consistency issue(s):\n${result.issues.map((issue) => `- ${issue.icon}: ${issue.problem}`).join('\n')}`,
      issues: result.issues,
    }
  }

  const root = requireWorkspace(exec.cwd)
  const kind = KINDS.includes(args.kind) ? args.kind : 'icon'
  const sizes = Array.isArray(args.sizes) && args.sizes.length > 0
    ? args.sizes.map((value) => Math.round(Number(value))).filter((value) => value >= 8 && value <= 2048)
    : [Math.round(Number(args.size) || 48)]
  if (sizes.length === 0) throw new Error('sizes must contain values between 8 and 2048')
  const styles = args.style ? [String(args.style)] : DEFAULT_STYLES
  for (const style of styles) {
    if (!STYLE_NAMES.includes(style)) throw new Error(`unknown style "${style}"; expected one of ${STYLE_NAMES.join(', ')}`)
  }

  if (kind === 'icon' || kind === 'text') {
    const library = assertLibraryName(args.library ?? 'default')
    const tokens = tokenOverride(args)
    const plan = []

    if (kind === 'text') {
      const label = String(args.text ?? '')
      const geometry = textToParts(label)
      plan.push({
        name: iconNameFor(args, label.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'text'),
        symbol: { parts: geometry.parts, glyphs: geometry.glyphs },
      })
    } else if (typeof args.reference === 'string' && args.reference.length > 0) {
      const reference = await readReference(root, args.reference)
      const derived = reference.kind === 'svg' ? deriveFromSvg(reference.text) : tracePng(reference.data)
      plan.push({
        name: iconNameFor(args, 'reference'),
        symbol: derived.kind === 'svg' ? { parts: [], raw: derived.raw } : { parts: derived.parts },
      })
    } else {
      const list = Array.isArray(args.symbols) ? args.symbols : []
      if (list.length === 0) {
        throw new Error('kind=icon needs symbols (call action=library for the catalog) or reference; kind=text needs text.')
      }
      for (const symbol of list) plan.push({ symbol: String(symbol), variant: args.variant })
    }

    if (args.dry_run) {
      return {
        action,
        summary: `Dry run: would write ${plan.length} icon(s) × ${styles.length} style(s) into ${outputDir}/${library} at ${sizes.join(', ')}px. No files were written.`,
      }
    }

    const files = []
    let last
    for (const size of sizes) {
      for (const item of plan) {
        if (typeof item.symbol === 'string') continue
        const result = await addDerivedIcon({
          root,
          outputDir,
          library,
          symbol: item.symbol,
          name: item.name,
          styles,
          tokens,
          size,
          allowDrift: args.drift === true,
        })
        files.push(...result.written)
        last = result
      }
      const plain = plan.filter((item) => typeof item.symbol === 'string').map((item) => ({ symbol: item.symbol, variant: item.variant }))
      if (plain.length > 0) {
        last = await addIcons({ root, outputDir, library, icons: plain, styles, tokens, size, allowDrift: args.drift === true })
        files.push(...last.written)
      }
    }
    const tokensNow = last.library.tokens
    return {
      action,
      summary: [
        `Wrote ${files.length} SVG file(s) to ${last.directory} (${last.library.icons.length} icons in the library).`,
        `Library tokens: ${tokensNow.grid}px grid, stroke ${tokensNow.strokeWidth}, radius ${tokensNow.radius}%, palette ${tokensNow.palette.primary}/${tokensNow.palette.secondary}/${tokensNow.palette.accent}.`,
        `Styles: ${styles.join(', ')}. Sizes: ${sizes.join(', ')}px.`,
        'Every icon in this library renders from icon-library.json, so later additions stay visually identical.',
      ].join('\n'),
      files: files.map((file) => ({ path: file.path, bytes: 0, style: file.style })),
    }
  }

  const target = assertLibraryName(args.library ?? kind)
  const frame = frameOf(args)
  const name = iconNameFor(args, kind)
  let svg
  if (kind === 'badge') {
    svg = renderBadge({
      label: args.text ?? '',
      value: args.value ?? '',
      color: Array.isArray(args.colors) && args.colors.length > 0 ? args.colors[0] : undefined,
    })
  } else if (kind === 'background') {
    svg = renderBackground({
      width: frame.width ?? 1920,
      height: frame.height ?? 1080,
      colors: args.colors,
      angle: args.angle,
      pattern: args.pattern ?? 'grid',
    })
  } else if (kind === 'og-card') {
    svg = renderOgCard({
      title: args.text ?? 'Title',
      subtitle: args.subtitle,
      site: args.site,
      width: frame.width ?? 1200,
      height: frame.height ?? 630,
      colors: args.colors,
      pattern: args.pattern ?? 'glow',
    })
  } else {
    svg = renderPlaceholder({
      text: args.text ?? 'IMAGE',
      width: frame.width ?? 640,
      height: frame.height ?? 360,
      colors: args.colors,
    })
  }
  const relative = `${outputDir}/${target}/${name}.svg`
  const absolute = workspacePath(root, relative)
  if (args.dry_run) {
    return { action, summary: `Dry run: would write ${relative} (${bytesOf(svg)} bytes). No files were written.` }
  }
  await writeText(root, absolute, svg)
  return {
    action,
    summary: `Wrote ${displayPath(root, absolute)} (${bytesOf(svg)} bytes). Open it in the editor or the right-sidebar Icon gallery.`,
    files: [{ path: displayPath(root, absolute), bytes: bytesOf(svg) }],
  }
}

export { PARAMETERS, OUTPUT, PRESETS, KINDS, SIZES, SYMBOLS }
