/**
 * Library/icon CRUD: the operations the panel's card list and detail views
 * call. Each test builds a real temporary workspace so path-containment and
 * manifest rewrites are exercised against the filesystem, not a stub.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { createLibrary, copyLibrary, deleteIcon, deleteIcons, deleteLibrary, renameLibrary, updateIconPrompt } from '../src/library-actions.js'
import { addAiIcon, openLibrary } from '../src/library-ops.js'

/** Fresh workspace per test, removed afterwards. */
async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-pg-crud-'))
  try {
    await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

/** Create a library with two model-drawn icons and return its folder. */
async function seed(root, name = 'app-ui') {
  await createLibrary({ root, name })
  const geometry = { parts: ['M12 3v18', 'M3 12h18'], holes: [] }
  await addAiIcon({ root, library: name, name: 'api', geometry, prompt: 'api icon' })
  await addAiIcon({ root, library: name, name: 'user', geometry, prompt: 'user icon' })
  return join(root, 'assets', 'svg-gen', name)
}

test('deleteIcon removes one icon files and manifest entry', async () => {
  await withRoot(async (root) => {
    const dir = await seed(root)
    const result = await deleteIcon({ root, library: 'app-ui', name: 'api' })
    assert.equal(result.icon, 'api')
    assert.equal(result.removed.length, 3, 'outline, filled and duotone files should be removed')
    assert.equal(result.count, 1)

    const manifest = JSON.parse(await readFile(join(dir, 'icon-library.json'), 'utf8'))
    assert.deepEqual(manifest.icons.map((icon) => icon.id), ['user'])
    for (const file of result.removed) {
      await assert.rejects(stat(resolve(root, file)), /ENOENT/, `${file} should be gone`)
    }
  })
})

test('deleteIcons removes several icons in one call', async () => {
  await withRoot(async (root) => {
    await seed(root)
    const result = await deleteIcons({ root, library: 'app-ui', names: ['api', 'user'] })
    assert.deepEqual(result.deleted.sort(), ['api', 'user'])
    assert.deepEqual(result.failed, [])

    const manifest = JSON.parse(await readFile(join(root, 'assets', 'svg-gen', 'app-ui', 'icon-library.json'), 'utf8'))
    assert.equal(manifest.icons.length, 0)
  })
})

test('deleteIcons reports a missing icon without aborting the rest', async () => {
  await withRoot(async (root) => {
    await seed(root)
    const result = await deleteIcons({ root, library: 'app-ui', names: ['api', 'nope'] })
    assert.deepEqual(result.deleted, ['api'])
    assert.equal(result.failed.length, 1)
    assert.equal(result.failed[0].name, 'nope')
    assert.match(result.failed[0].message, /not in library/)
  })
})

test('deleteLibrary removes the whole directory', async () => {
  await withRoot(async (root) => {
    const dir = await seed(root)
    const result = await deleteLibrary({ root, name: 'app-ui' })
    assert.equal(result.library, 'app-ui')
    await assert.rejects(stat(dir), /ENOENT/, 'the library folder should be gone')
  })
})

test('renameLibrary moves the folder and rewrites every icon file path', async () => {
  await withRoot(async (root) => {
    await seed(root)
    const result = await renameLibrary({ root, from: 'app-ui', to: 'brand' })
    assert.equal(result.library, 'brand')
    assert.equal(result.renamed, 2)

    const newDir = join(root, 'assets', 'svg-gen', 'brand')
    const manifest = JSON.parse(await readFile(join(newDir, 'icon-library.json'), 'utf8'))
    assert.equal(manifest.name, 'brand')
    assert.equal(manifest.icons.length, 2)
    for (const icon of manifest.icons) {
      for (const file of Object.values(icon.files)) {
        assert.match(file, /^assets\/svg-gen\/brand\//, `path not rewritten: ${file}`)
        assert.ok((await stat(resolve(root, file))).isFile(), `missing file after rename: ${file}`)
      }
    }
    await assert.rejects(stat(join(root, 'assets', 'svg-gen', 'app-ui')), /ENOENT/)
  })
})

test('renameLibrary refuses an existing target or the same name', async () => {
  await withRoot(async (root) => {
    await seed(root, 'app-ui')
    await createLibrary({ root, name: 'brand' })
    await assert.rejects(
      renameLibrary({ root, from: 'app-ui', to: 'brand' }),
      /already exists/,
    )
    await assert.rejects(
      renameLibrary({ root, from: 'app-ui', to: 'app-ui' }),
      /same library/,
    )
  })
})

test('updateIconPrompt changes only the selected icon', async () => {
  await withRoot(async (root) => {
    await seed(root)
    const result = await updateIconPrompt({ root, library: 'app-ui', name: 'api', prompt: '一个骰子' })
    assert.equal(result.icon, 'api')
    const { library } = await openLibrary(root, undefined, 'app-ui', undefined, false)
    const api = library.icons.find((icon) => icon.id === 'api')
    const user = library.icons.find((icon) => icon.id === 'user')
    assert.equal(api.prompt, '一个骰子')
    assert.equal(user.prompt, 'user icon')
  })
})

test('delete operations reject invalid names before touching the filesystem', async () => {
  await withRoot(async (root) => {
    await seed(root)
    await assert.rejects(deleteIcon({ root, library: 'app-ui', name: '../escape' }), /icon name/)
    await assert.rejects(deleteLibrary({ root, name: '../escape' }), /library name/)
    await assert.rejects(renameLibrary({ root, from: 'app-ui', to: '../escape' }), /library name/)
  })
})

test('copyLibrary stays independent from its source', async () => {
  await withRoot(async (root) => {
    await seed(root)
    const copy = await copyLibrary({ root, from: 'app-ui', to: 'copy-ui' })
    assert.equal(copy.library.name, 'copy-ui')
    await deleteLibrary({ root, name: 'app-ui' })
    const { library } = await openLibrary(root, undefined, 'copy-ui', undefined, false)
    assert.equal(library.icons.length, 2, 'the copy must survive deletion of the source')
  })
})
