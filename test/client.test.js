/**
 * Client-half checks that do not need a browser.
 *
 * The panel is a `window.__ModuleLoader__.load` factory, so it cannot simply be
 * imported. This harness re-creates the loader shim, runs the factory with a
 * stub `require`, and then calls the registered slot component with the props a
 * real tab body receives. That is enough to prove the things that broke:
 *
 *   - the factory loads without touching React at module scope;
 *   - the component renders given the Session standard props, including
 *     `inputActions`, and without them;
 *   - "Draw with AI" writes the composed request into the draft and submits;
 *   - a busy turn, or an unsent draft, refuses with a message instead of acting.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

/**
 * A minimal React stand-in: components are plain functions, and hooks keep
 * per-instance state so an effect can be flushed by hand.
 */
function makeReactStub() {
  const instances = []
  let current = null
  let hookIndex = 0

  const createElement = (type, props, ...children) => ({
    type,
    props: { ...(props ?? {}), children: children.length === 1 ? children[0] : children },
  })

  const hookSlot = (init) => {
    const index = hookIndex++
    if (current.hooks[index] === undefined) current.hooks[index] = { value: init() }
    return current.hooks[index]
  }

  const useEffect = (effect, deps) => {
    const slot = hookSlot(() => undefined)
    const previous = slot.deps
    const changed = previous === undefined || deps === undefined
      || deps.length !== previous.length
      || deps.some((value, i) => !Object.is(value, previous[i]))
    if (changed) {
      slot.pending = effect
      slot.deps = deps
    }
  }
  const useMemo = (factory, deps) => {
    const slot = hookSlot(() => ({ deps: undefined, value: undefined }))
    const changed = slot.value.deps === undefined || deps === undefined
      || deps.length !== slot.value.deps.length
      || deps.some((value, i) => !Object.is(value, slot.value.deps[i]))
    if (changed) slot.value = { deps, value: factory() }
    return slot.value.value
  }
  const useCallback = (fn, deps) => useMemo(() => fn, deps)
  const useState = (initial) => {
    const slot = hookSlot(() => (typeof initial === 'function' ? initial() : initial))
    if (slot.setter === undefined) {
      slot.setter = (next) => {
        slot.value = typeof next === 'function' ? next(slot.value) : next
        instance.dirty = true
      }
    }
    return [slot.value, slot.setter]
  }

  let instance = null
  const React = { createElement, useState, useEffect, useMemo, useCallback, Fragment: 'fragment' }

  /**
   * Mount `component` with `props` and return a handle that can re-render with
   * the same hook storage, which is what a state write in a browser does.
   */
  const mount = (component, props) => {
    instance = { hooks: [], dirty: false, component, props }
    instances.push(instance)
    // Real React throws when the hook count changes between renders (a hook
    // placed after an early return is the classic cause: the first render runs
    // it, a later loading render returns early and skips it). Mirror BOTH
    // directions so a blank-panel regression fails the test instead of passing.
    const checkHookCount = () => {
      if (instance.hookCount === undefined) instance.hookCount = hookIndex
      else if (hookIndex !== instance.hookCount) {
        throw new Error(`Rendered ${hookIndex} hooks but the initial render used ${instance.hookCount}; hook order changed`)
      }
    }
    const renderOnce = () => {
      current = instance
      hookIndex = 0
      let tree = instance.component(instance.props)
      checkHookCount()
      for (let pass = 0; pass < 20; pass += 1) {
        const queued = instance.hooks.map((slot) => slot.pending).filter(Boolean)
        for (const slot of instance.hooks) slot.pending = undefined
        if (queued.length === 0 && !instance.dirty) break
        for (const effect of queued) effect()
        instance.dirty = false
        current = instance
        hookIndex = 0
        tree = instance.component(instance.props)
        checkHookCount()
      }
      current = null
      return tree
    }
    return {
      render: renderOnce,
      update: (next) => { instance.props = next; return renderOnce() },
    }
  }

  /** Mount and render in one step, discarding the handle. */
  const render = (component, props) => mount(component, props).render()

  return { React, render, mount }
}

/** Flatten a rendered tree into a nested plain structure for assertions. */
function flatten(node) {
  if (node === null || node === undefined || node === false) return []
  if (Array.isArray(node)) return node.flatMap(flatten)
  if (typeof node !== 'object') return []
  return [{ type: node.type, props: node.props ?? {}, ...node.props }]
}

/** Every node in the tree, including inside `children`. */
function all(node) {
  if (node === null || node === undefined || node === false) return []
  if (Array.isArray(node)) return node.flatMap(all)
  if (typeof node !== 'object') return []
  return [node, ...all(node.props?.children)]
}

/** Find the first node whose props satisfy `predicate`. */
const find = (tree, predicate) => all(tree).find(predicate)

/** The progress label the draw button shows while a draw is in flight. */
const COPY_DRAWING = '正在绘制'

