import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

/** A booted site in a fresh profile, driven like a person would: typing at the prompt, clicking a window */
describe.skipIf(browserName !== 'chromium')('the site in a real browser', () => {
  let server: PreviewServer
  let browser: Browser
  let page: Page

  // `ecmaos` is defined once the kernel is running
  const screen = () => page.evaluate(() => {
    if (!('ecmaos' in globalThis)) return ''
    const buffer = ecmaos.terminal.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
    return lines.join('\n').trimEnd()
  })
  const read = (file: string) => page.evaluate(file => ecmaos.fs.readFile(file, 'utf-8').catch(() => ''), file) as Promise<string>
  // the terminal's lines come without their trailing spaces
  const atPrompt = async () => (await screen()).split('\n').at(-1) === 'root:/root#'
  const type = async (line: string) => {
    await until(atPrompt, 30_000, 'the prompt')
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  /** blue, green, red of the first framebuffer's top left pixel */
  const framebufferColor = () => page.evaluate(() => [...ecmaos.kernel.framebuffers.list()[0]?.pixels.subarray(0, 3) ?? []].join())
  /** red, green, blue of the top left pixel the page shows in the window's canvas */
  const canvasColor = (title: string) => page.evaluate(title => {
    const box = [...document.querySelectorAll('.winbox')].find(box => box.querySelector('.wb-title')?.textContent === title)
    const canvas = box?.querySelector('canvas')
    return canvas ? [...canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data.subarray(0, 3)].join() : ''
  }, title)

  beforeAll(async () => {
    if (!existsSync(path.join(root, 'dist/index.html'))) throw new Error('no built site: run `pnpm build` in core/kernel first')
    server = await preview({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'warn', preview: { port: 0, open: false } })
    // SwiftShader gives a headless browser with no GPU its WebGL2
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  })

  afterEach(async ({ task }) => {
    if (task.result?.state !== 'fail' || !page) return
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, `${task.name.replace(/\W+/g, '-')}.png`) })
    // what the graphics programs printed, and the terminal, say why a window never came up
    for (const file of ['wlcomp', 'sdlgl', 'sdlpaint']) writeFileSync(path.join(shots, `${file}.out.txt`), await read(`/tmp/${file}.out`).catch(() => ''))
    writeFileSync(path.join(shots, 'terminal.txt'), await screen().catch(() => ''))
  })

  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })

  it('boots from an empty profile to a prompt', async () => {
    // The graphics programs (`wlcomp`, `sdlgl`, `sdlpaint`) are in the Everything profile only; without one a first boot asks for it
    await page.goto(`${server.resolvedUrls!.local[0]!}?profile=everything`)
    await until(atPrompt, 200_000, 'the prompt')
    expect(await page.evaluate(() => ecmaos.kernel.state)).toBe('running')
  })

  it('takes what is typed at the prompt', async () => {
    await type('echo typed at the keyboard > /tmp/typed.txt')
    await until(async () => (await read('/tmp/typed.txt')) !== '', 10_000, '/tmp/typed.txt')
    expect(await read('/tmp/typed.txt')).toBe('typed at the keyboard\n')
  })

  // The graphics programs are npm packages, not part of any profile. `ECMAOS_E2E_REGISTRY=http://localhost:4873` (a Verdaccio
  // that `pnpm publish:local` filled) installs the build about to be released instead of the published one
  it('installs the graphics programs', async () => {
    // a fresh profile has no signed index, which `apt update` would fetch
    const registry = `--allow-unsigned ${process.env.ECMAOS_E2E_REGISTRY ? `--registry=${process.env.ECMAOS_E2E_REGISTRY} ` : ''}`
    await type(`pkg install ${registry}@ecmaos-apps/sdlgl @ecmaos-apps/sdlpaint > /tmp/install.out 2>&1; echo done >> /tmp/install.out`)
    await until(async () => (await read('/tmp/install.out')).includes('done'), 180_000, 'the install')
    expect(await read('/tmp/install.out')).toContain('sdlgl')
    expect(await read('/tmp/install.out')).not.toMatch(/^(pkg|install):|error|failed|404|not found/im)
  })

  it('runs a WASI Preview 2 component', async () => {
    const bytes = readFileSync(path.join(root, 'tests/tree/wasi/fixtures/p2-echo.wasm')).toString('base64')
    await page.evaluate(bytes => ecmaos.fs.writeFile('/tmp/p2-echo.wasm', Uint8Array.from(atob(bytes), c => c.charCodeAt(0)), { mode: 0o755 }), bytes)
    await page.evaluate(() => ecmaos.fs.writeFile('/tmp/p2.in', 'from stdin\n'))
    await type('/tmp/p2-echo.wasm one two < /tmp/p2.in > /tmp/p2.out 2> /tmp/p2.err')
    await until(async () => (await read('/tmp/p2.err')) !== '', 30_000, 'the component to finish')
    expect(await read('/tmp/p2.out')).toBe('one\ntwo\nfrom stdin\n')
    expect(await read('/tmp/p2.err')).toBe('p2-echo: done\n')
  })

  it('shows an OpenGL ES program in a window, drawn by the browser\'s WebGL2', async () => {
    await type('wlcomp > /tmp/wlcomp.out 2>&1 &')
    await until(async () => (await read('/tmp/wlcomp.out')).includes('listening'), 60_000, 'wlcomp')
    await type('sdlgl 160 120 > /tmp/sdlgl.out 2>&1 &')
    await until(async () => (await read('/tmp/sdlgl.out')).includes('WebGL2 through /dev/gl'), 90_000, 'sdlgl to start')
    // the first frame clears to gray 0.2, rendered by the browser and read back into the framebuffer
    await until(async () => (await framebufferColor()) === '51,51,51', 30_000, 'the gray frame')
    await until(async () => (await canvasColor('sdlgl')) === '51,51,51', 10_000, 'the gray frame on the page')
  })

  it('sends keys to the window that was clicked', async () => {
    const box = page.locator('.winbox', { has: page.locator('.wb-title', { hasText: 'sdlgl' }) })
    await box.locator('canvas').click()
    await page.keyboard.press('r')
    await until(async () => (await read('/tmp/sdlgl.out')).includes('sdlgl: red'), 10_000, 'the program to see the key')
    await until(async () => (await framebufferColor()) === '0,0,255', 10_000, 'the red frame')
    await until(async () => (await canvasColor('sdlgl')) === '255,0,0', 10_000, 'the red frame on the page')
  })

  it('ends the program when its window is closed', async () => {
    const box = page.locator('.winbox', { has: page.locator('.wb-title', { hasText: 'sdlgl' }) })
    await box.locator('.wb-close').click()
    await until(() => page.evaluate(() => ecmaos.kernel.framebuffers.list().length === 0), 20_000, 'the window to go')
    await until(() => page.evaluate(() => ecmaos.kernel.windows.list().length === 0), 20_000, 'the window list to empty')
    expect(await read('/tmp/sdlgl.out')).not.toContain('ERROR')
  })

  it('shows a program that draws into its window surface, which stays in memory though the browser has WebGL2', async () => {
    await page.evaluate(() => ecmaos.terminal.focus())   // the keyboard was the closed window's
    await type('sdlpaint 200 150 > /tmp/sdlpaint.out 2>&1 &')
    // the paper, below the palette
    const paper = () => page.evaluate(() => {
      const box = [...document.querySelectorAll('.winbox')].find(box => box.querySelector('.wb-title')?.textContent === 'sdlpaint')
      const canvas = box?.querySelector('canvas')
      return canvas ? [...canvas.getContext('2d')!.getImageData(100, 100, 1, 1).data.subarray(0, 3)].join() : ''
    })
    await until(async () => (await paper()) === '250,250,250', 90_000, 'the paper on the page')
    // shown at its own size: the window grew by its title bar rather than squeezing the picture
    expect(await page.evaluate(() => {
      const box = [...document.querySelectorAll('.winbox')].find(box => box.querySelector('.wb-title')?.textContent === 'sdlpaint')
      const canvas = box?.querySelector('canvas')
      return canvas ? [canvas.clientWidth, canvas.clientHeight] : []
    })).toEqual([200, 150])
    const box = page.locator('.winbox', { has: page.locator('.wb-title', { hasText: 'sdlpaint' }) })
    await box.locator('.wb-close').click()
    await until(() => page.evaluate(() => ecmaos.kernel.windows.list().length === 0), 20_000, 'the window to go')
    expect(await read('/tmp/sdlpaint.out')).toBe('')
  })

  it('draws with SDL\'s OpenGL ES 2 renderer: a fill, a texture and blending, read back as drawn', async () => {
    const bytes = readFileSync(path.join(root, 'tests/tree/wasi/fixtures/sdl-render.wasm')).toString('base64')
    await page.evaluate(bytes => ecmaos.fs.writeFile('/tmp/sdl-render', Uint8Array.from(atob(bytes), c => c.charCodeAt(0)), { mode: 0o755 }), bytes)
    await page.evaluate(() => ecmaos.terminal.focus())
    await type('/tmp/sdl-render opengles2 > /tmp/sdl-render.out 2>&1')
    await until(async () => /passed|failed|BAD|error/.test(await read('/tmp/sdl-render.out')), 90_000, 'sdl-render to finish')
    const out = await read('/tmp/sdl-render.out')
    expect(out).toContain('renderer opengles2')
    expect(out).not.toContain('BAD')
    expect(out).toContain('passed')
  })
})
