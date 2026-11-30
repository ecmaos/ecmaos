import { existsSync, mkdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { preview, type PreviewServer } from 'vite'

import { browserName } from './browser'

const root = path.resolve(import.meta.dirname, '../..')
const shots = path.join(root, 'test-results')

/* eslint-disable @typescript-eslint/no-explicit-any -- `ecmaos` is the page's debug global, typed only in the page */
declare const ecmaos: any

const until = async (check: () => Promise<boolean>, ms = 30_000, what = String(check)) => {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

/**
 * An app in its sandbox, in the browser that enforces it: the frame has an opaque origin, no network, and only the
 * files the bridge hands it. (What the bridge refuses a user is checked in `app-sandbox-access.test.ts`; jsdom cannot run a frame.)
 */
describe.skipIf(browserName !== 'chromium')('a sandboxed app in a real browser', () => {
  let server: PreviewServer
  /** Another origin, one that answers a page that is not its own (CORS): the site is cross-origin isolated, so a request to anyone else needs that */
  let other: Server
  let browser: Browser
  let page: Page

  const screen = () => page.evaluate(() => {
    if (!('ecmaos' in globalThis)) return ''
    const buffer = ecmaos.terminal.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
    return lines.join('\n').trimEnd()
  })
  const atPrompt = async () => (await screen()).split('\n').at(-1) === 'root:/root#'
  const type = async (line: string) => {
    await until(atPrompt, 30_000, 'the prompt')
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  const read = (file: string) => page.evaluate(file => ecmaos.fs.readFile(file, 'utf-8').catch(() => ''), file) as Promise<string>

  /** Installs an app as a package a user could not have written: root's, with a manifest */
  const install = (name: string, manifest: object, source: string) => page.evaluate(async ([name, manifest, source]) => {
    const fs = ecmaos.fs
    await fs.mkdir(`/usr/local/lib/${name}`, { recursive: true })
    await fs.mkdir('/usr/local/bin', { recursive: true })
    await fs.writeFile(`/usr/local/lib/${name}/package.json`, manifest, { mode: 0o644 })
    await fs.writeFile(`/usr/local/lib/${name}/index.js`, source, { mode: 0o755 })
    await fs.symlink(`/usr/local/lib/${name}/index.js`, `/usr/local/bin/${name}`)
  }, [name, JSON.stringify(manifest), source] as const)

  const probe = [
    '#!/bin/app',
    'export const display = async (sdk) => {',
    '  const seen = {}',
    '  const attempt = async (name, run) => { try { seen[name] = await run() } catch (error) { seen[name] = "blocked: " + (error?.name ?? error) + " " + (error?.message ?? "") } }',
    '  await attempt("origin", () => location.origin)',
    '  await attempt("parent", () => parent.document.title)',
    '  await attempt("storage", () => localStorage.length)',
    '  await attempt("cookie", () => document.cookie)',
    '  await attempt("fetch", async () => await (await fetch("@@URL@@")).text())',
    '  await attempt("file", async () => await sdk.fs.readFile("/etc/hostname", "utf8"))',
    '  await attempt("user", () => sdk.uid)',
    '  await sdk.fs.writeFile("/tmp/probe.json", JSON.stringify(seen))',
    '  sdk.exit(0)',
    '}'
  ].join('\n')

  beforeAll(async () => {
    if (!existsSync(path.join(root, 'dist/index.html'))) throw new Error('no built site: run `pnpm build` in core/kernel first')
    server = await preview({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'warn', preview: { port: 0, open: false } })
    other = createServer((_request, response) => { response.setHeader('Access-Control-Allow-Origin', '*'); response.end('hello') })
    await new Promise<void>(resolve => other.listen(0, '127.0.0.1', resolve))
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  })

  afterEach(async ({ task }) => {
    if (task.result?.state !== 'fail' || !page) return
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, `sandbox-${task.name.replace(/\W+/g, '-')}.png`) })
  })

  afterAll(async () => {
    await browser?.close()
    await server?.close()
    other?.close()
  })

  it('boots from an empty profile', async () => {
    await page.goto(server.resolvedUrls!.local[0]!)
    await until(atPrompt, 200_000, 'the prompt')
  })

  it('runs an app with a manifest in a window, and the app can reach only what the bridge gives it', async () => {
    await install('probe', { ecmaos: { app: { title: 'Probe', width: 300, height: 200 } } }, probe.replace('@@URL@@', `http://127.0.0.1:${(other.address() as AddressInfo).port}/`))
    await type('probe')
    await until(async () => (await read('/tmp/probe.json')) !== '', 30_000, 'the app to report')
    const seen = JSON.parse(await read('/tmp/probe.json'))
    // an opaque origin: the app has no way to the page, or to anything stored for it
    expect(seen.origin).toBe('null')
    expect(seen.parent).toMatch(/^blocked/)
    expect(seen.storage).toMatch(/^blocked/)
    expect(seen.cookie).toMatch(/^blocked/)
    // no network unless the root-owned manifest lists the origin
    expect(seen.fetch).toMatch(/^blocked/)
    // the bridge still works
    expect(seen.file).toBe(await read('/etc/hostname'))
    await until(async () => (await page.evaluate(() => document.querySelectorAll('.winbox').length)) === 0, 15_000, 'the window to go when the app exits')
  })

  it('opens the network to the origins a root-owned manifest lists', async () => {
    await page.evaluate(() => ecmaos.fs.unlink('/tmp/probe.json').catch(() => {}))
    const origin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`
    await install('netprobe', { ecmaos: { app: { title: 'Net', permissions: { network: [origin] } } } }, probe.replace('@@URL@@', origin + '/'))
    await type('netprobe')
    await until(async () => (await read('/tmp/probe.json')) !== '', 30_000, 'the app to report')
    // the frame may reach the listed origin, and only that; everything else stays shut
    const seen = JSON.parse(await read('/tmp/probe.json'))
    expect(seen.fetch).toBe('hello')
    expect(seen.parent).toMatch(/^blocked/)
  })
  it('lets an app size its window', async () => {
    await install('sizer', { ecmaos: { app: { title: 'Sizer', frameless: true, width: 100, height: 100 } } }, [
      '#!/bin/app',
      'export const display = async (sdk) => {',
      '  await sdk.window.resize(321, 123)',
      '  await new Promise(resolve => setTimeout(resolve, 4000))',
      '  sdk.exit(0)',
      '}'
    ].join('\n'))
    await type('sizer')
    const size = () => page.evaluate(() => { const box = document.querySelector('.winbox') as HTMLElement | null; return box ? [box.offsetWidth, box.offsetHeight] : [] })
    await until(async () => (await size())[0] === 321, 15_000, 'the window to be resized')
    expect(await size()).toEqual([321, 123])
    await until(async () => (await page.evaluate(() => document.querySelectorAll('.winbox').length)) === 0, 15_000, 'the app to end')
  })

  it('gives an app the files of the user who ran it, and no others', async () => {
    await install('whoami-probe', { ecmaos: { app: { title: 'Who' } } }, [
      '#!/bin/app',
      'export const display = async (sdk) => {',
      '  const seen = { uid: sdk.uid }',
      '  const attempt = async (name, run) => { try { await run(); seen[name] = "allowed" } catch (error) { seen[name] = String(error?.message ?? error) } }',
      '  await attempt("secret", () => sdk.fs.readFile("/root-secret", "utf8"))',
      '  await attempt("rootdir", () => sdk.fs.readdir("/root"))',
      '  await attempt("rootwrite", () => sdk.fs.writeFile("/root/planted", "x"))',
      '  await attempt("public", () => sdk.fs.readFile("/etc/hostname", "utf8"))',
      '  await attempt("own", () => sdk.fs.writeFile("/home/alice/own", "mine"))',
      '  await sdk.fs.writeFile("/home/alice/seen.json", JSON.stringify(seen))',
      '  sdk.exit(0)',
      '}'
    ].join('\n'))
    await page.evaluate(async () => {
      const kernel = ecmaos.kernel
      await ecmaos.fs.writeFile('/root-secret', 'only root', { mode: 0o600 })
      await kernel.users.add({ username: 'alice', password: 'wonder', home: '/home/alice', shell: '/bin/ecmash' })
      const user = [...kernel.users.all.values()].find((user: any) => user.username === 'alice')
      await ecmaos.fs.mkdir('/home/alice', { recursive: true })
      await ecmaos.fs.chown('/home/alice', user.uid, user.gid)
      const cred = { uid: user.uid, gid: user.gid, suid: user.uid, sgid: user.gid, euid: user.uid, egid: user.gid, groups: [user.gid] }
      await kernel.startSession(kernel.shell, user, cred, { startupFiles: false })
      kernel.shell.cwd = '/home/alice'
      await kernel.shell.execute('whoami-probe')
    })
    const seen = JSON.parse(await read('/home/alice/seen.json'))
    expect(seen.uid).toBeGreaterThan(0)
    expect(seen).toMatchObject({ secret: expect.stringContaining('EACCES'), rootdir: expect.stringContaining('EACCES'), rootwrite: expect.stringContaining('EACCES'), public: 'allowed', own: 'allowed' })
    expect(await read('/root/planted')).toBe('')
  })
})