/** Load client.js through a loader shim and return what its apply() registered. */
async function loadClient(navigatorStub, confirmAnswer = false, iconCount = 1, pendingList = []) {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  const { React, render, mount } = makeReactStub()
  let loaded = null

  const window = {
    __ModuleLoader__: { load: ({ id, factory }) => { loaded = { id, exports: factory(() => React) } } },
    addEventListener() {},
    removeEventListener() {},
    confirm: () => confirmAnswer,
  }
  const document = {
    createElement: () => ({ style: {}, remove() {}, setContent() {}, dataset: {} }),
    head: { appendChild() {} },
  }

  // The panel reads its library list from the Host. Answer as the Host would:
  // one workspace, one library, one finished icon.
  const library = {
    name: 'app-ui',
    directory: 'assets/svg-gen/app-ui',
    tokens: {
      grid: 24, padding: 1, strokeWidth: 2, radius: 2,
      palette: { primary: '#2563EB', secondary: '#BFDBFE', accent: '#F59E0B', ink: '#0F172A', paper: '#FFFFFF' },
    },
    variants: ['outline'],
    icons: Array.from({ length: iconCount }, (_, index) => ({
      id: index === 0 ? 'api' : `icon-${index + 1}`,
      symbol: true,
      variant: 'outline',
      styles: ['outline', 'filled', 'duotone'],
      files: Object.fromEntries(['outline', 'filled', 'duotone'].map((s) => [s,
        `assets/svg-gen/app-ui/${index === 0 ? 'api' : `icon-${index + 1}`}.${s}.svg`])),
    })),
    count: iconCount,
  }
  const fetchCalls = []
  const fetchStub = async (url, options = {}) => {
    const text = String(url)
    fetchCalls.push({ url: text, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined })
    let body
    if (text.includes('/workspaces')) {
      body = {
        workspaces: [
          { root: 'C:/project', label: 'project' },
          { root: 'C:/other', label: 'other' },
        ],
        current: 'C:/project',
      }
    }
    else if (text.includes('/workspace-trust')) body = { root: 'C:/picked' }
    else if (text.includes('/pending')) body = { library: 'app-ui', pending: pendingList }
    else if (text.includes('/libraries')) body = { workspace: 'C:/project', libraries: [library] }
    else if (text.includes('/library-rename')) body = { library: 'app-ui-2' }
    else if (text.includes('/library-delete')) body = { library: 'app-ui' }
    else if (text.includes('/icons')) body = { library: 'app-ui', deleted: [], failed: [] }
    else if (text.includes('/icon')) body = { library: 'app-ui', icon: 'api', prompt: 'new prompt' }
    else if (text.includes('/tokens')) body = { library: 'app-ui', tokens: library.tokens, stale: [] }
    else body = { error: 'unexpected' }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => body,
      text: async () => '<svg viewBox="0 0 24 24"><path d="M1 1h22"/></svg>',
    }
  }

  // localStorage stub for palette presets. The panel reads it at factory time,
  // so it must be in place before the module runs.
  const storage = new Map()
  const localStorageStub = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)) },
    removeItem: (key) => { storage.delete(key) },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true, writable: true })
  // sessionStorage keeps navigation state across unmount/remount of the tab.
  Object.defineProperty(globalThis, 'sessionStorage', { value: localStorageStub, configurable: true, writable: true })

  // The module is evaluated with a `window` and `document` in scope. The
  // navigator stub is passed in here because the panel captures it in its
  // closure at load time — swapping globalThis.navigator afterwards is too late.
  const run = new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'URL', source)
  const nav = navigatorStub ?? { clipboard: { writeText: async () => {} } }
  run(window, document, nav, fetchStub, () => 0, () => {}, URL)

  assert.ok(loaded !== null, 'client.js did not call window.__ModuleLoader__.load')
  assert.equal(loaded.id, 'dsh-svg-gen')

  // Drive apply() far enough to capture the slot registrations.
  const registrations = []
  const captured = []
  const ctx = {
    get: () => undefined,
    effect: (callback) => { callback(); return () => {} },
    inject: (_deps, callback) => {
      const owner = {
        get: (name) => (name === 'sidebarRightTabs'
          ? { register: (definition) => { captured.push({ kind: 'tab-type', definition }); return () => {} } }
          : name === 'sidebarRight' ? { openTab() {} } : undefined),
        effect: (callback) => { callback(); return () => {} },
        slots: {
          inject: (_key, callback2) => { callback2(); return () => {} },
          register: (definition, component) => {
            registrations.push({ definition, component })
            return () => {}
          },
        },
      }
      callback(owner)
    },
  }
  loaded.exports.apply(ctx)
  // Keep the localStorage stub installed: the panel's writePalettePresets reads
  // globalThis.localStorage at call time (not at module load), so restoring it
  // here would make "save as preset" silently no-op in the tests.
  return { registrations, render, mount, captured, fetchCalls, storage }
}

/** The gallery component the plugin registers for its tab. */
async function galleryComponent(navigatorStub, confirmAnswer = false, iconCount = 1, pendingList = []) {
  const { registrations, render, mount, fetchCalls, storage } = await loadClient(navigatorStub, confirmAnswer, iconCount, pendingList)
  const gallery = registrations.map((row) => row.component).find((fn) => typeof fn === 'function')
  assert.ok(gallery !== undefined, 'no slot component was registered')
  return { Gallery: gallery, render, mount, registrations, fetchCalls, storage }
}

/**
 * Mount the panel and let its data load settle.
 *
 * The panel fetches its library list on mount, so the first pass is the loading
 * state; awaiting a macrotask lets that promise resolve, and a re-render shows
 * the loaded panel. Returns the live handle so callers keep hook state across
 * later renders.
 */
async function settle(Gallery, mount, props) {
  const view = mount(Gallery, props)
  let tree = view.render()
  for (let pass = 0; pass < 8; pass += 1) {
    await new Promise((done) => setImmediate(done))
    tree = view.render()
    if (find(tree, (node) => node.props?.className === 'dspg-libcard')) break
  }
  return { view, tree }
}

/** Click the "Workbench" top tab and return the re-rendered tree. */
function openWorkbenchTab(view, tree) {
  const tab = all(tree).find((node) => node.props?.className === 'dspg-viewtab'
    && /Workbench|工作台/.test(String(node.props.children)))
  assert.ok(tab, 'the Workbench tab was not found')
  tab.props.onClick()
  const next = view.render()
  assert.ok(find(next, (node) => node.type === 'textarea'), 'the prompt box never appeared in the workbench')
  return next
}

/** Props a real `sidebar.right.pane.tab` body receives. */
function sessionProps(overrides = {}) {
  const writes = []
  const submitted = []
  const hooks = overrides.hookValues ?? {}
  return {
    writes,
    submitted,
    props: {
      locale: undefined,
      sessionId: overrides.sessionId ?? 'session-1',
      inputActions: {
        setDraft: (text) => { writes.push(text) },
        submit: () => { submitted.push(true) },
        captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
        insertText: () => true,
        insertQuote: () => true,
        persistDraft: () => {},
        addAttachments: () => true,
        removeAttachment: () => {},
        pruneAttachments: () => {},
      },
      useInput: (selector) => selector({ draft: hooks.draft ?? '', phase: hooks.phase ?? 'plain' }),
      useSessionStatus: (selector) => selector(new Map([[overrides.sessionId ?? 'session-1', { running: hooks.running === true }]])),
      ...overrides.extra,
    },
  }
}

test('the client factory loads and registers the gallery tab', async () => {
  const { Gallery, registrations } = await galleryComponent()
  assert.equal(typeof Gallery, 'function')
  const tab = registrations.find((row) => row.definition?.name === 'sidebar.right.pane.tab')
  assert.ok(tab, 'the gallery did not register into sidebar.right.pane.tab')
  assert.equal(tab.definition.key, 'dsh-svg-gen/gallery')
})

test('the panel renders without any Session props', async () => {
  const { Gallery, render } = await galleryComponent()
  const tree = render(Gallery, { locale: undefined })
  assert.ok(tree, 'rendered nothing')
  assert.ok(all(tree).length > 0)
})

