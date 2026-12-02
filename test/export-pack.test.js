/**
 * Timestamped iconfont export: the .zip must contain the font files plus
 * recoloured / resized SVG copies, while the library's own icons stay untouched.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

import { createLibrary } from '../src/library-actions.js'
import { addAiIcon } from '../src/library-ops.js'
import { buildExportPack } from '../src/export-pack.js'
import { makeZip } from '../src/zip.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-pg-pack-'))
  try { await fn(root) } finally { await rm(root, { recursive: true, force: true }) }
}

async function seed(root) {
  await createLibrary({ root, name: 'app-ui' })
  await addAiIcon({ root, library: 'app-ui', name: 'api', geometry: { parts: ['M12 3v18', 'M3 12h18'], holes: [] } })
  return join(root, 'assets', 'svg-gen', 'app-ui')
}

/** Read the local-file headers of a small zip and return {name: text} entries. */
function readZip(buffer) {
  const out = {}
  let i = 0
  while (i + 30 <= buffer.length && buffer.readUInt32LE(i) === 0x04034b50) {
    const method = buffer.readUInt16LE(i + 8)
    const compSize = buffer.readUInt32LE(i + 18)
    const nameLen = buffer.readUInt16LE(i + 26)
    const extraLen = buffer.readUInt16LE(i + 28)
    const name = buffer.toString('utf8', i + 30, i + 30 + nameLen)
    const start = i + 30 + nameLen + extraLen
    const raw = buffer.subarray(start, start + compSize)
    out[name] = method === 8 ? inflateRawSync(raw).toString('utf8') : raw.toString('utf8')
    i = start + compSize
  }
  return out
}

test('makeZip produces a readable archive with deflated entries', () => {
  const buf = makeZip([
    { name: 'a.txt', data: 'hello' },
    { name: 'dir/b.txt', data: Buffer.from('world') },
  ])
  assert.equal(buf.readUInt32LE(0), 0x04034b50)
  const files = readZip(buf)
  assert.equal(files['a.txt'], 'hello')
  assert.equal(files['dir/b.txt'], 'world')
})

test('buildExportPack keeps originals and applies size/colour to packaged SVGs', async () => {
  await withRoot(async (root) => {
    const dir = await seed(root)
    const original = await readFile(join(dir, 'api.outline.svg'), 'utf8')

    const result = await buildExportPack({ root, library: 'app-ui', size: 64, color: '#2563EB' })
    assert.equal(result.size, 64)
    assert.equal(result.color, '#2563EB')
    assert.match(result.name, /^app-ui-iconfont-\d{8}-\d{6}-[a-z0-9]+\.zip$/)
    assert.ok(result.files >= 6, 'font files plus recoloured icons expected')

    // The library's own icon is untouched.
    assert.equal(await readFile(join(dir, 'api.outline.svg'), 'utf8'), original)

    const zip = readZip(await readFile(join(root, result.zip)))
    const names = Object.keys(zip)
    assert.ok(names.some((n) => n.startsWith('font/') && n.endsWith('.ttf')), 'TTF missing from archive')
    assert.ok(names.some((n) => n === 'icons/api.outline.svg'), 'recoloured outline SVG missing')
    const svg = zip['icons/api.outline.svg']
    assert.match(svg, /width="64" height="64"/, 'requested size not applied')
    assert.match(svg, /stroke="#2563EB"/, 'requested colour not applied to outline')
    const filled = zip['icons/api.filled.svg']
    assert.match(filled, /fill="#2563EB" stroke="#2563EB"/, 'filled outline keeps its stroke in the export colour')
  })
})

test('buildExportPack includes only the selected styles', async () => {
  await withRoot(async (root) => {
    await createLibrary({ root, name: 'app-ui' })
    await addAiIcon({ root, library: 'app-ui', name: 'api', geometry: { parts: ['M12 3v18'], holes: [] } })
    const result = await buildExportPack({ root, library: 'app-ui', size: 32, styles: ['outline', 'duotone'] })
    assert.deepEqual(result.styles, ['outline', 'duotone'])
    const names = Object.keys(readZip(await readFile(join(root, result.zip))))
    assert.ok(names.includes('icons/api.outline.svg'))
    assert.ok(names.includes('icons/api.duotone.svg'))
    assert.ok(!names.includes('icons/api.filled.svg'), 'unselected style must not be packaged')
    await assert.rejects(
      () => buildExportPack({ root, library: 'app-ui', styles: ['solid'] }),
      /at least one style/,
    )
  })
})

test('buildExportPack validates size and colour and refuses an empty library', async () => {
  await withRoot(async (root) => {
    await createLibrary({ root, name: 'empty' })
    await assert.rejects(() => buildExportPack({ root, library: 'empty', size: 48 }), /no icons/)
    await createLibrary({ root, name: 'app-ui' })
    await addAiIcon({ root, library: 'app-ui', name: 'api', geometry: { parts: ['M12 3v18'], holes: [] } })
    await assert.rejects(() => buildExportPack({ root, library: 'app-ui', size: 4 }), /between 16 and 512/)
    await assert.rejects(() => buildExportPack({ root, library: 'app-ui', color: 'red' }), /hex value/)
  })
})
