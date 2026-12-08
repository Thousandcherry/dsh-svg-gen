import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildContract, describeContract, validateIconSvg, unwrapSvg, extractCoordinates, shapeToPath } from '../src/ai-draw.js'
import {
  beginAiDraw, commitAiDraw, updateLibraryTokens, updateIconPalette,
  acceptPendingIcon, discardPendingIcon, listPendingIcons,
} from '../src/library-ops.js'
import { readJson } from '../src/fsx.js'
import { createLibrary } from '../src/library-actions.js'
import { emptyLibrary, readLibrary } from '../src/library.js'
import { normalizeTokens } from '../src/tokens.js'

const workspace = async () => mkdtemp(join(tmpdir(), 'dsh-ai-draw-'))
const readLibraryJson = (root, name) => readJson(root, join(root, 'assets', 'svg-gen', name, 'icon-library.json'))

const GOOD_SVG = (grid, stroke) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${grid} ${grid}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v4M12 16v4M4 12h4M16 12h4"/><circle cx="12" cy="12" r="5"/></svg>`

test('path coordinates respect relative and absolute commands', () => {
  assert.deepEqual(extractCoordinates('M12 4v4'), [[12, 4], [12, 8]])
  // A second moveto restarts the subpath rather than continuing from where v ended.
  assert.deepEqual(extractCoordinates('M12 4v4M12 16v4'), [[12, 4], [12, 8], [12, 16], [12, 20]])
  // Uppercase H/V are absolute even though their lowercase forms are relative.
  assert.deepEqual(extractCoordinates('M2 2H22V22H2z'), [[2, 2], [22, 2], [22, 22], [2, 22]])
  // Arc radii and flags are not positions; only the endpoint is.
  assert.deepEqual(extractCoordinates('M12 3a9 9 0 1 0 0 18'), [[12, 3], [12, 21]])
  // A leading zero must not be swallowed (this is what let off-grid shapes pass).
  assert.deepEqual(extractCoordinates('M0 0L30 30'), [[0, 0], [30, 30]])
})

test('the contract states the drawing rules and carries anchors', () => {
  const library = emptyLibrary('demo')
  library.icons = [
    { id: 'a', symbol: 'ai', geometry: { parts: ['M4 4h16'] } },
    { id: 'b', symbol: 'ai', geometry: { parts: ['M6 6h12'] } },
  ]
  const contract = buildContract({ library, prompt: '一个齿轮' })
  assert.equal(contract.grid, 24)
  assert.equal(contract.viewBox, '0 0 24 24')
  assert.equal(contract.strokeWidth, 2)
  assert.deepEqual(contract.activeArea, { min: 1, max: 23, size: 22 })
  assert.equal(contract.request, '一个齿轮')
  // Existing icons are the strongest consistency signal, so they must be there.
  assert.equal(contract.anchors.length, 2)
  assert.equal(contract.anchors[0].name, 'a')

  const text = describeContract(contract)
  assert.match(text, /24×24 grid/)
  assert.match(text, /Stroke weight must be exactly 2/)
  assert.match(text, /Forbidden: text, gradient/)
  assert.match(text, /- a: M4 4h16/)
  // Ant Design spec: one reusable contour, uniform weight, flat and simple,
  // and the duotone colours are explained so the three styles stay consistent.
  assert.match(text, /ONE monochrome contour/)
  assert.match(text, /Ant Design icon spec/)
  assert.match(text, /safe area/)
  assert.match(text, /secondary/)
})

test('icon spec preset is folded into the contract', () => {
  const base = emptyLibrary('spec-lib')
  base.tokens.iconSpec = 'lucide'
  const contract = buildContract({ library: base })
  assert.equal(contract.iconSpec, 'lucide')
  assert.equal(contract.iconSpecName, 'Lucide')
  const text = describeContract(contract)
  assert.match(text, /Style convention: Lucide/)
  assert.match(text, /Lucide icon spec/)
  // An unknown id falls back to the default spec instead of throwing.
  base.tokens.iconSpec = 'nope'
  assert.equal(buildContract({ library: base }).iconSpec, 'antd')
})

test('contract asks for closed details so the filled style keeps them visible', () => {
  const text = describeContract(buildContract({ library: emptyLibrary('x') }))
  assert.match(text, /CLOSED shape/)
  assert.match(text, /filled style/)
  // Style selection: only icons with a large closed silhouette get filled/duotone.
  assert.match(text, /STYLE SELECTION/)
  assert.match(text, /styles=\["outline"\] only/)
  assert.match(text, /inverted to the hole colour INCLUDING its stroke/)
  // A closed outer contour keeps its stroke in the filled style, or the
  // silhouette shrinks and loses its rounded corners versus outline.
  assert.match(text, /FILLED OUTER CONTOUR/)
  assert.match(text, /keeps its border after filling/)
  // New rules: order, centring, and silhouette parts overlay in filled.
  assert.match(text, /FIRST SHAPE = OUTER CONTOUR/)
  assert.match(text, /INNER DETAIL CENTRING/)
  assert.match(text, /SILHOUETTE PARTS OVERLAY, NOT CARVE/)
  assert.match(text, /CENTRE AND SAFE AREA/)
})