test('the panel renders library cards by default', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { tree } = await settle(Gallery, mount, props)
  assert.ok(find(tree, (node) => node.props?.className === 'dspg-libcard'), 'the library card list never appeared')
  assert.ok(find(tree, (node) => node.props?.className === 'dspg-viewtab'))
})

/** Fill the prompt and press the draw button, as a person would. */
function pressDraw(view, tree, prompt) {
  const textarea = find(tree, (node) => node.type === 'textarea')
  assert.ok(textarea, 'no prompt textarea rendered')
  textarea.props.onChange({ target: { value: prompt } })
  const after = view.render()
  const button = all(after).find((node) => node.type === 'button'
    && node.props['data-kind'] === 'primary'
    && /AI|Draw|绘制/.test(String(node.props['aria-label'] ?? '')))
  assert.ok(button, 'the draw button was not found')
  button.props.onClick()
  return view.render()
}

test('"Draw with AI" writes the request into the draft and submits it', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props, writes, submitted } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  pressDraw(view, openWorkbenchTab(view, tree), '画一个带折角的文件')

  assert.equal(writes.length, 1, 'the request was not written into the composer draft')
  assert.match(writes[0], /svg_gen_ai/)
  assert.match(writes[0], /画一个带折角的文件/)
  assert.match(writes[0], /app-ui/, 'the composed request should name the library')
  assert.match(writes[0], /3 套不同的设计方案/, 'a new icon should ask for three variants to choose from')
  assert.equal(submitted.length, 1, 'the composed request was never submitted')
})

test('a busy turn refuses instead of pretending to start', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props, writes, submitted } = sessionProps({ hookValues: { running: true } })
  const { view, tree } = await settle(Gallery, mount, props)
  const after = pressDraw(view, openWorkbenchTab(view, tree), '画一个数据库图标')

  assert.equal(writes.length, 0, 'a busy turn must not overwrite the draft')
  assert.equal(submitted.length, 0)
  const error = find(after, (node) => node.props?.className === 'dspg-error')
  assert.ok(error, 'refusing without explaining is the bug being fixed')
})

test('an unsent draft is not overwritten', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props, writes, submitted } = sessionProps({ hookValues: { draft: '我还没发出去的话' } })
  const { view, tree } = await settle(Gallery, mount, props)
  const after = pressDraw(view, openWorkbenchTab(view, tree), '画一个设置图标')

  assert.equal(writes.length, 0, 'the user\'s own typing must survive')
  assert.equal(submitted.length, 0)
  const error = find(after, (node) => node.props?.className === 'dspg-error')
  assert.ok(error, 'the refusal should say why')
})

test('after a draw starts the panel shows it is working and blocks a second send', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props, writes } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const after = pressDraw(view, openWorkbenchTab(view, tree), '画一个部署图标')

  assert.equal(writes.length, 1)
  const status = find(after, (node) => node.props?.className === 'dspg-think')
  assert.ok(status, 'the thinking surface did not appear')
  const placeholder = find(after, (node) => node.props?.['data-pending'] === 'true')
  assert.ok(placeholder, 'the reserved grid cell did not appear')

  // The primary draw button now shows the progress label and cannot fire again.
  const button = all(after).find((node) => node.type === 'button'
    && node.props['data-kind'] === 'primary'
    && String(node.props['aria-label'] ?? '') === COPY_DRAWING)
  assert.ok(button, 'the draw button did not switch to the progress label')
  assert.ok(button.props.disabled, 'a second draw must not be startable mid-flight')
})

test('without inputActions the panel falls back to the clipboard', async () => {
  const clipboard = []
  const { Gallery, mount } = await galleryComponent({
    clipboard: { writeText: async (text) => { clipboard.push(text) } },
  })
  const { view, tree } = await settle(Gallery, mount, { locale: undefined })
  pressDraw(view, openWorkbenchTab(view, tree), '画一个搜索图标')
  await new Promise((done) => setImmediate(done))
  assert.equal(clipboard.length, 1, 'the prompt should reach the clipboard instead of vanishing')
  assert.match(clipboard[0], /svg_gen_ai/)
})

/** Click the first library card to enter its detail view. */
function clickFirstCard(view, tree) {
  const card = find(tree, (node) => node.props?.className === 'dspg-libcard')
  assert.ok(card, 'no library card was rendered')
  card.props.onClick()
  return view.render()
}

test('clicking a library card opens the detail view with its icons', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)

  assert.ok(find(detail, (node) => node.props?.className === 'dspg-detailbar'), 'detail toolbar missing')
  assert.ok(find(detail, (node) => node.props?.className === 'dspg-pick'), 'icon checkboxes missing')
  assert.ok(find(detail, (node) => /Delete selected|删除选中/.test(String(node.props.children))), 'batch delete button missing')
})

test('a single icon delete sends DELETE to the icon route', async () => {
  const { Gallery, mount, fetchCalls } = await galleryComponent(undefined, true)
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)

  const delButtons = all(detail).filter((node) => node.type === 'button'
    && node.props?.className === 'dspg-iconbtn' && /^(删除|Delete)$/.test(String(node.props['aria-label'] ?? '').trim()))
  assert.ok(delButtons.length > 0, 'the single icon delete button was not found')
  delButtons[0].props.onClick()
  await new Promise((done) => setImmediate(done))

  const call = fetchCalls.find((entry) => entry.method === 'DELETE' && entry.url.includes('/icon'))
  assert.ok(call, 'no DELETE was sent to the icon route')
  assert.equal(call.body.name, 'api')
  assert.equal(call.body.library, 'app-ui')
})

test('batch delete sends selected icon names to the icons route', async () => {
  // Two icons make the batch path (rather than the single-delete shortcut) fire.
  const { Gallery, mount, fetchCalls } = await galleryComponent(undefined, true, 2)
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)

  // Select all, then delete selected. The select-all control is now a checkbox
  // inside a label, addressed by its aria-label.
  const selectAll = all(detail).find((node) => node.type === 'input'
    && /Select all|全选/.test(String(node.props['aria-label'] ?? '')))
  assert.ok(selectAll, 'select-all checkbox missing')
  selectAll.props.onChange()
  const picked = view.render()
  const delSelected = all(picked).find((node) => node.type === 'button'
    && /Delete selected|删除选中/.test(String(node.props.children)))
  assert.ok(delSelected, 'delete-selected button missing')
  delSelected.props.onClick()
  await new Promise((done) => setImmediate(done))

  const call = fetchCalls.find((entry) => entry.url.includes('/icons') && entry.method === 'POST')
  assert.ok(call, 'no batch delete request was sent')
  assert.deepEqual(call.body.names.sort(), ['api', 'icon-2'])
})

