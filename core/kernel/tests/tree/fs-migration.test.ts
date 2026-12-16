import { beforeAll, describe, expect, it, vi } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import {
  COMMANDS_STAMP_FILE,
  DEFAULT_BOOT_INIT,
  FS_VERSION_FILE,
  commandSetStamp,
  PREVIOUS_DEFAULT_BOOT_INITS,
  readFsVersion,
  removeStaleCommandStubs,
  runFsMigrations
} from '#lib/fs-migrations.ts'
import { KernelState } from '@ecmaos/types'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

const quietLog = { info() {}, warn() {} }
const liveStubs = () => new Set(['true', 'false', 'test'])
const OLD_0X_BOOT_INIT = PREVIOUS_DEFAULT_BOOT_INITS[1]!

/**
 * Boots a kernel whose persisted root holds what a 0.x install leaves behind: stubs for removed in-process commands,
 * the pilot programs, the empty default `/boot/init`, and no version marker. The fixture is written as soon as
 * `filesystem.configure()` mounts the root, before `boot()` runs migrations. A second full boot in one process is not
 * possible, since mounts and `/dev` are module-global.
 */
async function bootOverOldFilesystem(): Promise<Kernel> {
  const kernel = new Kernel({
    credentials: { username: 'root', password: 'root' },
    dom: TestDomOptions,
    filesystem: DefaultFilesystemOptions,
    log: TestLogOptions
  })

  const configure = kernel.filesystem.configure.bind(kernel.filesystem)
  vi.spyOn(kernel.filesystem, 'configure').mockImplementation(async options => {
    await configure(options)
    const fs = kernel.filesystem.fs
    if (!await fs.exists('/bin')) await fs.mkdir('/bin')
    if (!await fs.exists('/boot')) await fs.mkdir('/boot')
    if (await fs.exists(FS_VERSION_FILE)) await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/bin/load-crontab', '#!ecmaos:bin:command:load-crontab', { mode: 0o755 })
    await fs.writeFile('/bin/help', '#!ecmaos:bin:command:help', { mode: 0o755 })
    await fs.writeFile('/bin/true', '#!ecmaos:bin:command:true', { mode: 0o755 })
    await fs.writeFile('/bin/pilot-pwd.js', 'console.log("pilot")', { mode: 0o755 })
    await fs.writeFile('/bin/pilot-window.js', 'console.log("pilot")', { mode: 0o755 })
    await fs.writeFile('/boot/init', OLD_0X_BOOT_INIT)
  })

  await kernel.boot()
  return kernel
}

