import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/** GNU `install(1)`, the file-copying coreutil; the package manager is `pkg`. */
describe('install: the GNU file-copying command', () => {
  let kernel: Kernel
  const fs = () => kernel.filesystem.fs
  const modeOf = async (path: string) => (await fs().stat(path)).mode & 0o7777
  const run = (line: string) => kernel.shell.execute(line)

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
    await fs().mkdir('/tmp/inst', { recursive: true })
    await fs().writeFile('/tmp/inst/a.txt', 'alpha')
    await fs().writeFile('/tmp/inst/b.txt', 'beta')
  })

  it('is the coreutil, not the package manager', async () => {
    const text = await fs().readFile('/bin/install', 'utf-8')
    expect(text).toContain('install (ecmaOS coreutils)')
    expect(text).not.toContain('Usage: pkg')
    expect(await run('install --version')).toBe(0)
  })

  it('copies a file with mode 755 by default, whatever the umask', async () => {
    expect(await run('install /tmp/inst/a.txt /tmp/inst/a-copy')).toBe(0)
    expect(await fs().readFile('/tmp/inst/a-copy', 'utf-8')).toBe('alpha')
    expect(await modeOf('/tmp/inst/a-copy')).toBe(0o755)
  })

  it('-m sets the mode, octal or symbolic', async () => {
    expect(await run('install -m 600 /tmp/inst/a.txt /tmp/inst/m1')).toBe(0)
    expect(await modeOf('/tmp/inst/m1')).toBe(0o600)
    expect(await run('install -m u=rw,go=r /tmp/inst/a.txt /tmp/inst/m2')).toBe(0)
    expect(await modeOf('/tmp/inst/m2')).toBe(0o644)
    expect(await run('install -m nonsense /tmp/inst/a.txt /tmp/inst/m3')).toBe(1)
  })

  it('copies several files into a directory, with -t too', async () => {
    await fs().mkdir('/tmp/inst/dir', { recursive: true })
    expect(await run('install /tmp/inst/a.txt /tmp/inst/b.txt /tmp/inst/dir')).toBe(0)
    expect(await fs().readFile('/tmp/inst/dir/b.txt', 'utf-8')).toBe('beta')
    await fs().mkdir('/tmp/inst/dir2', { recursive: true })
    expect(await run('install -t /tmp/inst/dir2 /tmp/inst/a.txt')).toBe(0)
    expect(await fs().readFile('/tmp/inst/dir2/a.txt', 'utf-8')).toBe('alpha')
    // more than one source needs a directory
    expect(await run('install /tmp/inst/a.txt /tmp/inst/b.txt /tmp/inst/nodir')).toBe(1)
  })

  it('-d makes directories and their parents; -D makes the parents of the destination', async () => {
    expect(await run('install -d -m 700 /tmp/inst/x/y/z')).toBe(0)
    expect((await fs().stat('/tmp/inst/x/y/z')).isDirectory()).toBe(true)
    expect(await modeOf('/tmp/inst/x/y/z')).toBe(0o700)
    expect(await run('install -D /tmp/inst/a.txt /tmp/inst/p/q/a.txt')).toBe(0)
    expect(await fs().readFile('/tmp/inst/p/q/a.txt', 'utf-8')).toBe('alpha')
    expect(await run('install /tmp/inst/a.txt /tmp/inst/none/at/all/a.txt')).toBe(1)
  })

  it('replaces a destination instead of writing through it, and -b keeps the old one', async () => {
    await fs().writeFile('/tmp/inst/old', 'old')
    expect(await run('install -b /tmp/inst/a.txt /tmp/inst/old')).toBe(0)
    expect(await fs().readFile('/tmp/inst/old', 'utf-8')).toBe('alpha')
    expect(await fs().readFile('/tmp/inst/old~', 'utf-8')).toBe('old')
  })

  it('refuses a directory source, a missing source and the same file', async () => {
    expect(await run('install /tmp/inst/dir /tmp/inst/nope')).toBe(1)
    expect(await run('install /tmp/inst/missing /tmp/inst/nope')).toBe(1)
    expect(await run('install /tmp/inst/a.txt /tmp/inst/a.txt')).toBe(1)
    expect(await run('install')).toBe(1)
  })

  it('-C leaves an identical destination alone, -o and -g are looked up', async () => {
    await run('install -C -m 644 /tmp/inst/a.txt /tmp/inst/c1')
    const first = (await fs().stat('/tmp/inst/c1')).mtimeMs
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(await run('install -C -m 644 /tmp/inst/a.txt /tmp/inst/c1')).toBe(0)
    expect((await fs().stat('/tmp/inst/c1')).mtimeMs).toBe(first)
    expect(await run('install -o root -g root /tmp/inst/a.txt /tmp/inst/o1')).toBe(0)
    expect(await run('install -o nobody-here /tmp/inst/a.txt /tmp/inst/o2')).toBe(1)
  })
})