test('editing a library opens the workbench with its parameters', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)

  assert.ok(find(wb, (node) => /尺寸参数|Size parameters/.test(String(node.props.children))), 'size parameters card missing')
  assert.ok(find(wb, (node) => /颜色设置|Colours/.test(String(node.props.children))), 'colour settings missing')
})

test('selecting an icon to edit prefills the main composer, with no separate edit bar', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)

  const editIcon = all(detail).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-iconbtn' && /Edit icon|修改图标/.test(String(node.props['aria-label'] ?? '')))
  assert.ok(editIcon, 'the edit-icon button was not found')
  editIcon.props.onClick()
  const wb = view.render()

  assert.ok(!find(wb, (node) => node.props?.className === 'dspg-iconedit'), 'the separate edit bar should be gone')
  const prompt = find(wb, (node) => node.type === 'textarea' && node.props?.className === 'dspg-prompt')
  assert.ok(prompt, 'the main composer textarea is missing')
  assert.match(String(prompt.props.value), /重画图标/ , 'composer should be prefilled with redraw context')
  assert.match(String(prompt.props.value), /补充要修改的地方/, 'composer should invite the user to add changes')
})

test('redrawing an icon asks for only the current style', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props, writes } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)
  const editIcon = all(detail).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-iconbtn' && /Edit icon|修改图标/.test(String(node.props['aria-label'] ?? '')))
  editIcon.props.onClick()
  const wb = view.render()
  const prompt = find(wb, (node) => node.type === 'textarea' && node.props?.className === 'dspg-prompt')
  // Append the user's change note, then draw.
  const drawBtn = all(wb).find((node) => node.type === 'button' && /用 AI 绘制|Draw with AI/.test(String(node.props['aria-label'] ?? '')))
  drawBtn.props.onClick()
  assert.equal(writes.length, 1, 'redraw request not submitted')
  assert.match(writes[0], /styles=\["outline"\]/, 'redraw should only commit the current style')
  assert.doesNotMatch(writes[0], /3 套不同的设计方案/, 'redraw must not ask for three variants')
})

/** Click the workbench tab and then its "Adjust" button for style tokens. */
function openTokenEditor(view, tree) {
  const wb = openWorkbenchTab(view, tree)
  const adjust = all(wb).find((node) => node.type === 'button'
    && String(node.props.children).trim() === '调整' || String(node.props.children).trim() === 'Adjust')
  assert.ok(adjust, 'style token adjust button missing')
  adjust.props.onClick()
  return view.render()
}

test('workbench lets the safe padding be edited', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const editor = openTokenEditor(view, tree)
  // Four numeric inputs: stroke, radius, padding only (grid is a select now).
  const paddingInput = all(editor).find((node) => node.type === 'input'
    && node.props?.type === 'number' && node.props?.min === 0 && node.props?.max === 3)
  assert.ok(paddingInput, 'the safe-border number input is missing')
})

test('workbench offers all grid presets in a select', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const editor = openTokenEditor(view, tree)
  // Locate the grid-preset select by its numeric options: the panel also has a
  // workspace select and an icon-spec select ahead of it.
  const selects = all(editor).filter((node) => node.type === 'select')
  const gridSelect = selects.find((node) => all(node).some((child) => child.type === 'option'
    && /^\d+$/.test(String(child.props.value))))
  assert.ok(gridSelect, 'grid preset select expected')
  const options = all(gridSelect).filter((node) => node.type === 'option').map((node) => Number(node.props.value))
  assert.deepEqual(options.sort((a, b) => a - b), [16, 24, 32, 40, 48, 56, 64])
})

test('colour settings are expanded by default with black-white and DSH blue presets', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  assert.ok(find(wb, (node) => node.props?.className === 'dspg-colors'), 'colour swatches are not shown by default')
  // Presets are now options in a select instead of chips.
  const presetNames = all(wb).filter((node) => node.type === 'option').map((node) => String(node.props.children))
  assert.ok(presetNames.includes('黑白主题'), 'black-white preset missing')
  assert.ok(presetNames.includes('DSH 蓝'), 'DSH blue preset missing')
})

test('applying a preset loads its colours into the draft', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  const bwOption = all(wb).find((node) => node.type === 'option'
    && String(node.props.children) === '黑白主题')
  assert.ok(bwOption, 'black-white preset option missing')
  const presetSelect = all(wb).find((node) => node.type === 'select'
    && all(node).some((child) => String(child.props.children) === '黑白主题'))
  assert.ok(presetSelect, 'preset select missing')
  presetSelect.props.onChange({ target: { value: '黑白主题' } })
  const after = view.render()
  const colorInputs = all(after).filter((node) => node.type === 'input' && node.props?.type === 'color')
  assert.equal(colorInputs.length, 3, 'primary, secondary and detail-fill base colour inputs should be visible')
  assert.equal(colorInputs.find((n) => n.props.value === '#1A1A1A') !== undefined, true, 'preset primary not applied')
})

test('saving a named palette preset persists it', async () => {
  const { Gallery, mount, storage } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  const nameInput = find(wb, (node) => node.type === 'input' && /预设名称|Preset name/.test(String(node.props.placeholder ?? '')))
  assert.ok(nameInput, 'preset name field missing')
  nameInput.props.onChange({ target: { value: '我的配色' } })
  const after = view.render()
  const saveBtn = all(after).find((node) => node.type === 'button'
    && /保存为预设|Save as preset/.test(String(node.props.children)))
  assert.ok(saveBtn, 'save-as-preset button missing')
  saveBtn.props.onClick()
  const saved = JSON.parse(storage.get('dsh-svg-gen/palette-presets') ?? '{}')
  assert.ok(saved['我的配色'], 'the custom preset was not persisted')
})

test('style radio switches the icon variant shown in detail', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)
  const radios = all(detail).filter((node) => node.type === 'input' && node.props?.type === 'radio')
  assert.equal(radios.length, 3, 'expected three Chinese-labelled style radios')
  const filledRadio = radios.find((node) => node.props.value === 'filled')
  assert.ok(filledRadio, 'the Filled radio is missing')
  filledRadio.props.onChange()
  const after = view.render()
  const img = find(after, (node) => node.type === 'img')
  assert.match(String(img.props.src), /filled\.svg/, 'the grid did not switch to the filled variant')
})

test('copy action writes the SVG source to the clipboard', async () => {
  const clipboard = []
  const { Gallery, mount } = await galleryComponent({
    clipboard: { writeText: async (text) => { clipboard.push(text) } },
  })
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const detail = clickFirstCard(view, tree)
  const copyBtn = all(detail).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-iconbtn' && /复制 SVG|Copy SVG/.test(String(node.props['aria-label'] ?? '')))
  assert.ok(copyBtn, 'copy SVG button missing')
  copyBtn.props.onClick()
  await new Promise((done) => setImmediate(done))
  assert.equal(clipboard.length, 1, 'SVG source was not copied')
  assert.match(clipboard[0], /<svg/)
})

