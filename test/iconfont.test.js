import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SYMBOLS } from '../src/symbols.js'
import { strokeToFill, flattenPath, tokenizePath, circlePolygon, segmentRectangle } from '../src/outline.js'
import { createLibrary, copyLibrary } from '../src/library-actions.js'
import { assignUnicode, exportLibraryFont, buildSvgFont, buildCss, FONT_FILES } from '../src/iconfont.js'
import { addIcons, addDerivedIcon } from '../src/library-ops.js'
import { emptyLibrary } from '../src/library.js'
import { textToParts } from '../src/text.js'

const workspace = async () => mkdtemp(join(tmpdir(), 'dsh-iconfont-'))

test('path tokenizer expands repeated commands and rejects unknown ones', () => {
  const tokens = tokenizePath('M9 8l-4 4 4 4')
  assert.deepEqual(tokens.map((token) => token.command), ['M', 'l', 'l'])
  // A repeated moveto becomes a lineto, per the SVG grammar.
  const repeated = tokenizePath('M0 0 10 10')
  assert.deepEqual(repeated.map((token) => token.command), ['M', 'L'])
  // Relative h/v carry one argument.
  assert.deepEqual(tokenizePath('h5v-3').map((token) => token.args), [[5], [-3]])
  assert.throws(() => tokenizePath('M0 0 X1 1'), /unsupported path command/)
  assert.throws(() => tokenizePath('M0'), /expected a multiple of 2/)
})

test('flattened paths keep their geometry', () => {
  const line = flattenPath('M0 0L10 0')
  assert.equal(line.length, 1)
  assert.deepEqual(line[0].points, [[0, 0], [10, 0]])

  const closed = flattenPath('M0 0h10v10h-10z')
  assert.equal(closed[0].closed, true)

  // A full circle arc pair must come back as many points around the centre.
  const circle = flattenPath('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')
  assert.ok(circle[0].points.length > 20)
  const xs = circle[0].points.map(([x]) => x)
  const ys = circle[0].points.map(([, y]) => y)
  assert.ok(Math.min(...xs) < 4 && Math.max(...xs) > 20)
  assert.ok(Math.min(...ys) < 4 && Math.max(...ys) > 20)
})

test('every symbol converts to a filled path', () => {
  for (const symbol of SYMBOLS) {
    const fill = strokeToFill({ paths: symbol.parts, strokeWidth: 2 })
    assert.ok(fill.length > 40, `${symbol.id} produced a tiny fill`)
    assert.match(fill, /^M/, `${symbol.id} fill must start with a moveto`)
    assert.match(fill, /Z$/, `${symbol.id} fill must close`)
    // The converted path has to be valid SVG: parsing it back proves it.
    assert.ok(flattenPath(fill).length > 0, `${symbol.id} fill is not parseable`)
  }
})

test('stroke primitives stay inside the stroked band', () => {
  // A horizontal segment centred on y=10 with stroke width 4 spans y 8..12.
  const rect = segmentRectangle([0, 10], [10, 10], 2, 1)
  const ys = rect.map(([, y]) => y)
  assert.ok(Math.min(...ys) >= 7.999 && Math.max(...ys) <= 12.001)
  assert.equal(rect.length, 4)
  // A circle polygon is closed and has the requested radius.
  const circle = circlePolygon(5, 5, 2, 1, 12)
  assert.equal(circle.length, 12)
  for (const [x, y] of circle) assert.ok(Math.abs(Math.hypot(x - 5, y - 5) - 2) < 1e-9)
})

test('code points are stable across exports and extend for new icons', () => {
  const library = emptyLibrary('demo')
  library.icons = [{ id: 'code', symbol: 'code', styles: ['outline'], files: {} }]
  const first = assignUnicode(library)
  assert.equal(first.unicode.code, 0xe001)
  assert.equal(first.changed, true)

  // Re-running with the recorded map changes nothing.
  const again = assignUnicode({ ...library, font: { unicode: first.unicode } })
  assert.equal(again.changed, false)
  assert.equal(again.unicode.code, 0xe001)

  // A new icon takes the next free code point without disturbing the first.
  const grown = {
    ...library,
    icons: [...library.icons, { id: 'cloud', symbol: 'cloud', styles: ['outline'], files: {} }],
    font: { unicode: first.unicode },
  }
  const extended = assignUnicode(grown)
  assert.equal(extended.unicode.code, 0xe001)
  assert.equal(extended.unicode.cloud, 0xe002)
})

test('svg font and css list one entry per glyph', () => {
  const glyphs = [
    { name: 'code', codePoint: 0xe001, d: 'M0 0L10 0Z' },
    { name: 'cloud', codePoint: 0xe002, d: 'M0 0L20 0Z' },
  ]
  const svg = buildSvgFont({ family: 'test-family', glyphs })
  assert.match(svg, /<font id="test-family"/)
  assert.equal((svg.match(/<glyph /g) ?? []).length, 2)
  assert.match(svg, /unicode="&#xe001;"/)
  assert.match(svg, /units-per-em="1000"/)

  const css = buildCss({ family: 'test-family', glyphs })
  assert.match(css, /@font-face/)
  assert.match(css, /\.iconfont-code:before \{ content: "\\e001"; \}/)
  assert.match(css, /\.iconfont-cloud:before/)
})

