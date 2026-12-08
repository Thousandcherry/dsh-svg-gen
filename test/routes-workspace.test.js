/**
 * Workspace-pinning checks for the panel routes.
 *
 * Two workspaces are open at once. Every request carries either a sessionId
 * (resolved to that session's cwd) or an explicit root (allow-listed). The same
 * library name in two workspaces must stay independent, and a root that is not
 * in the allow-list must never be written to.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { pictureGenRoutes, ROUTE_LIBRARIES, ROUTE_WORKSPACES, ROUTE_WORKSPACE_TRUST } from '../src/routes.js'

const jsonHeaders = { 'content-type': 'application/json' }

async function request(base, path, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body ? jsonHeaders : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let data
  try { data = JSON.parse(text) } catch { data = text }
  return { status: response.status, data }
}

async function startServer(deps) {
  const routes = pictureGenRoutes(deps)
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const route = routes.find((item) => item.path === url.pathname)
    if (!route) { res.writeHead(404); res.end(); return }
    route.handler(req, res)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address()
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((done) => server.close(done)) }
}

test('sessionId pins a request to its workspace; libraries stay isolated', async () => {
  const rootA = await mkdtemp(join(tmpdir(), 'dsh-ws-a-'))
  const rootB = await mkdtemp(join(tmpdir(), 'dsh-ws-b-'))
  const sessions = new Map([['session-a', rootA], ['session-b', rootB]])
  const allowed = new Set([rootA, rootB])
  const server = await startServer({
    pickRoot: () => undefined,
    resolveRoot: (value) => (allowed.has(resolve(value)) ? resolve(value) : undefined),
    resolveSessionRoot: (id) => sessions.get(id),
    listWorkspaces: () => [...allowed].map((root) => ({ root, label: root.split(/[\\/]/).pop() })),
    trustRoot: () => undefined,
  })
  try {
    // Create the same library name in both workspaces, pinned by session id.
    const createdA = await request(server.base, ROUTE_LIBRARIES, {
      method: 'POST', body: { sessionId: 'session-a', name: 'brand' },
    })
    assert.equal(createdA.status, 200, JSON.stringify(createdA.data))
    const createdB = await request(server.base, ROUTE_LIBRARIES, {
      method: 'POST', body: { sessionId: 'session-b', name: 'brand' },
    })
    assert.equal(createdB.status, 200, JSON.stringify(createdB.data))

    // Each workspace sees its own library path.
    const listA = await request(server.base, `${ROUTE_LIBRARIES}?sessionId=session-a`)
    const listB = await request(server.base, `${ROUTE_LIBRARIES}?sessionId=session-b`)
    assert.equal(listA.data.workspace, resolve(rootA))
    assert.equal(listB.data.workspace, resolve(rootB))
    assert.equal(listA.data.libraries.length, 1)
    assert.equal(listB.data.libraries.length, 1)

    // Manifest exists in both workspaces, at their own paths.
    const manifestA = JSON.parse(await readFile(join(rootA, 'assets', 'svg-gen', 'brand', 'icon-library.json'), 'utf8'))
    const manifestB = JSON.parse(await readFile(join(rootB, 'assets', 'svg-gen', 'brand', 'icon-library.json'), 'utf8'))
    assert.equal(manifestA.name, 'brand')
    assert.equal(manifestB.name, 'brand')

    // /workspaces reports the candidates and the current one for the session.
    const list = await request(server.base, `${ROUTE_WORKSPACES}?sessionId=session-a`)
    assert.equal(list.status, 200)
    assert.equal(list.data.current, resolve(rootA))
    assert.deepEqual(list.data.workspaces.map((item) => item.root).sort(), [resolve(rootA), resolve(rootB)].sort())
  } finally {
    await server.close()
    await rm(rootA, { recursive: true, force: true })
    await rm(rootB, { recursive: true, force: true })
  }
})

test('explicit root switches workspace, but an unlisted root is refused', async () => {
  const rootA = await mkdtemp(join(tmpdir(), 'dsh-ws-a-'))
  const rootB = await mkdtemp(join(tmpdir(), 'dsh-ws-b-'))
  const outsider = await mkdtemp(join(tmpdir(), 'dsh-ws-evil-'))
  const sessions = new Map([['session-a', rootA]])
  const allowed = new Set([rootA, rootB])
  const server = await startServer({
    pickRoot: () => undefined,
    resolveRoot: (value) => (allowed.has(resolve(value)) ? resolve(value) : undefined),
    resolveSessionRoot: (id) => sessions.get(id),
    listWorkspaces: () => [...allowed].map((root) => ({ root, label: 'x' })),
  })
  try {
    // Explicit allow-listed root overrides the session cwd.
    const switched = await request(server.base, ROUTE_LIBRARIES, {
      method: 'POST', body: { sessionId: 'session-a', root: rootB, name: 'switched' },
    })
    assert.equal(switched.status, 200, JSON.stringify(switched.data))
    await readFile(join(rootB, 'assets', 'svg-gen', 'switched', 'icon-library.json'), 'utf8')
    assert.rejects(readFile(join(rootA, 'assets', 'svg-gen', 'switched', 'icon-library.json')))

    // An unlisted root is refused, never silently written to the session cwd.
    const refused = await request(server.base, ROUTE_LIBRARIES, {
      method: 'POST', body: { sessionId: 'session-a', root: outsider, name: 'hijack' },
    })
    assert.equal(refused.status, 400, JSON.stringify(refused.data))
    assert.equal(refused.data.error, 'no-workspace')
    await assert.rejects(readFile(join(outsider, 'assets', 'svg-gen', 'hijack', 'icon-library.json')))
  } finally {
    await server.close()
    await rm(rootA, { recursive: true, force: true })
    await rm(rootB, { recursive: true, force: true })
    await rm(outsider, { recursive: true, force: true })
  }
})

test('workspace-trust admits a picked directory only for its session', async () => {
  const rootA = await mkdtemp(join(tmpdir(), 'dsh-ws-a-'))
  const picked = await mkdtemp(join(tmpdir(), 'dsh-picked-'))
  const trusted = new Map()
  const server = await startServer({
    pickRoot: () => undefined,
    resolveRoot: (value) => {
      const candidate = resolve(value)
      return [...trusted.values()].includes(candidate) ? candidate : undefined
    },
    resolveSessionRoot: () => undefined,
    listWorkspaces: () => [...trusted.values()].map((root) => ({ root, label: 'x' })),
    trustRoot: (sessionId, root) => {
      const candidate = resolve(root)
      trusted.set(sessionId, candidate)
      return candidate
    },
  })
  try {
    const response = await request(server.base, ROUTE_WORKSPACE_TRUST, {
      method: 'POST', body: { sessionId: 'session-a', root: picked },
    })
    assert.equal(response.status, 200, JSON.stringify(response.data))
    assert.equal(response.data.root, resolve(picked))

    // The newly trusted root can now be used as an explicit root.
    const created = await request(server.base, ROUTE_LIBRARIES, {
      method: 'POST', body: { sessionId: 'session-a', root: picked, name: 'picked-lib' },
    })
    assert.equal(created.status, 200, JSON.stringify(created.data))
    await readFile(join(picked, 'assets', 'svg-gen', 'picked-lib', 'icon-library.json'), 'utf8')
  } finally {
    await server.close()
    await rm(rootA, { recursive: true, force: true })
    await rm(picked, { recursive: true, force: true })
  }
})
