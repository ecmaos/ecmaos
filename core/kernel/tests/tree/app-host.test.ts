import { beforeAll, describe, expect, it, vi } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { serveApp, readManifest } from '#lib/app-host.ts'
import { frameDocument } from '#lib/display-sandbox.ts'
import '#lib/display-sandbox/relay.js'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

describe('serveApp', () => {
  let kernel: Kernel
  let call: (op: string, args: unknown[]) => Promise<unknown>
  const resized = vi.fn()

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    await kernel.filesystem.fs.writeFile('/tmp/range.bin', Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))
    const win = { id: 'w', onCall: (handler: typeof call) => { call = handler }, setTitle() {}, close() {}, resize: resized }
    serveApp(kernel, { context: kernel.shell.context, pid: 1 } as never, win as never, { source: '', command: 'probe', args: [], cwd: '/', env: {}, pid: 1, uid: 0, gid: 0 })
  }, 60000)

  const bytes = (value: unknown) => Uint8Array.from(atob((value as { $bytes: string }).$bytes), char => char.charCodeAt(0))

  it('reads a range of a file, short at the end', async () => {
    expect([...bytes(await call('fs.readRange', ['/tmp/range.bin', 2, 4]))]).toEqual([2, 3, 4, 5])
    expect([...bytes(await call('fs.readRange', ['/tmp/range.bin', 8, 4]))]).toEqual([8, 9])
  })

  it('refuses a range that makes no sense', async () => {
    await expect(call('fs.readRange', ['/tmp/range.bin', -1, 4])).rejects.toThrow(/bad range/)
    await expect(call('fs.readRange', ['/tmp/range.bin', 0, 1.5])).rejects.toThrow(/bad range/)
  })

  it('sizes the window as the app asks, within bounds, and refuses nonsense', async () => {
    await call('window.resize', [321.4, 123])
    expect(resized).toHaveBeenLastCalledWith(321, 123)
    await call('window.resize', [1e9, 50])
    expect(resized).toHaveBeenLastCalledWith(8192, 50)
    for (const bad of [[0, 5], [-1, 5], [NaN, 5], ['x', 5], [5]]) await expect(call('window.resize', bad)).rejects.toThrow(/bad size/)
  })

  describe('network permission', () => {
    const pkg = async (dir: string, network: unknown, uid: number) => {
      await kernel.filesystem.fs.mkdir(dir, { recursive: true })
      await kernel.filesystem.fs.writeFile(`${dir}/package.json`, JSON.stringify({ ecmaos: { app: { permissions: { network } } } }), { mode: 0o644 })
      await kernel.filesystem.fs.chown(`${dir}/package.json`, uid, uid)
      await kernel.filesystem.fs.writeFile(`${dir}/app.js`, '')
      return `${dir}/app.js`
    }

    it('takes the origins a root-owned package lists, and only plain origins', async () => {
      const file = await pkg('/usr/local/lib/net', ['https://api.example.com', 'https://*.cdn.example.com', 'http://localhost:8080', "'unsafe-eval'", 'https://x.com; script-src *', 5], 0)
      expect((await readManifest(kernel, file)).network).toEqual(['https://api.example.com', 'https://*.cdn.example.com', 'http://localhost:8080'])
    })

    it('ignores what a package a user owns asks for', async () => {
      const file = await pkg('/tmp/usernet', ['https://api.example.com'], 1000)
      expect((await readManifest(kernel, file)).network).toBeUndefined()
    })

    const mounted = (network?: string[]) => {
      const parent = document.createElement('div')
      document.body.append(parent)
      const mount = globalThis.ecmaosMountApp!(parent, { source: '', command: 'x', args: [], cwd: '/', env: {}, pid: 1, uid: 0, gid: 0, network }, frameDocument, () => {})
      const frame = parent.querySelector('iframe')!
      mount.dispose()
      return frame.srcdoc
    }

    it('gives the frame no network by default', () => {
      const doc = mounted()
      expect(doc).toContain("default-src 'none'")
      expect(doc).toContain('connect-src blob: data: ')
      expect(doc).not.toMatch(/connect-src[^;]*https?:/)
    })

    it('opens the frame to the origins given, and drops anything else', () => {
      const doc = mounted(['https://api.example.com', 'https://a.com; script-src *'])
      expect(doc).toMatch(/connect-src blob: data: https:\/\/api\.example\.com/)
      expect(doc).not.toContain('script-src *')
    })
  })
  describe('what a frame may send', () => {
    const launch = { source: '', command: 'x', args: [], cwd: '/', env: {}, pid: 1, uid: 0, gid: 0 }
    const setup = () => {
      const parent = document.createElement('div')
      document.body.append(parent)
      const send = vi.fn(), move = vi.fn()
      const mount = globalThis.ecmaosMountApp!(parent, launch, frameDocument, send, undefined, move)
      const frame = parent.querySelector('iframe')!
      const posted = vi.spyOn(frame.contentWindow!, 'postMessage')
      const post = (data: unknown, source: unknown = frame.contentWindow) => window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }))
      return { send, move, mount, post, posted }
    }

    it('takes only well-formed calls from its own frame', () => {
      const { send, mount, post } = setup()
      post({ type: 'call', n: 1, op: 'fs.stat', args: [] })
      post({ type: 'call', n: 2, op: 'fs.stat', args: [] }, window)
      post({ type: 'call', n: 1.5, op: 'fs.stat', args: [] })
      post({ type: 'call', n: 3, op: 'x'.repeat(65), args: [] })
      post({ type: 'call', n: 4, op: 'fs.stat', args: 'no' })
      expect(send).toHaveBeenCalledTimes(1)
      mount.dispose()
    })

    it('limits the calls it has open, and tells the frame when it refuses', () => {
      const { send, mount, post, posted } = setup()
      for (let n = 0; n < 70; n++) post({ type: 'call', n, op: 'fs.stat', args: [] })
      expect(send).toHaveBeenCalledTimes(64)
      expect(posted).toHaveBeenCalledWith({ type: 'result', n: 64, error: 'too many calls at once' }, '*')
      mount.result(0, null)
      post({ type: 'call', n: 100, op: 'fs.stat', args: [] })
      expect(send).toHaveBeenCalledTimes(65)
      post({ type: 'call', n: 100, op: 'fs.stat', args: [] })
      expect(send).toHaveBeenCalledTimes(65)
      mount.dispose()
    })

    it('clamps how far one drag report moves the window', () => {
      const { move, mount, post } = setup()
      post({ type: 'move', dx: 1e9, dy: -1e9 })
      post({ type: 'move', dx: Infinity, dy: 1 })
      expect(move).toHaveBeenCalledTimes(1)
      expect(move).toHaveBeenCalledWith(4096, -4096)
      mount.dispose()
    })
  })
})
