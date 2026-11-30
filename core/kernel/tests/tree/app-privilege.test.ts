import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bindContext } from '@zenfs/core'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * A `#!/bin/app` app's `main` runs on the main thread with the live `kernel`, so only a file root owns and no one else
 * can write is run as one. What the app reaches through `params.shell` must be the user's own; what it reaches through
 * `params.kernel` is the kernel's, which is the privilege of a root-owned app (below).
 */
describe('a DOM app run by an ordinary user', () => {
  let kernel: Kernel
  let alice: { uid: number, gid: number }

  const asAlice = async (run: () => Promise<void>) => {
    const root = { ...kernel.shell.credentials }
    const rootContext = kernel.shell.context
    const cred = { uid: alice.uid, gid: alice.gid, suid: alice.uid, sgid: alice.gid, euid: alice.uid, egid: alice.gid, groups: [alice.gid] }
    kernel.shell.credentials = cred
    kernel.shell.context = bindContext({ root: '/', pwd: '/', credentials: cred })
    kernel.shell.cwd = '/home/alice'
    try { await run() } finally {
      kernel.shell.credentials = root
      kernel.shell.context = rootContext
      kernel.shell.cwd = '/'
    }
  }

  beforeAll(async () => {
    // The test's runtime cannot import a `blob:` URL, which is how the presenter loads an app: give it a `data:` one
    const sources = new WeakMap<object, string>()
    class TextBlob { constructor(parts: string[]) { sources.set(this, parts.join('')) } }
    vi.stubGlobal('Blob', TextBlob)
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => `data:text/javascript;base64,${Buffer.from(sources.get(blob) ?? '').toString('base64')}`)
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
    await kernel.users.add({ username: 'alice', password: 'wonder', home: '/home/alice', shell: '/bin/ecmash' })
    alice = [...(kernel.users.all as Map<number, { uid: number, gid: number, username: string }>).values()].find(u => u.username === 'alice')!
    await kernel.filesystem.fs.writeFile('/root-secret', 'only root', { mode: 0o600 })
    const attempt = (name: string, expression: string) =>
      `  try { await ${expression}; results.push('${name}=read') } catch (error) { results.push('${name}=' + (error?.code ?? 'refused')) }`
    const source = [
      '#!/bin/app',
      'export default async ({ kernel, shell }) => {',
      '  const results = []',
      attempt('shell', "shell.context.fs.promises.readFile('/root-secret', 'utf-8')"),
      attempt('kernel', "kernel.filesystem.fs.readFile('/root-secret', 'utf-8')"),
      "  results.push('uid=' + shell.credentials.euid)",
      "  await shell.context.fs.promises.writeFile('/home/alice/probe.out', results.join('\\n'))",
      '}'
    ].join('\n')
    await kernel.filesystem.fs.mkdir('/usr/local/bin', { recursive: true })
    // An installed app: a symlink into its package, whose manifest asks to be privileged
    await kernel.filesystem.fs.mkdir('/usr/local/lib/probe', { recursive: true })
    await kernel.filesystem.fs.writeFile('/usr/local/lib/probe/package.json', JSON.stringify({ ecmaos: { app: { privileged: true } } }), { mode: 0o644 })
    await kernel.filesystem.fs.writeFile('/usr/local/lib/probe/index.js', source, { mode: 0o755 })
    await kernel.filesystem.fs.symlink('/usr/local/lib/probe/index.js', '/usr/local/bin/probe')
    await kernel.filesystem.fs.mkdir('/home/alice', { recursive: true })
    await kernel.filesystem.fs.chown('/home/alice', alice.uid, alice.gid)
  }, 60000)

  const probe = async () => {
    let code = -1
    await asAlice(async () => { code = await kernel.shell.execute('probe > /tmp/probe.stdout 2> /tmp/probe.stderr') })
    const said = await kernel.filesystem.fs.readFile('/tmp/probe.stderr', 'utf-8').catch(() => '')
    expect([code, said]).toEqual([0, ''])
    return (await kernel.filesystem.fs.readFile('/home/alice/probe.out', 'utf-8')).split('\n')
  }

  it('acts as that user through `params.shell`: its files are checked against the user', async () => {
    expect(kernel.programsRunAsUser).toBe(true)
    const lines = await probe()
    expect(lines).toContain(`uid=${alice.uid}`)
    expect(lines).toContain('shell=EACCES')
  })

  const refused = async (command: string) => {
    await kernel.filesystem.fs.unlink('/tmp/refused.out').catch(() => {}) // the last run's was made by someone else
    let code = -1
    await asAlice(async () => { code = await kernel.shell.execute(`${command} > /tmp/refused.out 2>&1`) })
    return { code, out: await kernel.filesystem.fs.readFile('/tmp/refused.out', 'utf-8') }
  }

  it('sandboxes an app that a user owns, even when its manifest asks to be privileged, since the user could change both', async () => {
    const source = await kernel.filesystem.fs.readFile('/usr/local/bin/probe', 'utf-8')
    await kernel.filesystem.fs.writeFile('/home/alice/package.json', JSON.stringify({ ecmaos: { app: { privileged: true } } }), { mode: 0o644 })
    await kernel.filesystem.fs.chown('/home/alice/package.json', alice.uid, alice.gid)
    await kernel.filesystem.fs.writeFile('/home/alice/mine', source, { mode: 0o755 })
    await kernel.filesystem.fs.chown('/home/alice/mine', alice.uid, alice.gid)
    await kernel.filesystem.fs.unlink('/home/alice/probe.out').catch(() => {})
    const create = vi.spyOn(kernel.windows, 'create')
    try {
      const done = kernel.shell.execute('/home/alice/mine > /tmp/refused.out 2>&1')
      await vi.waitFor(() => expect(create).toHaveBeenCalled())
      kernel.windows.close(create.mock.results[0]!.value.id)
      await done
    } finally { create.mockRestore() }
    // it was shown in a sandbox window, and its `main` never ran with the kernel
    expect(await kernel.filesystem.fs.exists('/home/alice/probe.out')).toBe(false)
  })

  it('does not run a root-owned app that others can write', async () => {
    const source = await kernel.filesystem.fs.readFile('/usr/local/bin/probe', 'utf-8')
    for (const mode of [0o775, 0o757]) {
      await kernel.filesystem.fs.writeFile('/usr/local/lib/probe/loose.js', source, { mode })
      await kernel.filesystem.fs.chmod('/usr/local/lib/probe/loose.js', mode)
      await kernel.filesystem.fs.unlink('/usr/local/bin/loose').catch(() => {})
      await kernel.filesystem.fs.symlink('/usr/local/lib/probe/loose.js', '/usr/local/bin/loose')
      const result = await refused('loose')
      expect(result.code, mode.toString(8)).toBe(126)
      expect(result.out).toContain('is not run as an app')
    }
  })

  it('does not take a file for an app unless it starts #!/bin/app', async () => {
    await kernel.filesystem.fs.writeFile('/usr/local/bin/plain', 'export default () => 0\n', { mode: 0o755 })
    const result = await refused('app /usr/local/bin/plain')
    expect(result.code).toBe(126)
    expect(result.out).toContain('not an app')
  })

  // `params.kernel` is the live kernel, whose filesystem is root's: running an app is the privilege (README, "App
  // Development"), which is why only a root-owned file no one else can write is run this way. This pins both halves:
  // the app has the kernel's reach whoever ran it, and a user's own copy of it never gets that reach (the test above).
  it('gives an app the kernel\'s own reach through `params.kernel`, which is why only root-owned apps run with it', async () => {
    expect(await probe()).toContain('kernel=read')
  })
})
