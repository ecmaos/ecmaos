import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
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
 * What every browser the README claims has to do: boot from an empty profile, take what is typed, run programs, pipe
 * between them, and keep a file. Run once per browser (`E2E_BROWSER=chromium|firefox|webkit`); the graphics, WebGL2 and
 * WASI Preview 2 checks are in `desktop.e2e.ts` and only run in Chromium.
 */
describe(`the site boots and works in ${browserName}`, () => {
  let server: PreviewServer
  let browser: Browser
  let page: Page

  const screen = () => page.evaluate(() => {
    if (!('ecmaos' in globalThis)) return ''
    const buffer = ecmaos.terminal.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
    return lines.join('\n').trimEnd()
  })
  const read = (file: string) => page.evaluate(file => ecmaos.fs.readFile(file, 'utf-8').catch(() => ''), file) as Promise<string>
  const atPrompt = async () => (await screen()).split('\n').at(-1) === 'root:/root#'
  const type = async (line: string) => {
    await until(atPrompt, 30_000, 'the prompt')
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }

  beforeAll(async () => {
    if (!existsSync(path.join(root, 'dist/index.html'))) throw new Error('no built site: run `pnpm build` in core/kernel first')
    server = await preview({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'warn', preview: { port: 0, open: false } })
    browser = await { chromium, firefox, webkit }[browserName].launch()
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.on('pageerror', error => console.error(`[${browserName} pageerror]`, error.message))
  })

  afterEach(async ({ task }) => {
    if (task.result?.state !== 'fail' || !page) return
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, `${browserName}-${task.name.replace(/\W+/g, '-')}.png`) })
  })

  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })

  it('boots from an empty profile to a prompt', async () => {
    await page.goto(`${server.resolvedUrls!.local[0]!}?profile=minimal`)
    await until(atPrompt, 200_000, 'the prompt')
    expect(await page.evaluate(() => ecmaos.kernel.state)).toBe('running')
  })

  it('takes what is typed at the prompt and keeps the file', async () => {
    await type('echo typed at the keyboard > /root/typed.txt')
    await until(async () => (await read('/root/typed.txt')) !== '', 10_000, '/root/typed.txt')
    expect(await read('/root/typed.txt')).toBe('typed at the keyboard\n')
  })

  it('pipes one program into another', async () => {
    await type('echo one two three | wc -w > /tmp/pipe.txt')
    await until(async () => (await read('/tmp/pipe.txt')) !== '', 20_000, '/tmp/pipe.txt')
    expect((await read('/tmp/pipe.txt')).trim()).toBe('3')
  })

  it('runs a WebAssembly program as a process', async () => {
    // an ordinary `emcc` build, which needs no installed program; it writes a file and exits with 3
    const bytes = readFileSync(path.join(root, 'tests/tree/wasi/fixtures/emcc-hello.wasm')).toString('base64')
    await page.evaluate(bytes => ecmaos.fs.writeFile('/tmp/emcc-hello.wasm', Uint8Array.from(atob(bytes), c => c.charCodeAt(0)), { mode: 0o755 }), bytes)
    await type('/tmp/emcc-hello.wasm > /tmp/emcc-hello.out 2>&1')
    await until(async () => (await read('/tmp/emcc-hello.out')).includes('hello from emscripten'), 60_000, `the program's output; the screen ends:\n${(await screen()).split('\n').slice(-8).join('\n')}\n`)
    expect(await read('/tmp/emtest-out.txt')).toBe('wrote this\n')
  })

  it('keeps a file in the home directory across a reload', async () => {
    await page.reload()
    await until(async () => (await screen()).split('\n').at(-1) === 'root:/root#', 120_000, 'the prompt after a reload')
    expect(await read('/root/typed.txt')).toBe('typed at the keyboard\n')
  })
})