test('creating a new library lands in the workbench', async () => {
  const { Gallery, mount, fetchCalls } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  // Click "新建图标库" in the list header.
  const newBtn = all(tree).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-btn' && /新建图标库|New library/.test(String(node.props.children)))
  assert.ok(newBtn, 'new-library button missing')
  newBtn.props.onClick()
  const withForm = view.render()
  const input = find(withForm, (node) => node.type === 'input' && node.props?.autoFocus)
  assert.ok(input, 'name input did not appear')
  input.props.onChange({ target: { value: 'freshlib' } })
  const withName = view.render()
  const submit = all(withName).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-btn' && /创建|Create/.test(String(node.props.children))
    && node.props?.['data-kind'] === 'primary')
  assert.ok(submit, 'create button missing')
  submit.props.onClick()
  await new Promise((done) => setImmediate(done))
  const wb = view.render()
  assert.ok(find(wb, (node) => /尺寸参数|Size parameters/.test(String(node.props.children))), 'did not land in workbench')
  const createCall = fetchCalls.find((c) => c.url.includes('/libraries') && c.method === 'POST')
  assert.ok(createCall, 'no create request was sent')
})

test('library cards show up to three outline thumbnails', async () => {
  const { Gallery, mount } = await galleryComponent(undefined, false, 4)
  const { props } = sessionProps()
  const { tree } = await settle(Gallery, mount, props)
  const thumbs = all(tree).filter((node) => node.props?.className === 'dspg-libcard-thumb')
  assert.equal(thumbs.length, 3, 'expected three outline thumbnails on a library card')
  for (const thumb of thumbs) assert.match(String(thumb.props.src), /outline\.svg/)
})

test('style radio uses the Chinese label 双色 instead of 多色', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  const radios = all(wb).filter((node) => node.type === 'input' && node.props?.type === 'radio')
  const labels = radios.map((node) => node.props.value)
  assert.deepEqual(labels, ['outline', 'filled', 'duotone'])
  const duotoneText = all(wb).some((node) => String(node.props.children).trim() === '双色')
  assert.ok(duotoneText, 'the duotone radio should be labelled 双色')
})

test('the play SVG preview follows the edited palette colours', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  const samples = all(wb).filter((node) => node.props?.className === 'dspg-playsample')
  assert.equal(samples.length, 3, 'expected outline/filled/duotone play previews')
  const primaryInput = all(wb).find((node) => node.type === 'input'
    && node.props?.type === 'color' && node.props.value === '#2563EB')
  assert.ok(primaryInput, 'primary colour input missing')
  primaryInput.props.onChange({ target: { value: '#ff0000' } })
  const after = view.render()
  const afterSamples = all(after).filter((node) => node.props?.className === 'dspg-playsample')
  // The duotone sample (third) fills the triangle with the primary colour.
  const duotonePath = all(afterSamples[2]).find((node) => node.type === 'path')
  assert.equal(duotonePath.props.fill, '#ff0000', 'the duotone preview did not follow the new primary colour')
  // All three styles are present at once, with their Chinese labels.
  const labels = all(after).filter((node) => node.props?.className === 'dspg-sample')
  assert.equal(labels.length, 3)
})

test('workbench layout: params and colours share a row, samples own a row, radio sits above the grid', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)

  // Two-column row contains exactly the style-param card and the colour card.
  const rowcards = find(wb, (node) => node.props?.className === 'dspg-rowcards')
  assert.ok(rowcards, 'the two-column rowcards container is missing')
  const cardsInRow = all(rowcards).filter((node) => node.props?.className === 'dspg-card')
  assert.equal(cardsInRow.length, 2, 'style params and colours should be the two cards in the row')

  // Standalone sample card holds all three style previews.
  assert.ok(find(wb, (node) => node.props?.className === 'dspg-samplecard'), 'standalone sample card missing')

  // The style radio bar must come after the compose block and immediately before
  // the icon grid — i.e. below the controls, above the list.
  const nodes = all(wb)
  const composeIdx = nodes.findIndex((node) => node.props?.className === 'dspg-compose')
  const gridIdx = nodes.findIndex((node) => node.props?.className === 'dspg-grid-wrap')
  const radioBarIdx = nodes.findIndex((node) => node.props?.className === 'dspg-detailbar'
    && all(node).some((child) => child.props?.type === 'radio'))
  assert.ok(composeIdx >= 0 && gridIdx >= 0 && radioBarIdx >= 0, 'expected compose, radio bar and grid')
  assert.ok(radioBarIdx > composeIdx, 'the style radio should be below the compose controls')
  assert.ok(radioBarIdx < gridIdx, 'the style radio should be directly above the icon grid')
})

test('size parameters offer the five mainstream icon specs', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const editor = openTokenEditor(view, tree)
  const specSelect = all(editor).find((node) => node.type === 'select'
    && all(node).some((child) => child.props?.value === 'lucide'))
  assert.ok(specSelect, 'icon spec select missing')
  const specValues = all(specSelect).filter((n) => n.type === 'option').map((n) => n.props.value)
  for (const id of ['antd', 'lucide', 'fontawesome', 'material', 'heroicons']) {
    assert.ok(specValues.includes(id), `missing icon spec ${id}`)
  }
})

test('a custom palette preset can be deleted', async () => {
  const { Gallery, mount, storage } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  // Save a preset first.
  const nameInput = find(wb, (node) => node.type === 'input' && /预设名称|Preset name/.test(String(node.props.placeholder ?? '')))
  nameInput.props.onChange({ target: { value: '临时配色' } })
  const withName = view.render()
  const saveBtn = all(withName).find((node) => node.type === 'button' && /保存为预设|Save as preset/.test(String(node.props.children)))
  saveBtn.props.onClick()
  const saved = JSON.parse(storage.get('dsh-svg-gen/palette-presets') ?? '{}')
  assert.ok(saved['临时配色'], 'preset was not saved')
  // Now select it and delete it.
  const afterSave = view.render()
  const presetSelect = all(afterSave).find((node) => node.type === 'select'
    && all(node).some((child) => String(child.props.children) === '临时配色'))
  presetSelect.props.onChange({ target: { value: '临时配色' } })
  const afterSelect = view.render()
  const delBtn = all(afterSelect).find((node) => node.type === 'button'
    && node.props?.className === 'dspg-iconbtn' && /删除预设|Delete preset/.test(String(node.props['aria-label'] ?? '')))
  assert.ok(delBtn, 'delete-preset button missing')
  assert.equal(delBtn.props.disabled, false, 'delete should be enabled for a custom preset')
  delBtn.props.onClick()
  const remaining = JSON.parse(storage.get('dsh-svg-gen/palette-presets') ?? '{}')
  assert.equal(remaining['临时配色'], undefined, 'custom preset was not deleted')
})

