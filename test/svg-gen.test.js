import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SYMBOLS, resolveSymbol, symbolCatalog } from '../src/symbols.js'
import { STYLE_NAMES, normalizeTokens, DEFAULT_TOKENS, withPalette, TOKEN_RANGES, activeArea } from '../src/tokens.js'
import { renderIcon } from '../src/icon-style.js'
import { textToParts, textAdvance, SUPPORTED_TEXT } from '../src/text.js'
import { deriveFromSvg } from '../src/reference.js'
import { renderBadge, renderBackground, renderOgCard, renderPlaceholder } from '../src/templates.js'
import { runPictureGen } from '../src/tool.js'
import { diffTokens } from '../src/library.js'

const XML_OK = /^<!--.*-->\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/

test('every symbol declares geometry and renders in all styles', () => {
  assert.ok(SYMBOLS.length >= 30, `expected a useful catalog, got ${SYMBOLS.length}`)
  const tokens = normalizeTokens({})
  for (const [id, label] of symbolCatalog().map((symbol) => [symbol.id, symbol.label])) {
    assert.equal(typeof label, 'string')
    const symbol = resolveSymbol(id)
    assert.ok(Array.isArray(symbol.parts) && symbol.parts.length > 0, `${id} has no parts`)
    for (const style of STYLE_NAMES) {
      const svg = renderIcon({ symbol, style, tokens, size: 48, title: id })
      assert.match(svg, XML_OK, `${id}/${style} header`)
      assert.match(svg, /viewBox="0 0 48 48"/)
      // Geometry must never interpolate raw model text.
      assert.ok(!svg.includes('undefined'), `${id}/${style} emitted undefined`)
    }
  }
})

