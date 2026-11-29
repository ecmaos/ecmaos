import { afterEach, describe, it, expect, vi } from 'vitest'
import { WindowServer } from '#windowserver.ts'
import { WinBoxRenderer } from '#windows.ts'

describe('WinBoxRenderer', () => {
  // WinBox is loaded on demand (it touches `document` at import), so the renderer must be initialised first
  async function newWindows() {
    const windows = new WindowServer()
    const renderer = new WinBoxRenderer()
    await renderer.init()
    windows.registerRenderer(renderer)
    return windows
  }

  it('should create a new window', async () => {
    const windows = await newWindows()
    const win = windows.create()
    expect(win).toBeDefined()
    expect(win.body).toBeInstanceOf(HTMLElement)
  })

  it('should create a new window with a custom id', async () => {
    const windows = await newWindows()
    const win = windows.create({ id: 'test' })
    expect(win.id).toBe('test')
    expect(win.dom.id).toBe('test')
  })

  it('should create a new window with a custom title', async () => {
    const windows = await newWindows()
    const win = windows.create({ title: 'Test' })
    expect(win.info.title).toBe('Test')
    expect(win.dom.querySelector('.wb-title')?.textContent).toBe('Test')
  })

  it('should mount an element into the window', async () => {
    const windows = await newWindows()
    const win = windows.create()
    const child = document.createElement('p')
    win.mount(child)
    expect(win.body.contains(child)).toBe(true)
  })

  it('should close a window', async () => {
    const windows = await newWindows()
    const win = windows.create()
    windows.close(win.id)
    expect(windows.get(win.id)).toBeUndefined()
    expect(document.getElementById(String(win.id))).toBeNull()
  })

  it('should drop a window the user closes', async () => {
    const windows = await newWindows()
    const win = windows.create()
    ;(win.dom.querySelector('.wb-close') as HTMLElement).click()
    expect(windows.get(win.id)).toBeUndefined()
  })

  it('should track minimizing in the server and the body class', async () => {
    const windows = await newWindows()
    const win = windows.create()
    win.setState('minimized')
    expect(win.info.state).toBe('minimized')
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(document.body.classList.contains('has-minimized-windows')).toBe(true)
    win.close(true)
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(document.body.classList.contains('has-minimized-windows')).toBe(false)
  })

  it('should hide minimized windows when a shell shows them, and dock them again after', async () => {
    const windows = await newWindows()
    const win = windows.create()
    const box = () => win.dom as HTMLElement
    const before = { ...win.info.geometry }
    windows.setMinimizeMode('hidden')
    ;(win.dom as unknown as { winbox: { minimize(): void } }).winbox.minimize()
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(win.info.state).toBe('minimized')
    expect(box().classList.contains('hide')).toBe(true)
    expect(document.body.classList.contains('has-minimized-windows')).toBe(false)

    win.focus()
    expect(win.info.state).toBe('normal')
    expect(win.info.geometry).toEqual(before)
    expect(box().classList.contains('hide')).toBe(false)
    expect(box().classList.contains('min')).toBe(false)

    win.setState('minimized')
    windows.setMinimizeMode('dock')
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(box().classList.contains('hide')).toBe(false)
    expect(box().classList.contains('min')).toBe(true)
    expect(document.body.classList.contains('has-minimized-windows')).toBe(true)
    win.close(true)
  })

  it('should hide a window that is on another workspace and show it again', async () => {
    const windows = await newWindows()
    const win = windows.create()
    const box = () => win.dom as HTMLElement
    windows.setWorkspaceCount(4)
    windows.switchWorkspace(1)
    expect(box().classList.contains('hide')).toBe(true)
    windows.switchWorkspace(0)
    expect(box().classList.contains('hide')).toBe(false)

    // minimized and hidden by the shell, then moved away and back: still hidden
    windows.setMinimizeMode('hidden')
    win.setState('minimized')
    windows.moveToWorkspace(win.id, 2)
    windows.moveToWorkspace(win.id, 0)
    expect(box().classList.contains('hide')).toBe(true)
    windows.setMinimizeMode('dock')
    win.close(true)
  })

  it('should bring a maximized window back maximized after minimizing it', async () => {
    const windows = await newWindows()
    const win = windows.create()
    const box = (win.dom as unknown as { winbox: { max: boolean, min: boolean, minimize(): void } }).winbox
    win.setState('maximized')
    expect(box.max).toBe(true)
    box.minimize()
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(win.info.state).toBe('minimized')
    win.focus()
    expect(win.info.state).toBe('maximized')
    expect(box.max).toBe(true)
    expect(box.min).toBe(false)
    win.close(true)
  })

  it('should report a user move back to the server', async () => {
    const windows = await newWindows()
    const win = windows.create({ x: 0, y: 0 })
    ;(win.dom as unknown as { winbox: { move(x: number, y: number): void } }).winbox.move(40, 50)
    await Promise.resolve()
    expect(win.info.geometry).toMatchObject({ x: 40, y: 50 })
  })

  it('should keep new windows out of the work area', async () => {
    const windows = await newWindows()
    windows.setWorkarea({ bottom: 40 })
    const win = windows.create({ max: true })
    const box = (win.dom as unknown as { winbox: { bottom: number } }).winbox
    expect(box.bottom).toBe(40)
    windows.setWorkarea({ bottom: 0 })
  })
})

/**
 * An app in a window: its code runs in a sandboxed frame (`display-sandbox/relay.js`, which a browser runs and jsdom cannot),
 * so these use a stand-in for the mount and check what the renderer does around it. The sandbox itself is checked in a
 * real browser.
 */