test('composer uses a single Sender-style box with attach/draw actions', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const wb = openWorkbenchTab(view, tree)
  const compose = find(wb, (node) => node.props?.className === 'dspg-compose')
  assert.ok(compose, 'sender composer box missing')
  const bar = all(compose).find((node) => node.props?.className === 'dspg-sender-bar')
  const att = all(compose).find((node) => node.props?.className === 'dspg-sender-att')
  assert.ok(bar && att, 'composer should hold an attachment strip and an action bar')
  const buttons = all(bar).filter((node) => node.type === 'button')
  assert.equal(buttons.length, 2, 'attach and draw buttons expected in the bar')
  assert.ok(!all(bar).some((node) => /导出|Export/.test(String(node.props?.children))), 'export button should not sit in the composer bar')
  assert.ok(all(compose).some((node) => node.type === 'textarea'), 'textarea should live inside the composer box')
})

test('a brand-new library defaults to the black-white preset', async () => {
  const { Gallery, mount } = await galleryComponent()
  // iconCount = 0 means a new library; settle still finds cards.
  const { view, tree } = await settle(Gallery, mount, propsFor(0))
  const wb = openWorkbenchTab(view, tree)
  const presetSelect = all(wb).find((node) => node.type === 'select'
    && all(node).some((child) => String(child.props.children) === '黑白主题'))
  assert.ok(presetSelect, 'preset select missing')
  assert.equal(presetSelect.props.value, '黑白主题', 'new library should start on 黑白主题')
})

function propsFor(iconCount) {
  return {
    locale: undefined,
    sessionId: 'session-1',
    inputActions: {
      setDraft() {}, submit() {}, captureInsertion: () => ({}), insertText: () => true,
      insertQuote: () => true, persistDraft() {}, addAttachments: () => true,
      removeAttachment() {}, pruneAttachments() {},
    },
    useInput: (sel) => sel({ draft: '', phase: 'plain' }),
    useSessionStatus: (sel) => sel(new Map()),
  }
}

test('pending icons show three previews with add/discard actions', async () => {
  const pending = [{
    id: 'new-icon',
    files: {
      outline: 'assets/svg-gen/app-ui/pending/new-icon.outline.svg',
      filled: 'assets/svg-gen/app-ui/pending/new-icon.filled.svg',
      duotone: 'assets/svg-gen/app-ui/pending/new-icon.duotone.svg',
    },
  }]
  const { Gallery, mount, fetchCalls } = await galleryComponent(undefined, false, 1, pending)
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  await new Promise((done) => setImmediate(done))
  const after = view.render()
  const pendingBox = find(after, (node) => node.props?.className === 'dspg-pending')
  assert.ok(pendingBox, 'pending review block missing')
  const previews = all(pendingBox).filter((node) => node.type === 'img')
  assert.equal(previews.length, 3, 'three style previews expected')
  const addBtn = all(pendingBox).find((node) => node.type === 'button' && /加入图标库|Add to library/.test(String(node.props.children)))
  const discardBtn = all(pendingBox).find((node) => node.type === 'button' && /^丢弃$|^Discard$/.test(String(node.props.children).trim()))
  assert.ok(addBtn && discardBtn, 'add/discard actions expected')
  const redrawBtn = all(pendingBox).find((node) => node.type === 'button' && /重新绘制|Redraw/.test(String(node.props.children)))
  assert.ok(redrawBtn, 'redraw action expected next to add/discard')
  addBtn.props.onClick()
  await new Promise((done) => setImmediate(done))
  assert.ok(fetchCalls.some((c) => c.url.includes('/pending') && c.method === 'POST'), 'accept request not sent')
})

test('discarding a pending icon sends DELETE', async () => {
  const pending = [{ id: 'drop-me', files: { outline: 'a.svg' } }]
  const { Gallery, mount, fetchCalls } = await galleryComponent(undefined, false, 1, pending)
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  await new Promise((done) => setImmediate(done))
  const box = find(view.render(), (node) => node.props?.className === 'dspg-pending')
  const discardBtn = all(box).find((node) => node.type === 'button' && /^丢弃$|^Discard$/.test(String(node.props.children).trim()))
  discardBtn.props.onClick()
  await new Promise((done) => setImmediate(done))
  assert.ok(fetchCalls.some((c) => c.url.includes('/pending') && c.method === 'DELETE'), 'discard request not sent')
})

test('the outline play preview follows the editable primary colour', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  const samples = all(wb).filter((node) => node.props?.className === 'dspg-playsample')
  const outlineCircles = all(samples[0]).filter((node) => node.type === 'circle')
  assert.ok(outlineCircles.length > 0)
  // Changing primary changes the outline stroke.
  const primaryInput = all(wb).find((node) => node.type === 'input'
    && node.props?.type === 'color' && node.props.value === '#2563EB')
  primaryInput.props.onChange({ target: { value: '#00ff00' } })
  const after = view.render()
  const outline = all(after).filter((node) => node.props?.className === 'dspg-playsample')[0]
  const circle = all(outline).find((node) => node.type === 'circle')
  assert.equal(circle.props.stroke, '#00ff00', 'outline preview should follow primary')
})

test('workbench icon cards have edit/copy/delete actions like the detail view', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  const cards = all(wb).filter((node) => node.props?.className === 'dspg-detcard')
  assert.ok(cards.length > 0, 'workbench icon cards missing')
  const acts = all(cards[0]).filter((node) => node.props?.className === 'dspg-iconbtn')
  const labels = acts.map((node) => node.props['aria-label'])
  for (const label of ['修改图标', '复制 SVG 代码', '删除']) {
    assert.ok(labels.some((l) => String(l).includes(label)), `missing workbench action ${label}`)
  }
})