test('validation warns when an icon is off-centre or too small for the safe area', () => {
  const low = validateIconSvg({ svg: '<svg viewBox="0 0 24 24"><path d="M4 10h16v10H4z"/></svg>', tokens: normalizeTokens({}) })
  assert.ok(low.ok, 'off-centre is a warning, not an error')
  assert.ok(low.warnings.some((w) => /off-centre/.test(w)), 'should warn about low placement')
  assert.ok(low.warnings.some((w) => /span/.test(w)), 'should warn about insufficient coverage')
})

test('circle/rect details become closed paths so the filled style keeps them', () => {
  assert.match(shapeToPath('circle', { cx: '12', cy: '18', r: '1' }), /^M11 18a1 1/)
  assert.match(shapeToPath('rect', { x: '11', y: '10', width: '2', height: '5' }), /^M11 10h2v5h-2z$/)
  // A validator run over a warning icon with a <circle> dot collects both parts.
  const svg = '<svg viewBox="0 0 24 24"><path d="M12 4L22 20H2Z"/><path d="M11 10h2v5h-2z"/><circle cx="12" cy="18" r="1"/></svg>'
  const result = validateIconSvg({ svg, tokens: normalizeTokens({}) })
  assert.equal(result.ok, true, result.errors.join('; '))
  assert.equal(result.geometry.parts.length, 3)
})

test('the fenced-block extractor finds the document', () => {
  const svg = GOOD_SVG(24, 2)
  assert.equal(unwrapSvg(`Here you go:\n\`\`\`svg\n${svg}\n\`\`\`\nHope that helps.`), svg)
  assert.equal(unwrapSvg(`  ${svg}  `), svg)
  assert.equal(unwrapSvg('no markup here'), '')
})

test('validation accepts a spec-conforming icon', () => {
  const tokens = normalizeTokens({})
  const result = validateIconSvg({ svg: GOOD_SVG(24, 2), tokens })
  assert.equal(result.ok, true, result.errors.join('; '))
  assert.equal(result.errors.length, 0)
  // The <circle> detail is now collected too, not just the <path>.
  assert.equal(result.geometry.parts.length, 2)
})

test('validation rejects every way an icon can drift from the library', () => {
  const tokens = normalizeTokens({})
  const cases = [
    ['wrong viewBox size', '<svg viewBox="0 0 48 48"><path d="M12 4v4"/></svg>', /grid is 24×24/],
    ['missing viewBox', '<svg><path d="M12 4v4"/></svg>', /needs viewBox/],
    ['wrong stroke width', '<svg viewBox="0 0 24 24"><path d="M12 4v4" stroke-width="3"/></svg>', /stroke-width must be 2/],
    ['forbidden text', '<svg viewBox="0 0 24 24"><text x="2" y="2">A</text><path d="M12 4v4"/></svg>', /<text> is not allowed/],
    ['gradient', '<svg viewBox="0 0 24 24"><path d="M12 4v4" fill="url(#g)"/></svg>', /Gradient paint is not allowed/],
    ['foreign colour', '<svg viewBox="0 0 24 24"><path d="M12 4v4" stroke="#ff00ff"/></svg>', /palette/],
    ['no shape', '<svg viewBox="0 0 24 24"></svg>', /no drawable shape/],
    ['off the grid', '<svg viewBox="0 0 24 24"><path d="M0 0L30 30"/></svg>', /must stay between 1 and 23/],
    ['oversized radius', '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="8"/><path d="M2 2h20"/></svg>', /Corner radius must not exceed 2/],
  ]
  for (const [label, svg, pattern] of cases) {
    const result = validateIconSvg({ svg, tokens })
    assert.equal(result.ok, false, `${label} should have been rejected`)
    assert.ok(
      result.errors.some((error) => pattern.test(error)),
      `${label}: expected ${pattern}, got ${JSON.stringify(result.errors)}`,
    )
  }
})

test('an off-half-unit coordinate is a warning, not a failure', () => {
  const tokens = normalizeTokens({})
  const result = validateIconSvg({ svg: '<svg viewBox="0 0 24 24"><path d="M12.3 4.1L20.7 20.9"/></svg>', tokens })
  assert.equal(result.ok, true, result.errors.join('; '))
  assert.ok(result.warnings.some((warning) => /half-unit/.test(warning)))
})