test('filled style colours the outer silhouette and knocks out inner details', () => {
  const tokens = normalizeTokens({})
  // Warning icon: outer triangle, closed exclamation bar, closed dot.
  const symbol = { parts: ['M12 4L22 20H2Z', 'M11 10h2v5h-2z', 'M11 17a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z'] }
  const filled = renderIcon({ symbol, style: 'filled', tokens, size: 48 })
  const body = tokens.palette[tokens.filled.body]
  const hole = tokens.palette[tokens.filled.hole]
  // The outer triangle sits in a group filled with the body colour (not a solid square tile).
  assert.ok(new RegExp(`fill="${body}"[^>]*><path d="${symbol.parts[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(filled),
    'outer contour should be filled with the body colour')
  assert.ok(filled.includes(`fill="${hole}"`), 'inner details should be knocked out with the hole colour')
  assert.doesNotMatch(filled, /<path d="M8\.72 2h30\.56/, 'filled style must not fill the whole squircle tile')
  for (const part of symbol.parts.slice(1)) assert.ok(filled.includes(part), `detail ${part} should survive`)
  // Closed inner details are also stroked in the hole colour, so their border
  // flips together with the fill and reads the same size as in outline.
  const holeStrokeGroups = [...filled.matchAll(new RegExp(`fill="${hole}"`, 'g'))].length
  assert.ok(/stroke="#FFFFFF"[^>]*><path d="M11 10h2v5h-2z"/.test(filled)
    || filled.includes(`stroke="${hole}"`),
  'closed inner details should be stroked in the hole colour too')
  // The closed outer contour keeps its stroke after filling: same colour as the
  // fill, same width and round joins as outline, so the silhouette keeps its
  // half-stroke outer edge and rounded corners instead of looking smaller.
  const outerGroup = new RegExp(`fill="${body}" stroke="${body}" stroke-width="2"[^>]*stroke-linejoin="round"[^>]*><path d="M12 4L22 20H2Z"`)
  assert.match(filled, outerGroup, 'filled outer contour must keep a body-coloured stroke with round joins')
})

test('outline style uses the primary colour by default', () => {
  const tokens = normalizeTokens({})
  assert.equal(tokens.outline.color, 'primary', 'outline default should follow primary, not ink')
  const svg = renderIcon({ symbol: { parts: ['M3 11L12 4L21 11V20H3Z'] }, style: 'outline', tokens })
  const primary = tokens.palette.primary
  assert.ok(svg.includes(`stroke="${primary}"`), 'outline stroke should use the primary colour')
})

test('knockout off paints filled details with the configurable base colour', () => {
  const tokens = normalizeTokens({ knockout: false, palette: { base: '#FF0000' } })
  assert.equal(tokens.knockout, false, 'knockout should be a boolean token')
  assert.equal(tokens.palette.base, '#FF0000')
  const symbol = { parts: ['M3 7h15v10H3z', 'M12 9l-3 4h3v4l4-6h-3v-2z'] }
  const filled = renderIcon({ symbol, style: 'filled', tokens })
  assert.ok(filled.includes('stroke="#FF0000"'), 'details should be painted with base, not carved')
  assert.ok(!filled.includes('stroke="#FFFFFF"'), 'no white cutout when knockout is off')
})

test('filled overlays silhouette parts and carves only inner details', () => {
  const tokens = normalizeTokens({})
  const body = tokens.palette[tokens.filled.body]
  const hole = tokens.palette[tokens.filled.hole]
  // Battery: closed body, a cap that sticks out past the body, and a bolt inside.
  const symbol = {
    parts: [
      'M3 7h15v10H3z',       // body, bounds x3..18 y7..17
      'M19 10h2v4h-2z',      // cap, OUTSIDE the body -> overlay
      'M12 9l-3 4h3v4l4-6h-3v-2z', // bolt, INSIDE -> carve
    ],
  }
  const filled = renderIcon({ symbol, style: 'filled', tokens })
  // Cap must be drawn in the body colour, not knocked out with the hole colour.
  assert.ok(
    new RegExp(`stroke="${body}"[^>]*><path d="M19 10h2v4h-2z"`).test(filled),
    'silhouette cap should overlay in the body colour',
  )
  // Bolt must be knocked out in the hole colour (fill + stroke).
  assert.ok(filled.includes(`fill="${hole}"`), 'inner bolt should be carved')
  assert.ok(
    new RegExp(`stroke="${hole}"[^>]*><path d="M12 9l-3 4h3v4l4-6h-3v-2z"`).test(filled),
    'inner bolt should be stroked with the hole colour',
  )
})

test('unknown symbol and variant fail with an actionable message', () => {
  assert.throws(() => resolveSymbol('nope'), /Unknown symbol "nope"/)
  assert.throws(() => resolveSymbol('code', 'nope'), /variants/)
})

test('style tokens are normalized and clamped', () => {
  const tokens = normalizeTokens({ strokeWidth: 99, radius: -4, tile: 'hexagon', palette: { primary: 'red', secondary: '#123456' } })
  // Ranges follow the iconfont drawing spec: stroke 1–4, radius 0–4 units.
  assert.equal(tokens.strokeWidth, TOKEN_RANGES.strokeWidth.max)
  assert.equal(tokens.radius, 0)
  assert.equal(tokens.tile, DEFAULT_TOKENS.tile)
  assert.equal(tokens.palette.primary, DEFAULT_TOKENS.palette.primary)
  assert.equal(tokens.palette.secondary, '#123456')

  // Stroke and radius are grid-relative, so a different grid does not rescale them.
  const scaled = normalizeTokens({ grid: 32, strokeWidth: 2, radius: 2 })
  assert.equal(scaled.strokeWidth, 2, 'stroke is in grid units, not rescaled')
  assert.equal(scaled.radius, 2, 'radius is in grid units, not rescaled')

  // The default grid and safe border match the spec: 24 grid, 1 gap, 22 active.
  const defaults = normalizeTokens({})
  assert.equal(defaults.grid, 24)
  assert.equal(defaults.padding, 1)
  assert.deepEqual(activeArea(defaults), { min: 1, max: 23, size: 22 })
})

test('palette override keeps every other token', () => {
  const base = normalizeTokens({})
  const next = withPalette(base, { primary: '#ff0000' })
  assert.equal(next.palette.primary, '#ff0000')
  assert.equal(next.strokeWidth, base.strokeWidth)
})

test('diffTokens reports only fields that change the rendering', () => {
  const base = normalizeTokens({})
  assert.deepEqual(diffTokens(base, base, ['outline', 'filled', 'duotone']), [])
  const paletteDrift = { ...base, palette: { ...base.palette, primary: '#000000' } }
  assert.equal(diffTokens(base, paletteDrift, ['outline']).length, 1)
  // The tile shape is invisible in the outline style.
  const tileDrift = { ...base, tile: 'circle' }
  assert.deepEqual(diffTokens(base, tileDrift, ['outline']), [])
  assert.equal(diffTokens(base, tileDrift, ['filled']).length, 1)
})

test('text wordmarks convert to centred glyph groups', () => {
  const one = textToParts('A')
  assert.equal(one.glyphs.length, 1)
  assert.match(one.glyphs[0].transform, /^translate\(/)
  const many = textToParts('ABCDEFGH')
  assert.equal(many.glyphs.length, 8)
  assert.ok(textAdvance('ABCDEFGH') >= 18)
  // A CJK character has no built-in glyph and must be rejected, not dropped.
  assert.throws(() => textToParts(String.fromCharCode(0x4E2D)), /no built-in glyph/)
  assert.throws(() => textToParts(''), /must not be empty/)
  assert.throws(() => textToParts('ABCDEFGHI'), /too long/)
  assert.ok(SUPPORTED_TEXT.includes('A') && SUPPORTED_TEXT.includes('-'))
})

test('reference SVG is mapped onto the 24 grid', () => {
  const derived = deriveFromSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/></svg>')
  assert.match(derived.raw, /^<g transform="translate\(0 0\) scale\(0\.5\)">/)
  assert.ok(derived.raw.includes('<circle'))
  assert.throws(() => deriveFromSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), /no drawing elements/)
})

test('templates render valid SVG documents', () => {
  assert.match(renderBadge({ label: 'build', value: 'passing' }), XML_OK)
  assert.match(renderBackground({ width: 640, height: 360, pattern: 'dots' }), XML_OK)
  assert.match(renderOgCard({ title: 'Title & <b>' }), /Title &amp; &lt;b&gt;/)
  assert.match(renderPlaceholder({ text: 'AVATAR', width: 120, height: 80 }), XML_OK)
  assert.throws(() => renderBadge({ label: '', value: '' }), /must not be empty/)
})

test('generation pins the library style and refuses drift', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-svg-gen-'))
  try {
    const created = await runPictureGen(
      { action: 'generate', symbols: ['code', 'database'], library: 'demo', sizes: [48, 128] },
      { cwd },
    )
    assert.match(created.summary, /Wrote 12 SVG file\(s\)/)
    const files = await readdir(join(cwd, 'assets', 'svg-gen', 'demo'))
    assert.ok(files.includes('icon-library.json'))
    assert.ok(files.includes('code.filled.svg'))

    const manifest = JSON.parse(await readFile(join(cwd, 'assets', 'svg-gen', 'demo', 'icon-library.json'), 'utf8'))
    assert.equal(manifest.schema, 1)
    assert.equal(manifest.tokens.strokeWidth, 2)
    assert.equal(manifest.icons.length, 2)

    await assert.rejects(
      runPictureGen({ action: 'generate', symbols: ['rocket'], library: 'demo', colors: ['#111111', '#222222'] }, { cwd }),
      /already fixes its look/,
    )

    // Adding to the same library inherits the stored tokens.
    const again = await runPictureGen({ action: 'generate', symbols: ['cloud'], library: 'demo', size: 32 }, { cwd })
    assert.match(again.summary, /stroke 2/)
    const audit = await runPictureGen({ action: 'audit', library: 'demo' }, { cwd })
    assert.match(audit.summary, /is consistent: 3 icons/)
    assert.equal(audit.issues.length, 0)

    const listed = await runPictureGen({ action: 'library' }, { cwd })
    assert.match(listed.summary, /demo: 3 icons/)

    const dry = await runPictureGen({ action: 'generate', symbols: ['user'], library: 'demo', dry_run: true }, { cwd })
    assert.match(dry.summary, /Dry run/)
    const afterDry = await readdir(join(cwd, 'assets', 'svg-gen', 'demo'))
    assert.ok(!afterDry.includes('user.outline.svg'))
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('two cwd values keep their libraries isolated', async () => {
  const cwdA = await mkdtemp(join(tmpdir(), 'dsh-svg-a-'))
  const cwdB = await mkdtemp(join(tmpdir(), 'dsh-svg-b-'))
  try {
    await runPictureGen({ action: 'generate', symbols: ['rocket'], library: 'same', size: 48 }, { cwd: cwdA })
    await runPictureGen({ action: 'generate', symbols: ['cloud'], library: 'same', size: 48 }, { cwd: cwdB })

    const filesA = await readdir(join(cwdA, 'assets', 'svg-gen', 'same'))
    const filesB = await readdir(join(cwdB, 'assets', 'svg-gen', 'same'))
    assert.ok(filesA.includes('rocket.outline.svg'), 'workspace A should hold its own icon')
    assert.ok(!filesA.includes('cloud.outline.svg'), 'workspace A must not see workspace B icons')
    assert.ok(filesB.includes('cloud.outline.svg'), 'workspace B should hold its own icon')
    assert.ok(!filesB.includes('rocket.outline.svg'), 'workspace B must not see workspace A icons')

    const manifestA = JSON.parse(await readFile(join(cwdA, 'assets', 'svg-gen', 'same', 'icon-library.json'), 'utf8'))
    const manifestB = JSON.parse(await readFile(join(cwdB, 'assets', 'svg-gen', 'same', 'icon-library.json'), 'utf8'))
    assert.deepEqual(manifestA.icons.map((icon) => icon.id), ['rocket'])
    assert.deepEqual(manifestB.icons.map((icon) => icon.id), ['cloud'])
  } finally {
    await rm(cwdA, { recursive: true, force: true })
    await rm(cwdB, { recursive: true, force: true })
  }
})

test('generation rejects paths and names that leave the workspace', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-svg-gen-'))
  try {
    await assert.rejects(
      runPictureGen({ action: 'generate', kind: 'placeholder', library: '../evil' }, { cwd }),
      /library name/,
    )
    await assert.rejects(runPictureGen({ action: 'generate', symbols: [] }, { cwd }), /needs symbols/)
    await assert.rejects(runPictureGen({ action: 'generate' }, {}), /workspace/)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('text and template kinds write into their own folders', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-svg-gen-'))
  try {
    const text = await runPictureGen({ action: 'generate', kind: 'text', text: 'API', library: 'brand' }, { cwd })
    assert.match(text.summary, /Wrote 3 SVG file/)
    const badge = await runPictureGen({ action: 'generate', kind: 'badge', text: 'build', value: 'passing' }, { cwd })
    assert.match(badge.files[0].path, /assets\/svg-gen\/badge\/badge\.svg/)
    const card = await runPictureGen({ action: 'generate', kind: 'og-card', text: 'Hello', preset: 'og-card' }, { cwd })
    const content = await readFile(join(cwd, 'assets', 'svg-gen', 'og-card', 'og-card.svg'), 'utf8')
    assert.match(content, /width="1200" height="630"/)
    const dimensions = /width="([0-9]+)" height="([0-9]+)"/.exec(content)
    assert.equal(dimensions[1], '1200')
    assert.equal(dimensions[2], '630')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})