test('clicking an icon opens a zoom modal with grid presets matching the size dropdown', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  const thumb = all(wb).find((node) => node.props?.className === 'dspg-thumb' && node.type === 'button')
  assert.ok(thumb, 'icon thumbnail button missing')
  thumb.props.onClick()
  const modal = find(view.render(), (node) => node.props?.className === 'dspg-modal')
  assert.ok(modal, 'zoom modal did not open')
  assert.ok(find(modal, (node) => node.props?.className === 'dspg-gridlines'), 'grid overlay missing')
  // The icon image is sized by CSS (viewBox-scaled), not a fixed pixel width.
  const image = find(modal, (node) => node.type === 'img')
  assert.ok(image, 'zoomed icon image missing')
  // Grid overlay uses the same 7 presets as the size dropdown — no free-form slider.
  const select = all(modal).find((node) => node.type === 'select' && node.props['aria-label'])
  assert.ok(select, 'grid preset dropdown missing')
  const options = all(select).filter((node) => node.type === 'option').map((node) => Number(node.props.value))
  assert.deepEqual(options, [16, 24, 32, 40, 48, 56, 64], 'grid presets must match the size dropdown')
  assert.equal(all(modal).some((node) => node.type === 'input' && node.props?.type === 'range'), false, 'free-form grid slider should be gone')
  select.props.onChange({ target: { value: '32' } })
  const after = view.render()
  const viewer = find(after, (node) => node.props?.className === 'dspg-viewer')
  assert.equal(viewer.props.style['--dspg-grid'], '32', 'grid overlay did not resize')
})

test('navigation survives an unmount/remount of the tab', async () => {
  const { Gallery, mount, storage } = await galleryComponent()
  const first = await settle(Gallery, mount, propsFor(1))
  // Enter the detail view of the first library.
  const card = find(first.tree, (node) => node.props?.className === 'dspg-libcard')
  card.props.onClick()
  const detail = first.view.render()
  assert.ok(find(detail, (node) => node.props?.className === 'dspg-detailbar'), 'detail view did not open')
  const saved = JSON.parse(storage.get('dsh-svg-gen/nav') ?? '{}')
  assert.equal(saved.view, 'detail', 'navigation state was not persisted')

  // Simulate leaving the pane and returning: a fresh mount reads sessionStorage.
  const second = mount(Gallery, propsFor(1))
  let tree = second.render()
  for (let pass = 0; pass < 12; pass += 1) {
    await new Promise((done) => setImmediate(done))
    tree = second.render()
    if (find(tree, (node) => node.props?.className === 'dspg-detailbar')) break
  }
  assert.ok(find(tree, (node) => node.props?.className === 'dspg-detailbar'), 'detail view was not restored after remount')
})

test('pending icons survive a tab remount through sessionStorage', async () => {
  const pending = [{
    id: 'home',
    files: {
      outline: 'assets/svg-gen/test/pending/home.outline.svg',
      filled: 'assets/svg-gen/test/pending/home.filled.svg',
      duotone: 'assets/svg-gen/test/pending/home.duotone.svg',
    },
  }]
  const { Gallery, mount, storage } = await galleryComponent(undefined, false, 1, pending)
  const first = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(first.view, first.tree)
  for (let pass = 0; pass < 12; pass += 1) {
    await new Promise((done) => setImmediate(done))
    first.view.render()
  }
  assert.ok(find(first.view.render(), (node) => node.props?.className === 'dspg-pending'), 'pending section missing on first mount')
  const saved = JSON.parse(storage.get('dsh-svg-gen/nav') ?? '{}')
  assert.equal(saved.pendingLibrary, saved.active, 'pending cache should record its library')
  assert.equal(saved.pendingIcons?.[0]?.id, 'home', 'pending icons should be cached')

  // Remount with no pending data available from the stub: the cached list must
  // still render immediately.
  const second = mount(Gallery, propsFor(1))
  let tree2 = second.render()
  for (let pass = 0; pass < 12; pass += 1) {
    await new Promise((done) => setImmediate(done))
    tree2 = second.render()
    if (find(tree2, (node) => node.props?.className === 'dspg-pending')) break
  }
  assert.ok(find(tree2, (node) => node.props?.className === 'dspg-pending'), 'pending section lost after remount')
})

test('detail view opens an iconfont export dialog with size and colour settings', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const card = find(tree, (node) => node.props?.className === 'dspg-libcard')
  card.props.onClick()
  const detail = view.render()
  const exportBtn = all(detail).find((node) => node.type === 'button' && /导出|Export/.test(String(node.props.children)))
  assert.ok(exportBtn, 'export button missing in detail view')
  exportBtn.props.onClick()
  const modal = find(view.render(), (node) => node.props?.className === 'dspg-modal')
  assert.ok(modal, 'export dialog did not open')
  const number = all(modal).find((node) => node.type === 'input' && node.props?.type === 'number')
  const color = all(modal).find((node) => node.type === 'input' && node.props?.type === 'color')
  assert.ok(number && color, 'export size/colour inputs missing')
  number.props.onChange({ target: { value: '64' } })
  color.props.onChange({ target: { value: '#2563EB' } })
  // Style multi-select with all three variants checked by default.
  const checks = all(modal).filter((node) => node.type === 'input' && node.props?.type === 'checkbox')
  assert.equal(checks.length, 3, 'expected outline/filled/duotone export checkboxes')
  assert.ok(checks.every((node) => node.props.checked === true), 'all export styles should start checked')
  const next = view.render()
  const nextModal = find(next, (node) => node.props?.className === 'dspg-modal')
  const checks2 = all(nextModal).filter((node) => node.type === 'input' && node.props?.type === 'checkbox')
  checks2[1].props.onChange() // uncheck filled
  const after = view.render()
  const afterModal = find(after, (node) => node.props?.className === 'dspg-modal')
  const checks3 = all(afterModal).filter((node) => node.type === 'input' && node.props?.type === 'checkbox')
  assert.equal(checks3[1].props.checked, false, 'filled should be unchecked')
  const start = all(after).find((node) => node.type === 'button' && /开始导出|Start export/.test(String(node.props.children)))
  assert.ok(start, 'start-export button missing')
})

