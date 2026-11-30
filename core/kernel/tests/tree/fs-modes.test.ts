import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { SYSTEM_DIRECTORY_MODES, TEMPORARY_DIRECTORIES, ensureAccountFileModes, tightenDirectoryModes } from '#lib/fs-modes.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/** A tiny in-memory stand-in: path to mode, `stat` fails for a path that is not there. */
function fakeFs(modes: Record<string, number>) {
  return {
    modes,
    async stat(path: string) {
      if (!(path in modes)) throw new Error('ENOENT')
      return { mode: 0o040000 | modes[path]! }
    },
    async chmod(path: string, mode: number) { modes[path] = mode }
  }
}

describe('tightenDirectoryModes', () => {
  it('closes a world-writable system directory and leaves others alone', async () => {
    const fs = fakeFs({ '/': 0o777, '/etc': 0o777, '/root': 0o777, '/home': 0o755, '/var/log': 0o700, '/tmp': 0o1777 })
    const changed = await tightenDirectoryModes(fs)
    expect(fs.modes).toMatchObject({ '/': 0o755, '/etc': 0o755, '/root': 0o700, '/home': 0o755, '/var/log': 0o700, '/tmp': 0o1777 })
    expect(changed.sort()).toEqual(['/', '/etc', '/root'])
  })

  it('closes root\'s home to everyone else, however it was made, and keeps it closed', async () => {
    const fs = fakeFs({ '/root': 0o755 })
    expect(await tightenDirectoryModes(fs)).toEqual(['/root'])
    expect(fs.modes['/root']).toBe(0o700)
    expect(await tightenDirectoryModes(fs)).toEqual([])
    const group = fakeFs({ '/root': 0o770 })
    await tightenDirectoryModes(group)
    expect(group.modes['/root']).toBe(0o700)
  })

  it('adds the sticky bit to the temporary directories without removing access', async () => {
    const fs = fakeFs({ '/tmp': 0o777, '/var/tmp': 0o755 })
    expect(await tightenDirectoryModes(fs)).toEqual(['/tmp', '/var/tmp'])
    expect(fs.modes).toEqual({ '/tmp': 0o1777, '/var/tmp': 0o1755 })
  })

  it('is idempotent and skips directories that do not exist', async () => {
    const fs = fakeFs({ '/etc': 0o777 })
    await tightenDirectoryModes(fs)
    expect(await tightenDirectoryModes(fs)).toEqual([])
  })

  it('a directory a user has made group-writable is left as they set it', async () => {
    const fs = fakeFs({ '/opt': 0o775 })
    expect(await tightenDirectoryModes(fs)).toEqual([])
  })
})

describe('a booted kernel', () => {
  let kernel: Kernel
  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
  }, 60000)

  it('has no world-writable system directory and sticky temporary ones', async () => {
    const mode = async (path: string) => (await kernel.filesystem.fs.stat(path)).mode & 0o7777
    for (const [path, want] of Object.entries(SYSTEM_DIRECTORY_MODES)) {
      if (!await kernel.filesystem.fs.exists(path)) continue
      expect(await mode(path), path).toBe(want)
    }
    expect(await mode('/root') & 0o077).toBe(0)
    for (const path of TEMPORARY_DIRECTORIES) expect(await mode(path) & 0o1000, path).toBe(0o1000)
    expect(await mode('/tmp') & 0o777).toBe(0o777)
  })

  it('a program sees the same modes, including the sticky bit on a mounted /tmp', async () => {
    expect(await kernel.shell.execute('ls -ld /tmp /var/tmp /etc > /tmp/modes-ls')).toBe(0)
    const lines = (await kernel.filesystem.fs.readFile('/tmp/modes-ls', 'utf-8')).trim().split('\n')
    const line = (path: string) => lines.find(l => l.replace(/\/$/, '').endsWith(` ${path}`)) ?? ''
    // `ls` reports what `lstat` does; before the @zenfs/core fix, lstat of a mount point described the empty
    // directory under it, not the mounted root, so the sticky bit only shows with the fixed one
    const fs = kernel.filesystem.fs
    if ((await fs.lstat('/tmp')).mode === (await fs.stat('/tmp')).mode) expect(line('/tmp')).toMatch(/^drwxrwxrwt /)
    expect(line('/var/tmp')).toMatch(/^drwx.*t /)
    expect(line('/etc')).toMatch(/^drwxr-xr-x /)
  })

  it('a file written to /tmp still works for the shell', async () => {
    expect(await kernel.shell.execute('echo hi > /tmp/modes-check')).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/modes-check', 'utf-8')).toBe('hi\n')
  })
})

describe('ensureAccountFileModes', () => {
  it('opens a passwd and group no one else can read, and closes a shadow others can, keeping a tighter one', async () => {
    const fs = fakeFs({ '/etc/passwd': 0o700, '/etc/group': 0o600, '/etc/shadow': 0o644 })
    expect((await ensureAccountFileModes(fs)).sort()).toEqual(['/etc/group', '/etc/passwd', '/etc/shadow'])
    expect(fs.modes).toEqual({ '/etc/passwd': 0o644, '/etc/group': 0o644, '/etc/shadow': 0o640 })
    expect(await ensureAccountFileModes(fs)).toEqual([])
    const tight = fakeFs({ '/etc/passwd': 0o644, '/etc/group': 0o664, '/etc/shadow': 0o600 })
    expect(await ensureAccountFileModes(tight)).toEqual([])
    expect(tight.modes['/etc/shadow']).toBe(0o600)
  })

  it('leaves alone a file that is not there', async () => {
    expect(await ensureAccountFileModes(fakeFs({}))).toEqual([])
  })
})

describe('a machine whose /etc/passwd was 0700', () => {
  it('has it set back to 0644 on a booted kernel\'s filesystem', async () => {
    const kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    await kernel.filesystem.fs.chmod('/etc/passwd', 0o700)
    expect(((await kernel.filesystem.fs.stat('/etc/passwd')).mode & 0o777)).toBe(0o700)
    expect(await ensureAccountFileModes(kernel.filesystem.fs)).toEqual(['/etc/passwd'])
    expect(((await kernel.filesystem.fs.stat('/etc/passwd')).mode & 0o777)).toBe(0o644)
  }, 60000)
})