describe('boot over a persisted 0.x filesystem', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = await bootOverOldFilesystem()
  })

  it('boots to RUNNING and records the filesystem as migrated', async () => {
    expect(kernel.state).toBe(KernelState.RUNNING)
    expect(await readFsVersion(kernel.filesystem.fs)).toBe(6)
  })

  it('writes a real 7-field /etc/passwd and an /etc/group for the fresh-boot root user (migration 2 is a no-op on an already-current file)', async () => {
    const fs = kernel.filesystem.fs
    const passwd = await fs.readFile('/etc/passwd', 'utf8')
    const rootLine = passwd.split('\n').find(l => l.startsWith('root:'))
    expect(rootLine?.split(':')[1]).toBe('x') // already 7-field; a fresh boot never went through the 6-field path
    expect(await fs.exists('/etc/group')).toBe(true)
  })

  it('removes every command stub and the pilot programs, leaving real programs where the stubs were', async () => {
    const fs = kernel.filesystem.fs
    expect(await fs.exists('/bin/load-crontab')).toBe(false)
    expect(await fs.exists('/bin/help')).toBe(false)
    expect(await fs.exists('/bin/pilot-pwd.js')).toBe(false)
    expect(await fs.exists('/bin/pilot-window.js')).toBe(false)
    expect(await fs.readFile('/bin/true', 'utf8')).not.toContain('#!ecmaos')
    expect((await fs.readFile('/bin/test', 'utf8')).startsWith('#!')).toBe(false)
    expect(await kernel.shell.execute('true')).toBe(0)
  })

  it('replaces an untouched old default /boot/init with the current default', async () => {
    expect(await kernel.filesystem.fs.readFile('/boot/init', 'utf8')).toBe(DEFAULT_BOOT_INIT)
    expect(await kernel.filesystem.fs.exists('/boot/init.new')).toBe(false)
  })

  it('is idempotent: running the boot-time migration and command registration again changes nothing', async () => {
    const fs = kernel.filesystem.fs
    const binBefore = (await fs.readdir('/bin')).sort()

    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([])
    await kernel.registerCommands()

    expect(await readFsVersion(fs)).toBe(6)
    expect((await fs.readdir('/bin')).sort()).toEqual(binBefore)
    expect(await fs.readFile('/boot/init', 'utf8')).toBe(DEFAULT_BOOT_INIT)
    expect(await fs.exists('/boot/init.new')).toBe(false)
  })

  it('registerCommands itself clears a stale stub, so one can never outlive its command', async () => {
    const fs = kernel.filesystem.fs
    // a stub is what an older build left, and an older build left its own stamp
    await fs.writeFile('/bin/obsolete', '#!ecmaos:bin:command:obsolete', { mode: 0o755 })
    await fs.writeFile(COMMANDS_STAMP_FILE, 'an older build')
    await kernel.registerCommands()
    expect(await fs.exists('/bin/obsolete')).toBe(false)
    expect(await fs.exists('/bin/test')).toBe(true)
    expect(await fs.readFile(COMMANDS_STAMP_FILE, 'utf8')).not.toBe('an older build')
  })

  it('registerCommands trusts the stamp of the same build, and only puts back a command that is missing', async () => {
    const fs = kernel.filesystem.fs
    await kernel.registerCommands()
    const stamp = await fs.readFile(COMMANDS_STAMP_FILE, 'utf8')
    await fs.unlink('/bin/test')
    await fs.writeFile('/bin/true', '#!edited\n', { mode: 0o755 })
    await kernel.registerCommands()
    expect(await fs.exists('/bin/test')).toBe(true)
    expect(await fs.readFile('/bin/true', 'utf8')).toBe('#!edited\n')
    expect(await fs.readFile(COMMANDS_STAMP_FILE, 'utf8')).toBe(stamp)
    await fs.writeFile(COMMANDS_STAMP_FILE, 'an older build')
    await kernel.registerCommands()
    expect(await fs.readFile('/bin/true', 'utf8')).not.toBe('#!edited\n')
  })

  it('keeps an edited /boot/init and writes the new default beside it', async () => {
    const fs = kernel.filesystem.fs
    const edited = '#!/bin/sh\n\necho my own boot\n'
    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/boot/init', edited)

    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([1, 2, 3, 4, 5, 6])
    expect(await fs.readFile('/boot/init', 'utf8')).toBe(edited)
    expect(await fs.readFile('/boot/init.new', 'utf8')).toBe(DEFAULT_BOOT_INIT)
  })

  it('migration 1 leaves an edited /boot/init alone and writes the new default beside it', async () => {
    const fs = kernel.filesystem.fs
    const edited = '#!/bin/sh\n\nmotd\necho mine\n'
    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/boot/init', edited)

    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([1, 2, 3, 4, 5, 6])
    expect(await fs.readFile('/boot/init', 'utf8')).toBe(edited)
    expect(await fs.readFile('/boot/init.new', 'utf8')).toBe(DEFAULT_BOOT_INIT)
  })

  it('migration 6 moves the package manager\'s data from install to pkg names, and overwrites nothing at the new name', async () => {
    const fs = kernel.filesystem.fs
    await fs.writeFile(FS_VERSION_FILE, '5\n')
    // a 1.0 machine: the keys and the allow list, the database, and a user's own database, all under the old name
    expect(await fs.exists('/etc/pkg')).toBe(false)
    await fs.mkdir('/etc/install', { recursive: true })
    await fs.writeFile('/etc/install/allow-scripts', '# trusted\nsome-package\n')
    await fs.mkdir('/var/lib/install', { recursive: true })
    await fs.writeFile('/var/lib/install/marker.json', 'old')
    await fs.writeFile('/var/lib/install/extra.json', 'extra')
    await fs.mkdir('/var/lib/pkg', { recursive: true })
    await fs.writeFile('/var/lib/pkg/marker.json', 'new')
    await fs.mkdir('/root/.local/state/install', { recursive: true })
    await fs.writeFile('/root/.local/state/install/db.json', '{"packages":{}}')

    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([6])

    // a name that is free takes the whole folder
    expect(await fs.readFile('/etc/pkg/allow-scripts', 'utf8')).toBe('# trusted\nsome-package\n')
    expect(await fs.exists('/etc/install')).toBe(false)
    expect(await fs.readFile('/root/.local/state/pkg/db.json', 'utf8')).toBe('{"packages":{}}')
    expect(await fs.exists('/root/.local/state/install')).toBe(false)
    // a name that exists keeps what it has and takes what it lacks
    expect(await fs.readFile('/var/lib/pkg/marker.json', 'utf8')).toBe('new')
    expect(await fs.readFile('/var/lib/pkg/extra.json', 'utf8')).toBe('extra')
    expect(await fs.readFile('/var/lib/install/marker.json', 'utf8')).toBe('old')
    await fs.rm('/var/lib/install', { recursive: true })
    await fs.rm('/var/lib/pkg/marker.json')
    await fs.rm('/var/lib/pkg/extra.json')
  })

  it('migration 6 has nothing to do on a machine that never had the old names', async () => {
    const fs = kernel.filesystem.fs
    await fs.writeFile(FS_VERSION_FILE, '5\n')
    for (const path of ['/var/lib/install', '/var/cache/install', '/etc/install', '/root/.local/state/install', '/root/.cache/install']) expect(await fs.exists(path), path).toBe(false)
    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([6])
  })

  it('keeps an edit of a /boot/init written for the kernel\'s shell, with the header init can run', async () => {
    const fs = kernel.filesystem.fs
    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/boot/init', '#!ecmaos:bin:script:init\n\nmotd\necho legacy mine\n')

    await runFsMigrations({ fs, log: quietLog })
    expect(await fs.readFile('/boot/init', 'utf8')).toBe('#!/bin/sh\n\nmotd\necho legacy mine\n')
  })

  it('migration 2 converts a pre-1.0 6-field /etc/passwd to the real 7-field format and splits supplementary groups into /etc/group', async () => {
    const fs = kernel.filesystem.fs
    await fs.unlink(FS_VERSION_FILE)
    // A user in primary group 100 with a supplementary group 200, plus a second user sharing the
    // same primary group - exercises both "primary group names itself" and "member list grows".
    await fs.writeFile('/etc/passwd', 'alice:1000:100:200:/home/alice:ecmaos\nbob:1001:100:200,300:/home/bob:ecmaos\n')

    expect(await runFsMigrations({ fs, log: quietLog })).toEqual([1, 2, 3, 4, 5, 6])

    const passwd = await fs.readFile('/etc/passwd', 'utf8')
    expect(passwd).toContain('alice:x:1000:100:alice:/home/alice:ecmaos')
    expect(passwd).toContain('bob:x:1001:100:bob:/home/bob:ecmaos')

    const group = await fs.readFile('/etc/group', 'utf8')
    const lines = Object.fromEntries(group.trim().split('\n').map(l => { const [name, , gid] = l.split(':'); return [gid as string, { name, line: l }] }))
    expect(lines['100']?.line).toBe('alice:x:100:')
    expect(lines['200']?.line).toBe('group200:x:200:alice,bob')
    expect(lines['300']?.line).toBe('group300:x:300:bob')

    // Re-running is safe: the file is already 7-field, so migration 2 (re-triggered by clearing
    // the version marker again) must not double-convert or duplicate /etc/group entries.
    await fs.unlink(FS_VERSION_FILE)
    await runFsMigrations({ fs, log: quietLog })
    expect(await fs.readFile('/etc/passwd', 'utf8')).toBe(passwd)
  })

  it('migration 3 renames a persisted shell.toml to terminal.toml, keeping an existing terminal.toml', async () => {
    const fs = kernel.filesystem.fs
    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/etc/passwd', 'root:x:0:0:root:/root:/bin/ecmash\ncarol:x:1002:100:carol:/home/carol:/bin/ecmash\n')
    if (!await fs.exists('/home/carol/.config')) await fs.mkdir('/home/carol/.config', { recursive: true })
    if (!await fs.exists('/root/.config')) await fs.mkdir('/root/.config', { recursive: true })

    await fs.writeFile('/etc/shell.toml', 'fontSize = 14\n')
    await fs.writeFile('/root/.config/shell.toml', 'fontSize = 18\n')
    // carol already has the new name, so her old file is dropped rather than merged: a partial merge
    // of two generations of the same file is a worse outcome than keeping the current one.
    await fs.writeFile('/home/carol/.config/shell.toml', 'fontSize = 20\n')
    await fs.writeFile('/home/carol/.config/terminal.toml', 'fontSize = 22\n')

    await runFsMigrations({ fs, log: quietLog })

    expect(await fs.exists('/etc/shell.toml')).toBe(false)
    expect(await fs.readFile('/etc/terminal.toml', 'utf8')).toBe('fontSize = 14\n')
    expect(await fs.exists('/root/.config/shell.toml')).toBe(false)
    expect(await fs.readFile('/root/.config/terminal.toml', 'utf8')).toBe('fontSize = 18\n')
    expect(await fs.exists('/home/carol/.config/shell.toml')).toBe(false)
    expect(await fs.readFile('/home/carol/.config/terminal.toml', 'utf8')).toBe('fontSize = 22\n')

    await fs.unlink('/etc/terminal.toml')
    await fs.unlink('/root/.config/terminal.toml')
  })

  it('removeStaleCommandStubs leaves real programs and the named stubs alone', async () => {
    const fs = kernel.filesystem.fs
    await fs.writeFile('/bin/gone', '#!ecmaos:bin:command:gone', { mode: 0o755 })
    expect(await removeStaleCommandStubs(fs, liveStubs())).toEqual(['gone'])
    expect(await fs.exists('/bin/echo')).toBe(true)
    expect(await fs.exists('/bin/test')).toBe(true)
  })

  it('migration 4 renames ~/.history to ~/.ecmash_history and leaves an existing new file alone', async () => {
    const fs = kernel.filesystem.fs
    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/root/.history', 'old\n')
    await fs.rm('/root/.ecmash_history', { force: true })

    await runFsMigrations({ fs, log: quietLog })
    expect(await fs.readFile('/root/.ecmash_history', 'utf8')).toBe('old\n')
    expect(await fs.exists('/root/.history')).toBe(false)

    await fs.unlink(FS_VERSION_FILE)
    await fs.writeFile('/root/.history', 'stale\n')
    await runFsMigrations({ fs, log: quietLog })
    expect(await fs.readFile('/root/.ecmash_history', 'utf8')).toBe('old\n')
    expect(await fs.exists('/root/.history')).toBe(false)
  })
})

describe('commandSetStamp', () => {
  const set = [{ target: '/bin/ls', source: 'ls source' }, { target: '/bin/cat', source: 'cat source' }]

  it('is the same for the same commands and differs when a target, a source or the set changes', () => {
    const stamp = commandSetStamp(set)
    expect(commandSetStamp(set.map(command => ({ ...command })))).toBe(stamp)
    expect(commandSetStamp([{ ...set[0]!, source: 'ls source!' }, set[1]!])).not.toBe(stamp)
    expect(commandSetStamp([{ ...set[0]!, target: '/sbin/ls' }, set[1]!])).not.toBe(stamp)
    expect(commandSetStamp([set[0]!])).not.toBe(stamp)
    expect(commandSetStamp([{ target: '/bin/ls', source: 'ls sourcecat' }, { target: '/bin/', source: 'cat source' }])).not.toBe(stamp)
  })

  it('names a file under /var/lib/ecmaos', () => {
    expect(COMMANDS_STAMP_FILE).toBe('/var/lib/ecmaos/commands.stamp')
  })
})