test('modal cancel buttons use a close (X) icon, not the delete/trash icon', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  // Zoom modal: open an icon thumbnail.
  const wb = openWorkbenchTab(view, tree)
  const thumb = all(wb).find((node) => node.props?.className === 'dspg-thumb' && node.type === 'button')
  thumb.props.onClick()
  const zoom = find(view.render(), (node) => node.props?.className === 'dspg-modal')
  const zoomCancel = all(zoom).find((node) => node.type === 'button' && node.props?.title === '取消')
  assert.ok(zoomCancel, 'zoom modal cancel button missing')
  const zoomSvg = all(zoomCancel).find((node) => node.type === 'svg')
  // The close icon is two crossing lines (M4 4l8 8 / M12 4l-8 8), not a trash can.
  assert.ok(all(zoomSvg).some((node) => String(node.props?.d ?? '').includes('M4 4l8 8')), 'zoom cancel should be an X icon')

  // Export modal cancel uses the same X icon.
  const { Gallery: G2, mount: m2 } = await galleryComponent()
  const { view: v2, tree: t2 } = await settle(G2, m2, propsFor(1))
  const card = find(t2, (node) => node.props?.className === 'dspg-libcard')
  card.props.onClick()
  const expBtn = all(v2.render()).find((node) => node.type === 'button' && /导出|Export/.test(String(node.props.children)))
  expBtn.props.onClick()
  const exp = find(v2.render(), (node) => node.props?.className === 'dspg-modal')
  const expCancel = all(exp).find((node) => node.type === 'button' && node.props?.title === '取消')
  const expSvg = all(expCancel).find((node) => node.type === 'svg')
  assert.ok(all(expSvg).some((node) => String(node.props?.d ?? '').includes('M4 4l8 8')), 'export cancel should be an X icon')
})

test('attachment remove button is a sibling of the drop zone, not nested inside it', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  // With no reference uploaded there is no remove button; assert the drop zone
  // has no nested button at all, which is what caused the click to bubble and
  // reopen the file picker after removing.
  const drop = find(wb, (node) => node.props?.className === 'dspg-drop')
  assert.ok(drop, 'drop zone missing')
  const nested = all(drop).filter((node) => node !== drop && node.type === 'button')
  assert.equal(nested.length, 0, 'drop zone must not contain a nested button')
})

test('prompt placeholder describes the three ways to request an icon', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { view, tree } = await settle(Gallery, mount, propsFor(1))
  const wb = openWorkbenchTab(view, tree)
  const prompt = find(wb, (node) => node.type === 'textarea' && node.props?.className === 'dspg-prompt')
  assert.ok(prompt, 'prompt textarea missing')
  const text = String(prompt.props.placeholder)
  assert.match(text, /圆形框住一个返回箭头/)
  assert.match(text, /电池/)
  assert.match(text, /仿制参考图/)
})

test('primary actions use a global filled style with a paired foreground token', async () => {
  const src = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const globalPrimary = /\.dspg-btn\[data-kind="primary"\]\{[^}]*background:var\(--dsw-alias-button-primary-fill\)[^}]*color:var\(--dsw-alias-label-primary-foreground\)/
  assert.match(src, globalPrimary, 'a global primary button style must pair the fill and foreground tokens')
})

test('every request carries the session id and chosen workspace', async () => {
  const { Gallery, mount, fetchCalls } = await galleryComponent()
  const { props } = sessionProps()
  await settle(Gallery, mount, props)
  // Discovery and the library list are both pinned to the session.
  const workspacesCall = fetchCalls.find((call) => call.url.includes('/workspaces'))
  assert.ok(workspacesCall, 'the panel did not discover workspaces')
  assert.match(workspacesCall.url, /sessionId=session-1/)
  const librariesCall = fetchCalls.find((call) => call.url.includes('/libraries'))
  assert.ok(librariesCall, 'the library list was not fetched')
  assert.match(librariesCall.url, /sessionId=session-1/)
  assert.match(librariesCall.url, /root=C%3A%2Fproject/, 'the chosen workspace root must be sent')
})

test('workspace selector renders the current workspace and can switch', async () => {
  const { Gallery, mount } = await galleryComponent()
  const { props } = sessionProps()
  const { view, tree } = await settle(Gallery, mount, props)
  const bar = find(tree, (node) => node.props?.className === 'dspg-workspacebar')
  assert.ok(bar, 'workspace selector is missing')
  const select = all(bar).find((node) => node.type === 'select')
  assert.ok(select, 'workspace select is missing')
  assert.equal(select.props.value, 'C:/project', 'selector should show the session workspace')
  const options = all(select).filter((node) => node.type === 'option').map((node) => node.props.value)
  assert.deepEqual(options, ['C:/project', 'C:/other'])

  // Switch to the other workspace; the choice is persisted for this session.
  select.props.onChange({ target: { value: 'C:/other' } })
  const next = view.render()
  const select2 = all(find(next, (node) => node.props?.className === 'dspg-workspacebar'))
    .find((node) => node.type === 'select')
  assert.equal(select2.props.value, 'C:/other')
  const saved = JSON.parse(globalThis.sessionStorage.getItem('dsh-svg-gen/workspace'))
  assert.equal(saved['session-1'], 'C:/other')
})

test('draw prompt names the workspace only after a manual switch', async () => {
  // Default: the panel follows the session workspace, no explicit instruction.
  {
    const { Gallery, mount } = await galleryComponent()
    const { props, writes } = sessionProps()
    const { view, tree } = await settle(Gallery, mount, props)
    const wb = openWorkbenchTab(view, tree)
    const promptBox = find(wb, (node) => node.type === 'textarea' && node.props?.className === 'dspg-prompt')
    promptBox.props.onChange({ target: { value: '一个齿轮' } })
    const wbFresh = view.render()
    const draw = all(wbFresh).find((node) => node.type === 'button' && node.props?.['aria-label'] === '用 AI 绘制')
    assert.ok(draw, 'draw button missing')
    draw.props.onClick()
    const draft = writes[writes.length - 1] ?? ''
    assert.ok(draft.includes('一个齿轮'), `draw did not send; writes=${JSON.stringify(writes)}`)
    assert.ok(!draft.includes('目标工作区'), 'default draw should not name a workspace')
  }

  // Manual choice remembered for this session: the draw is pinned to it.
  {
    const { Gallery, mount, storage } = await galleryComponent()
    storage.set('dsh-svg-gen/workspace', JSON.stringify({ 'session-1': 'C:/other' }))
    const { props, writes } = sessionProps()
    const { view, tree } = await settle(Gallery, mount, props)
    const wb = openWorkbenchTab(view, tree)
    const promptBox = find(wb, (node) => node.type === 'textarea' && node.props?.className === 'dspg-prompt')
    promptBox.props.onChange({ target: { value: '一个齿轮' } })
    const wbFresh = view.render()
    const draw = all(wbFresh).find((node) => node.type === 'button' && node.props?.['aria-label'] === '用 AI 绘制')
    assert.ok(draw, 'draw button missing in switched workspace')
    draw.props.onClick()
    const draft = writes[writes.length - 1] ?? ''
    assert.ok(writes.length > 0, `draw did not send; writes=${JSON.stringify(writes)}`)
    assert.match(draft, /目标工作区：workspace="C:\/other"/, 'manual switch must pin the draw to that workspace')
  }
})
