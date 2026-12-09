import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * `pkg remove` (`src/bin/commands/pkg.mjs`) as an `execve` program: reads a directory and one `package.json` and removes
 * files, with plain filesystem syscalls only.
 */
describe('pkg remove: real execve, plain filesystem syscalls only', () => {
  let kernel: Kernel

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
  })

  it('is a real execve file, not the legacy stub', async () => {
    const content = await kernel.filesystem.fs.readFile('/bin/pkg', 'utf-8')
    expect(content.startsWith('#!ecmaos:bin:command:')).toBe(false)
  })

  it('removes an installed package directory and unlinks its bin symlink', async () => {
    const extractPath = '/usr/lib/fake-pkg/1.2.3'
    await kernel.filesystem.fs.mkdir(extractPath, { mode: 0o755, recursive: true })
    await kernel.filesystem.fs.writeFile(`${extractPath}/package.json`, JSON.stringify({
      name: 'fake-pkg', version: '1.2.3', bin: { 'fake-pkg': 'bin/cli.js' }
    }))
    await kernel.filesystem.fs.mkdir('/usr/bin', { recursive: true }).catch(() => {})
    await kernel.filesystem.fs.symlink(`${extractPath}/bin/cli.js`, '/usr/bin/fake-pkg')

    const code = await kernel.shell.execute('pkg remove fake-pkg')
    expect(code).toBe(0)

    expect(await kernel.filesystem.fs.exists(extractPath)).toBe(false)
    expect(await kernel.filesystem.fs.exists('/usr/lib/fake-pkg')).toBe(false)
    expect(await kernel.filesystem.fs.exists('/usr/bin/fake-pkg')).toBe(false)
  })

  it('reports an error for a package that is not installed', async () => {
    const code = await kernel.shell.execute('pkg remove not-a-real-package')
    expect(code).toBe(1)
  })

  it('removing one version leaves other installed versions intact', async () => {
    await kernel.filesystem.fs.mkdir('/usr/lib/multi-pkg/1.0.0', { mode: 0o755, recursive: true })
    await kernel.filesystem.fs.mkdir('/usr/lib/multi-pkg/2.0.0', { mode: 0o755, recursive: true })

    const code = await kernel.shell.execute('pkg uninstall multi-pkg@1.0.0')
    expect(code).toBe(0)

    expect(await kernel.filesystem.fs.exists('/usr/lib/multi-pkg/1.0.0')).toBe(false)
    expect(await kernel.filesystem.fs.exists('/usr/lib/multi-pkg/2.0.0')).toBe(true)
  })
})
