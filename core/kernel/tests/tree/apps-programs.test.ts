import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

// the test environment stubs the ES import of node:fs, so the real modules come from the process
const builtin = <T>(id: string) => (process as unknown as { getBuiltinModule: (id: string) => T }).getBuiltinModule(id)
const nodeFs = builtin<typeof import('node:fs')>('node:fs')
const nodePath = builtin<typeof import('node:path')>('node:path')

const appsDir = nodePath.resolve(nodePath.dirname(new URL(import.meta.url).pathname), '../../../../apps')
const built = (name: string) => nodePath.join(appsDir, name, 'dist/index.js')
const available = ['boilerplate', 'news', 'ai', 'web3', 'edit'].every(name => nodeFs.existsSync(built(name)))

async function waitFor(check: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: timed out')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

/**
 * The terminal programs of `apps/` (`boilerplate`, `news`, `ai`, `web3`, `edit`) are plain Node programs with no ecmaOS
 * header: `process`, `node:fs` and a terminal in raw mode, run by `/bin/node` like any other. They are run here as they
 * are on disk after a build (`pnpm --filter "./apps/*" build`).
 */
describe.skipIf(!available)('the programs in apps/', () => {
  let kernel: Kernel
  let server: Server
  let base = ''
  const type = (data: string) => kernel.terminal.input(data, true)
  const foregroundReady = () => waitFor(() => kernel.shell.foregroundJob?.processes.length === 1 && kernel.terminal.ttyInputAttached)

  const run = async (command: string) => {
    const code = await kernel.shell.execute(`${command} > /tmp/prog.out 2> /tmp/prog.err < /dev/null`)
    return { code, out: await kernel.filesystem.fs.readFile('/tmp/prog.out', 'utf8'), err: await kernel.filesystem.fs.readFile('/tmp/prog.err', 'utf8') }
  }

  beforeAll(async () => {
    server = process.getBuiltinModule('node:http').createServer((req, res) => {
      let body = ''
      req.on('data', chunk => { body += String(chunk) })
      req.on('end', () => {
        if (req.url === '/NEWS.md') { res.end('# News\n---\nfirst entry\n---\nsecond entry\n---\nthird entry\n'); return }
        // an OpenAI-compatible server: it answers with what it was asked
        const asked = JSON.parse(body || '{}') as { messages?: { content: string }[] }
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: `echo: ${asked.messages?.at(-1)?.content}` } }] }))
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
    ;(kernel.terminal as unknown as { _isMobile: boolean })._isMobile = false

    await kernel.filesystem.fs.mkdir('/tmp/apps', { recursive: true })
    for (const name of ['boilerplate', 'news', 'ai', 'web3', 'edit']) {
      const source = nodeFs.readFileSync(built(name), 'utf8')
      // what `install` does with a package's bin: no header, so the file is a Node program
      expect(source.startsWith('#!')).toBe(false)
      await kernel.filesystem.fs.writeFile(`/tmp/apps/${name}.mjs`, source)
    }
  }, 120000)

  afterAll(() => { server?.close() })

  it('boilerplate reads its arguments from process', async () => {
    const { code, out } = await run('node /tmp/apps/boilerplate.mjs there')
    expect(code).toBe(0)
    expect(out).toContain('Hello, there, from ')
    expect(out).toContain('ARGS: there')
  })

  it('news prints the newest entries, as many as asked', async () => {
    const { code, out } = await run(`node /tmp/apps/news.mjs 2 ${base}/NEWS.md`)
    expect(code).toBe(0)
    expect(out).toBe('first entry\nsecond entry\n')
    expect((await run(`node /tmp/apps/news.mjs 1 ${base}/missing.md`)).out).toBe('')
  })

  it('ai asks an OpenAI-compatible server, from its arguments or a pipe, and keeps the session', async () => {
    const flags = `--url ${base}/v1 --key test --no-stream --session s1`
    expect((await run(`node /tmp/apps/ai.mjs ${flags} hello`)).out).toBe('echo: hello\n')
    await kernel.shell.execute(`echo "from a pipe" | node /tmp/apps/ai.mjs ${flags} > /tmp/prog.out 2> /tmp/prog.err`)
    expect(await kernel.filesystem.fs.readFile('/tmp/prog.out', 'utf8')).toBe('echo: from a pipe\n')
    const session = JSON.parse(await kernel.filesystem.fs.readFile('/root/.cache/ai/sessions/s1/session.json', 'utf8')) as { messages: unknown[] }
    expect(session.messages).toHaveLength(4)
    const missing = await run('node /tmp/apps/ai.mjs hello')
    expect(missing.code).toBe(1)
    expect(missing.err).toContain('OPENAI_API_KEY is not set')
  })

  it('web3 keeps a wallet in the home directory, readable by its owner only', async () => {
    expect((await run('node /tmp/apps/web3.mjs help')).out).toContain('Web3 CLI')
    const created = await run('node /tmp/apps/web3.mjs wallet create')
    expect(created.err).toBe('')
    expect(created.code).toBe(0)
    const file = '/root/.config/web3/accounts/accounts.json'
    expect(JSON.parse(await kernel.filesystem.fs.readFile(file, 'utf8'))).toHaveLength(1)
    expect((await kernel.filesystem.fs.stat(file)).mode & 0o777).toBe(0o600)
    expect((await run('node /tmp/apps/web3.mjs wallet list')).out).toContain('0x')
  }, 60000)

  it('edit draws on the terminal, takes keys in raw mode and saves what was typed', async () => {
    await kernel.filesystem.fs.writeFile('/tmp/note.txt', 'one\n')
    const done = kernel.shell.execute('node /tmp/apps/edit.mjs /tmp/note.txt > /tmp/edit.out')
    await foregroundReady()
    await new Promise(resolve => setTimeout(resolve, 300))
    // each key waits for the editor to show what the one before did: on a loaded machine a fixed pause lets the next key in first
    const shown = async (check: (screen: string) => boolean) => {
      for (let waited = 0; waited < 15_000; waited += 50) {
        if (check(await kernel.filesystem.fs.readFile('/tmp/edit.out', 'utf8'))) return
        await new Promise(resolve => setTimeout(resolve, 50))
      }
    }
    type('i')
    await shown(screen => screen.includes('-- INSERT MODE'))
    type('X')
    await shown(screen => screen.includes('[Modified]'))
    type('\x1b')
    await shown(screen => screen.lastIndexOf('-- NORMAL MODE') > screen.lastIndexOf('-- INSERT MODE'))
    for (const keys of [':', 'wq\r']) {
      type(keys)
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const outcome = await Promise.race([done, new Promise(resolve => setTimeout(() => resolve('stuck'), 8000))])
    const drawn = await kernel.filesystem.fs.readFile('/tmp/edit.out', 'utf8')
    expect([outcome, JSON.stringify(drawn.slice(-300))]).toEqual([0, expect.anything()])
    expect(await kernel.filesystem.fs.readFile('/tmp/note.txt', 'utf8')).toBe('Xone\n')
    expect(kernel.terminal.ttyInputAttached).toBe(false)
  }, 60000)

  it('edit without a file says how it is used', async () => {
    const { code, err } = await run('node /tmp/apps/edit.mjs')
    expect(code).toBe(1)
    expect(err).toBe('Usage: edit <file>\n')
  })
})