test('commit stages three style variants; only accept adds to the library', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    const staged = await commitAiDraw({ root, library: 'app', name: 'gear', svg: GOOD_SVG(24, 2), prompt: '一个齿轮' })
    assert.equal(staged.written.length, 3)
    // Staging leaves the library untouched.
    const before = await readLibraryJson(root, 'app')
    assert.equal(before.icons.length, 0)
    const pendingFiles = await readdir(join(root, 'assets', 'svg-gen', 'app', 'pending'))
    for (const style of ['outline', 'filled', 'duotone']) {
      assert.ok(pendingFiles.includes(`gear.${style}.svg`), `missing staged ${style}`)
    }
    const accepted = await acceptPendingIcon({ root, library: 'app', name: 'gear' })
    assert.equal(accepted.library.icons.length, 1)
    const icon = accepted.library.icons[0]
    assert.equal(icon.source, 'ai')
    assert.equal(icon.prompt, '一个齿轮')
    assert.ok(icon.geometry.parts.length > 0)
    // Pending files are cleared on accept.
    assert.deepEqual(await listPendingIcons({ root, library: 'app' }), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('discard removes a staged icon without adding it', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    await commitAiDraw({ root, library: 'app', name: 'gear', svg: GOOD_SVG(24, 2) })
    await discardPendingIcon({ root, library: 'app', name: 'gear' })
    assert.equal((await readLibraryJson(root, 'app')).icons.length, 0)
    assert.deepEqual(await listPendingIcons({ root, library: 'app' }), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('commit rejects a drifting icon with an actionable message', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    await assert.rejects(
      commitAiDraw({ root, library: 'app', name: 'bad', svg: '<svg viewBox="0 0 24 24"><path d="M12 4v4" stroke-width="3"/></svg>' }),
      (error) => {
        assert.match(error.message, /does not meet the library contract/)
        assert.match(error.message, /stroke-width must be 2/)
        return true
      },
    )
    // Nothing was written by the rejected attempt.
    const files = await readdir(join(root, 'assets', 'svg-gen', 'app'))
    assert.ok(!files.some((name) => name.startsWith('bad.')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('changing library tokens marks model-drawn icons stale', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    await commitAiDraw({ root, library: 'app', name: 'gear', svg: GOOD_SVG(24, 2) })
    await acceptPendingIcon({ root, library: 'app', name: 'gear' })
    const result = await updateLibraryTokens({ root, library: 'app', tokens: { strokeWidth: 1.5 } })
    assert.equal(result.changed, true)
    assert.equal(result.library.tokens.strokeWidth, 1.5)
    // A model-drawn shape cannot be redrawn locally, so it is flagged instead.
    assert.deepEqual(result.stale, ['gear'])
    assert.deepEqual(result.redrawn, [])
    assert.equal(result.library.icons[0].stale, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('symbol icons are redrawn under new tokens', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    const { addIcons } = await import('../src/library-ops.js')
    await addIcons({ root, library: 'app', icons: [{ symbol: 'code' }], styles: ['outline'] })
    const result = await updateLibraryTokens({ root, library: 'app', tokens: { strokeWidth: 1.5 } })
    assert.deepEqual(result.redrawn, ['code'])
    assert.deepEqual(result.stale, [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an icon may retune its palette but not its geometry', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    await commitAiDraw({ root, library: 'app', name: 'gear', svg: GOOD_SVG(24, 2) })
    await acceptPendingIcon({ root, library: 'app', name: 'gear' })
    const result = await updateIconPalette({ root, library: 'app', name: 'gear', palette: { primary: '#111827' } })
    assert.equal(result.palette.primary, '#111827')
    // The library keeps its own palette; only the icon is overridden.
    assert.notEqual(result.library.tokens.palette.primary, '#111827')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the begin action reports the contract to the model', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'app' })
    const { contract, library } = await beginAiDraw({ root, library: 'app', prompt: '一个齿轮' })
    assert.equal(contract.request, '一个齿轮')
    assert.equal(library.icons.length, 0)
    assert.equal(contract.anchors.length, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the manifest keeps the new per-icon fields through a round trip', () => {
  const raw = {
    tokens: {},
    icons: [{
      id: 'gear',
      symbol: 'ai',
      source: 'ai',
      prompt: '一个齿轮',
      stale: true,
      palette: { primary: '#111827' },
      styles: ['outline'],
      files: { outline: 'assets/svg-gen/app/gear.outline.svg' },
      geometry: { parts: ['M4 4h16'] },
    }],
  }
  const library = readLibrary(raw, 'app')
  const icon = library.icons[0]
  assert.equal(icon.source, 'ai')
  assert.equal(icon.prompt, '一个齿轮')
  assert.equal(icon.stale, true)
  assert.deepEqual(icon.palette, { primary: '#111827' })
})