describe('WinBoxRenderer showing an app', () => {
  const launch = { source: 'export const display = () => {}', command: 'probe', args: ['a'], cwd: '/', env: {}, pid: 1, uid: 0, gid: 0 }
  const real = globalThis.ecmaosMountApp

  afterEach(() => {
    globalThis.ecmaosMountApp = real
    vi.restoreAllMocks()
  })

  async function setup() {
    const windows = new WindowServer()
    const renderer = new WinBoxRenderer()
    await renderer.init()
    windows.registerRenderer(renderer)
    const mounted = { result: vi.fn(), dispose: vi.fn() }
    let send!: (call: number, op: string, args: unknown[]) => void
    let onDirty!: (dirty: boolean) => void
    let onMove!: (dx: number, dy: number) => void
    const mount = vi.fn((_parent: HTMLElement, _launch: unknown, _document: string, sendCall: typeof send, dirty?: typeof onDirty, move?: typeof onMove) => { send = sendCall; onDirty = dirty!; onMove = move!; return mounted })
    globalThis.ecmaosMountApp = mount as never
    return { windows, mount, mounted, send: (...args: Parameters<typeof send>) => send(...args), dirty: (value: boolean) => onDirty(value), move: (dx: number, dy: number) => onMove(dx, dy) }
  }

  it('mounts the app in the window, with the document its frame is loaded with', async () => {
    const { windows, mount } = await setup()
    const win = windows.create({ title: 'probe' })
    win.setContent({ app: launch })
    expect(mount).toHaveBeenCalledTimes(1)
    const [parent, given, frame] = mount.mock.calls[0]!
    expect(win.body.contains(parent)).toBe(true)
    expect(given).toBe(launch)
    expect(frame).toContain('<script>')
  })

  it('answers what the app asks through whoever the window\'s creator named, and tells it when that fails', async () => {
    const { windows, mounted, send } = await setup()
    const win = windows.create()
    win.onCall(async (op, args) => { if (op === 'boom') throw new Error('refused'); return { op, args } })
    win.setContent({ app: launch })
    send(1, 'fs.stat', ['/x'])
    send(2, 'boom', [])
    send(3, 'quiet', [])
    await vi.waitFor(() => expect(mounted.result).toHaveBeenCalledTimes(3))
    expect(mounted.result).toHaveBeenCalledWith(1, { op: 'fs.stat', args: ['/x'] })
    expect(mounted.result).toHaveBeenCalledWith(2, undefined, 'refused')
  })

  it('tells the app when its window goes, whoever closes it', async () => {
    const first = await setup()
    const byUser = first.windows.create()
    byUser.setContent({ app: launch })
    ;(byUser.dom.querySelector('.wb-close') as HTMLElement).click()
    expect(first.mounted.dispose).toHaveBeenCalledTimes(1)
    expect(first.windows.get(byUser.id)).toBeUndefined()

    const second = await setup()
    const byServer = second.windows.create()
    byServer.setContent({ app: launch })
    second.windows.close(byServer.id)
    expect(second.mounted.dispose).toHaveBeenCalledTimes(1)
  })

  it('asks before the user closes a window whose app has unsaved changes, and keeps it open if they decline', async () => {
    const { windows, mounted, dirty } = await setup()
    const win = windows.create()
    win.setContent({ app: launch })
    dirty(true)
    const confirm = vi.spyOn(globalThis, 'confirm').mockReturnValue(false)
    ;(win.dom.querySelector('.wb-close') as HTMLElement).click()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(windows.get(win.id)).toBeDefined()
    expect(mounted.dispose).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    ;(win.dom.querySelector('.wb-close') as HTMLElement).click()
    expect(windows.get(win.id)).toBeUndefined()
    expect(mounted.dispose).toHaveBeenCalledTimes(1)
    expect(globalThis.window.onbeforeunload).toBeNull()
  })

  it('does not ask when the machine closes the window (a killed process), or when nothing is unsaved', async () => {
    const { windows, dirty } = await setup()
    const confirm = vi.spyOn(globalThis, 'confirm').mockReturnValue(false)
    const killed = windows.create()
    killed.setContent({ app: launch })
    dirty(true)
    windows.close(killed.id, true)
    expect(windows.get(killed.id)).toBeUndefined()

    const clean = windows.create()
    clean.setContent({ app: launch })
    dirty(true)
    dirty(false)
    ;(clean.dom.querySelector('.wb-close') as HTMLElement).click()
    expect(windows.get(clean.id)).toBeUndefined()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('takes nothing else as content: other things are mounted as elements', async () => {
    const { windows } = await setup()
    const win = windows.create()
    expect(() => win.setContent({ text: 'hello' })).toThrow(/an app, or an element/)
  })

  it('moves the window as the app drags it, and not while it is maximized', async () => {
    const { windows, move } = await setup()
    const win = windows.create({ x: 10, y: 20 })
    win.setContent({ app: launch })
    move(5, -3)
    await Promise.resolve()
    expect(win.info.geometry).toMatchObject({ x: 15, y: 17 })
    ;(win.dom as unknown as { winbox: { max: boolean } }).winbox.max = true
    move(100, 100)
    await Promise.resolve()
    expect(win.info.geometry).toMatchObject({ x: 15, y: 17 })
  })

  it('draws a frameless window with no header, border or shadow', async () => {
    const { windows } = await setup()
    const plain = windows.create()
    const bare = windows.create({ frameless: true })
    expect(plain.dom.classList.contains('no-header')).toBe(false)
    expect(bare.dom.classList.contains('no-header')).toBe(true)
    expect(bare.dom.classList.contains('no-shadow')).toBe(true)
    expect(bare.body.style.background).toBe('transparent')
    expect(plain.body.style.background).not.toBe('transparent')
    expect(bare.info.frameless).toBe(true)
  })
})

