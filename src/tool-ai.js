/**
 * `svg_gen_ai` — the model draws, the plugin checks.
 *
 * The plugin never draws an icon. `begin` hands the model a contract (grid,
 * stroke width, corner radius, palette, and finished icons from the same library
 * as style anchors); the model returns SVG; `commit` validates it against that
 * contract and stores it. A rejected commit lists every violation so the model
 * can correct itself in one pass.
 *
 * This split is what makes "the AI draws it" and "the set stays uniform" both
 * true at once: the constraint lives in the check, so the model is free to draw
 * whatever the prompt describes.
 */

import { assertIconName, assertLibraryName, requireWorkspace } from './fsx.js'
import { beginAiDraw, commitAiDraw } from './library-ops.js'
import { describeDrift } from './library-actions.js'
import { describeContract } from './ai-draw.js'
import { STYLE_NAMES, TOKEN_RANGES } from './tokens.js'

const ACTIONS = ['begin', 'commit', 'tokens', 'refs']

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ACTIONS,
      description: 'begin returns the drawing contract to satisfy; commit validates and stores the SVG you drew; tokens reports or checks library style parameters; refs lists uploaded reference images.',
    },
    library: {
      type: 'string',
      description: 'Icon library name. The same name across a product keeps every icon visually consistent.',
    },
    workspace: {
      type: 'string',
      description: 'Optional workspace root to write into. Must be an already-open session workspace or a registered root; defaults to the current session workspace.',
    },
    name: {
      type: 'string',
      description: 'Icon id to create, lowercase letters / digits / "-" (e.g. "user-edit").',
    },
    prompt: {
      type: 'string',
      description: 'What the icon should depict, in the user\'s words. Stored with the icon and included in the contract.',
    },
    svg: {
      type: 'string',
      description: 'The complete <svg> element you drew, including viewBox. Fenced blocks are accepted.',
    },
    styles: {
      type: 'array',
      items: { type: 'string', enum: STYLE_NAMES },
      description: 'Style variants to render from your geometry. Default: outline, filled, duotone.',
    },
    size: {
      type: 'integer',
      description: 'Rendered export size in px (default 48).',
    },
  },
  required: ['action', 'library'],
}

const OUTPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string' },
    summary: { type: 'string' },
    contract: { type: 'string' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { path: { type: 'string' }, style: { type: 'string' } },
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
  },
}

/**
 * Execute one `svg_gen_ai` call.
 *
 * @param {object} args
 * @param {{ cwd?: string, signal?: AbortSignal }} exec
 */
export async function runPictureGenAi(args, exec = {}) {
  const action = String(args.action ?? 'begin')
  if (!ACTIONS.includes(action)) {
    throw new Error(`unknown action "${action}"; expected one of ${ACTIONS.join(', ')}`)
  }
  const root = requireWorkspace(exec.cwd)
  const library = assertLibraryName(args.library)

  if (action === 'begin') {
    const { library: lib, contract } = await beginAiDraw({ root, library, prompt: args.prompt })
    const lines = [
      `Drawing contract for library "${lib.name}" (${lib.icons.length} icons so far).`,
      '',
      describeContract(contract),
      '',
      `Name the icon when you commit: call svg_gen_ai with action="commit", library="${library}", name="<icon-id>", svg="<the svg you drew>".`,
      'If commit rejects it, fix every listed item and commit again.',
    ].join('\n')
    return { action, summary: lines, contract: JSON.stringify(contract) }
  }

  if (action === 'commit') {
    if (typeof args.svg !== 'string' || args.svg.trim().length === 0) {
      throw new Error('commit needs the svg you drew: pass the complete <svg> element.')
    }
    if (typeof args.name !== 'string' || args.name.trim().length === 0) {
      throw new Error('commit needs a name for the icon, e.g. "user-edit".')
    }
    const result = await commitAiDraw({
      root,
      library,
      name: assertIconName(args.name),
      svg: args.svg,
      styles: Array.isArray(args.styles) ? args.styles : undefined,
      size: Math.round(Number(args.size) || 48),
      prompt: args.prompt,
    })
    const tokens = result.library.tokens
    return {
      action,
      summary: [
        `STAGED "${args.name}" for review in library "${library}" — NOT added to the library yet.`,
        `Wrote ${result.written.length} preview file(s) to ${result.directory}.`,
        `Open the Icon library panel: the pending icon shows three style previews; choose 加入图标库 or 丢弃.`,
        `Library parameters: ${tokens.grid}×${tokens.grid} grid, ${tokens.strokeWidth} stroke, ${tokens.radius} radius.`,
        '',
        'VISUAL CHECK (required after every commit): open the outline / filled / duotone files just written and compare them. Confirm the same recognisable silhouette AND the same inner details (e.g. an exclamation bar/dot) are visible in all three. The filled style carves closed contours as negative space — if a detail is missing there, redraw it as a CLOSED shape and commit again. Also confirm the filled outer silhouette keeps its stroke (same colour as the fill, same stroke-width and round joins as outline): it must NOT look smaller or have square corners than the outline style. Check four more things: (1) the FIRST shape is the large closed body, not an open line; (2) inner details (bolt/dot) are optically centred in the body; (3) silhouette-forming parts such as battery caps, plug prongs or antennae appear in the BODY colour overlaid on the shape, NOT knocked out — if they vanished in the filled file, move them before the inner details; (4) the whole icon is centred and fills the safe area — if commit warned about off-centre or too small, redraw bigger/centred so its visual size matches the rest of the library.',
        result.warnings.length > 0 ? `Notes: ${result.warnings.join(' ')}` : '',
      ].filter(Boolean).join('\n'),
      files: result.written.map((file) => ({ path: file.path, style: file.style })),
      warnings: result.warnings,
    }
  }

  if (action === 'tokens') {
    const differences = await describeDrift({ root, library, tokens: {} })
    return {
      action,
      summary: [
        `Library "${library}" style parameters:`,
        ...Object.entries(TOKEN_RANGES).map(([key, range]) => `- ${key}: ${range.min}–${range.max}${range.step ? ` (step ${range.step})` : ''}`),
        differences.length > 0 ? `Outstanding differences: ${differences.join('; ')}` : '',
      ].filter(Boolean).join('\n'),
    }
  }

  // refs: list uploaded reference images so the model knows what it may trace.
  const { listLibraryFiles } = await import('./library-actions.js')
  const files = await listLibraryFiles({ root, library, subdir: 'refs' })
  return {
    action,
    summary: files.length === 0
      ? `Library "${library}" has no uploaded reference images yet. The user can drop or paste one into the panel.`
      : `Reference images in "${library}/refs": ${files.join(', ')}.`,
  }
}

export { PARAMETERS, OUTPUT, ACTIONS }