test('library create, copy and export run end to end', async () => {
  const root = await workspace()
  try {
    await createLibrary({ root, name: 'seed' })
    await addIcons({
      root,
      library: 'seed',
      icons: [{ symbol: 'code' }, { symbol: 'cloud' }],
      styles: ['outline', 'filled'],
      size: 48,
    })

    // Copy keeps the tokens and every icon file, under new paths.
    const copied = await copyLibrary({ root, from: 'seed', to: 'copied' })
    assert.equal(copied.copied, 2)
    const copiedFiles = await readdir(join(root, 'assets', 'svg-gen', 'copied'))
    assert.ok(copiedFiles.includes('code.outline.svg'))
    assert.ok(copiedFiles.includes('cloud.filled.svg'))

    const sourceManifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'seed', 'icon-library.json'), 'utf8'))
    const copyManifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'copied', 'icon-library.json'), 'utf8'))
    assert.deepEqual(copyManifest.tokens, sourceManifest.tokens)
    for (const icon of copyManifest.icons) {
      for (const file of Object.values(icon.files)) {
        assert.match(file, /^assets\/svg-gen\/copied\//)
      }
    }

    // Export writes every format and records the code points.
    const exported = await exportLibraryFont({ root, library: 'copied' })
    assert.equal(exported.glyphs, 2)
    const fontDir = join(root, 'assets', 'svg-gen', 'copied', 'iconfont')
    const fontFiles = await readdir(fontDir)
    for (const name of [FONT_FILES.svg, FONT_FILES.ttf, FONT_FILES.css, FONT_FILES.html, FONT_FILES.json]) {
      assert.ok(fontFiles.includes(name), `missing ${name}`)
    }
    const ttf = await readFile(join(fontDir, FONT_FILES.ttf))
    assert.equal(ttf.subarray(0, 4).toString('hex'), '00010000', 'TTF magic')
    if (fontFiles.includes(FONT_FILES.woff)) {
      const woff = await readFile(join(fontDir, FONT_FILES.woff))
      assert.equal(woff.subarray(0, 4).toString('ascii'), 'wOFF')
    }

    const manifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'copied', 'icon-library.json'), 'utf8'))
    // Code points follow the manifest's id order, so both are assigned and distinct.
    const assigned = Object.values(manifest.font.unicode).sort()
    assert.deepEqual(assigned, [0xe001, 0xe002])
    assert.ok(manifest.font.unicode.code >= 0xe001)
    assert.ok(manifest.font.unicode.cloud >= 0xe001)
    assert.notEqual(manifest.font.unicode.code, manifest.font.unicode.cloud)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('repeating an export keeps earlier code points stable', async () => {
  const root = await workspace()
  try {
    await addIcons({ root, library: 'stable', icons: [{ symbol: 'code' }], styles: ['outline'] })
    const first = await exportLibraryFont({ root, library: 'stable' })
    const firstManifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'stable', 'icon-library.json'), 'utf8'))
    const originalCode = firstManifest.font.unicode.code

    await addIcons({ root, library: 'stable', icons: [{ symbol: 'cloud' }], styles: ['outline'] })
    const second = await exportLibraryFont({ root, library: 'stable' })

    const manifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'stable', 'icon-library.json'), 'utf8'))
    // The icon that was already exported must not move to a new code point.
    assert.equal(manifest.font.unicode.code, originalCode)
    assert.ok(manifest.font.unicode.cloud >= 0xe001)
    assert.notEqual(manifest.font.unicode.cloud, originalCode)
    assert.equal(first.family, second.family)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('derived icons export from their stored geometry', async () => {
  const root = await workspace()
  try {
    await addIcons({ root, library: 'derived', icons: [{ symbol: 'code' }], styles: ['outline'] })
    // A wordmark has no symbol id, so its geometry must come from the manifest.
    const geometry = textToParts('AB')
    await addDerivedIcon({
      root,
      library: 'derived',
      symbol: { parts: geometry.parts, glyphs: geometry.glyphs },
      name: 'ab',
      styles: ['outline'],
    })
    const exported = await exportLibraryFont({ root, library: 'derived' })
    assert.equal(exported.glyphs, 2)

    // The manifest really holds the geometry, not just the name.
    const manifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'derived', 'icon-library.json'), 'utf8'))
    const wordmark = manifest.icons.find((icon) => icon.id === 'ab')
    assert.equal(wordmark.symbol, 'derived')
    assert.ok(Array.isArray(wordmark.geometry.parts) && wordmark.geometry.parts.length > 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('icons without stored geometry fail with an actionable message', async () => {
  const root = await workspace()
  try {
    // Write a manifest by hand that claims a derived icon without geometry, the
    // shape an older build produced.
    await addIcons({ root, library: 'legacy', icons: [{ symbol: 'code' }], styles: ['outline'] })
    const manifestPath = join(root, 'assets', 'svg-gen', 'legacy', 'icon-library.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    manifest.icons.push({ id: 'old', symbol: 'derived', styles: ['outline'], files: {} })
    await writeFile(manifestPath, JSON.stringify(manifest), 'utf8')

    await assert.rejects(
      exportLibraryFont({ root, library: 'legacy' }),
      /geometry was not recorded/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('actions refuse invalid names and destructive combinations', async () => {
  const root = await workspace()
  try {
    await assert.rejects(createLibrary({ root, name: 'Bad Name' }), /must be lowercase/)
    await createLibrary({ root, name: 'once' })
    await assert.rejects(createLibrary({ root, name: 'once' }), /already exists/)
    await assert.rejects(copyLibrary({ root, from: 'once', to: 'once' }), /same library/)
    await assert.rejects(copyLibrary({ root, from: 'missing', to: 'other' }), /does not exist/)
    // An empty library has nothing to put in a font.
    await assert.rejects(exportLibraryFont({ root, library: 'once' }), /no icons yet/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
