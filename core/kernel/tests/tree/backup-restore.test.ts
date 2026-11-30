import { beforeAll, describe, expect, it } from 'vitest'
import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/** `backup` makes a gzipped tar of the machine's own files, and `restore` puts one back, but only when told to. */
describe('backup and restore', () => {
  let kernel: Kernel
  const fs = () => kernel.filesystem.fs
  const run = async (command: string) => {
    const code = await kernel.shell.execute(command)
    return { code, out: await fs().readFile('/tmp/run.out', 'utf-8').catch(() => ''), err: await fs().readFile('/tmp/run.err', 'utf-8').catch(() => '') }
  }
  const sh = (command: string) => run(`${command} > /tmp/run.out 2> /tmp/run.err`)

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    await fs().mkdir('/root/docs', { recursive: true })
    await fs().writeFile('/root/docs/note.txt', 'keep this\n', { mode: 0o600 })
    await fs().writeFile('/root/secret.txt', 'second\n')
  }, 60000)

  it('saves the home directory and the system files to a file', async () => {
    const made = await sh('backup -o /tmp/b.tgz')
    expect(made.code).toBe(0)
    expect(made.out).toContain('/tmp/b.tgz')
    const listing = await sh('tar -tzf /tmp/b.tgz')
    expect(listing.out).toContain('root/docs/note.txt')
    expect(listing.out).toContain('etc/passwd')
    expect(listing.out).toContain('etc/shadow')
    expect(made.err).toContain('password hashes')
  }, 60000)

  it('leaves out the password hashes when asked', async () => {
    const made = await sh('backup --no-shadow -o /tmp/b2.tgz')
    expect(made.code).toBe(0)
    expect(made.err).not.toContain('password hashes')
    const listing = await sh('tar -tzf /tmp/b2.tgz')
    expect(listing.out).toContain('etc/passwd')
    expect(listing.out).not.toContain('etc/shadow')
  }, 60000)

  it('saves only the paths it is given, and fails for one that is not there', async () => {
    expect((await sh('backup -o /tmp/b3.tgz /root/docs')).code).toBe(0)
    const listing = await sh('tar -tzf /tmp/b3.tgz')
    expect(listing.out).toContain('root/docs/note.txt')
    expect(listing.out).not.toContain('root/secret.txt')
    const missing = await sh('backup -o /tmp/b4.tgz /nope')
    expect(missing.code).toBe(1)
    expect(missing.err).toContain('/nope')
  }, 60000)

  it('only lists what an archive holds until it is told to restore', async () => {
    await fs().unlink('/root/docs/note.txt')
    const dry = await sh('restore /tmp/b3.tgz')
    expect(dry.code).toBe(1)
    expect(dry.out).toContain('entries under /root')
    expect(dry.out).toContain('--yes')
    expect(await fs().exists('/root/docs/note.txt')).toBe(false)
  }, 60000)

  it('puts the files back with their modes', async () => {
    const done = await sh('restore --yes /tmp/b3.tgz')
    expect(done.code).toBe(0)
    expect(await fs().readFile('/root/docs/note.txt', 'utf-8')).toBe('keep this\n')
    expect((await fs().stat('/root/docs/note.txt')).mode & 0o777).toBe(0o600)
  }, 60000)

  it('unpacks under another directory with -C', async () => {
    await fs().mkdir('/tmp/elsewhere')
    expect((await sh('restore --yes -C /tmp/elsewhere /tmp/b3.tgz')).code).toBe(0)
    expect(await fs().readFile('/tmp/elsewhere/root/docs/note.txt', 'utf-8')).toBe('keep this\n')
  }, 60000)

  it('refuses what is not an archive, and a missing file', async () => {
    await fs().writeFile('/tmp/not-an-archive', 'plain text')
    const bad = await sh('restore --yes /tmp/not-an-archive')
    expect(bad.code).toBe(1)
    expect(bad.err).toContain('not a gzipped tar')
    expect((await sh('restore /tmp/absent.tgz')).code).toBe(1)
  }, 60000)
})
