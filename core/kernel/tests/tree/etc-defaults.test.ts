import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { FIRST_BOOT_ISSUE, defaultIssue } from '#lib/etc-defaults.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/** The files under /etc a Linux user looks for, and `tmpfs` as the name of the memory filesystem. */
describe('/etc defaults', () => {
  let kernel: Kernel
  const fs = () => kernel.filesystem.fs
  const run = async (line: string) => {
    const code = await kernel.shell.execute(`${line} > /tmp/o 2> /tmp/e`)
    return { code, out: await fs().readFile('/tmp/o', 'utf-8'), err: await fs().readFile('/tmp/e', 'utf-8') }
  }

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
  })

  it('lays down fstab, environment, issue, machine-id, timezone and profile.d', async () => {
    for (const path of ['/etc/fstab', '/etc/environment', '/etc/issue', '/etc/machine-id', '/etc/timezone']) expect(await fs().exists(path), path).toBe(true)
    expect((await fs().stat('/etc/profile.d')).isDirectory()).toBe(true)
    expect(await fs().readFile('/etc/machine-id', 'utf-8')).toMatch(/^[0-9a-f]{32}\n$/)
    expect((await fs().readFile('/etc/timezone', 'utf-8')).trim()).not.toBe('')
  })

  it('names the kernel\'s own version in the login banner, and the account a first boot made', async () => {
    const issue = await fs().readFile('/etc/issue', 'utf-8')
    expect(issue).toContain(`ecmaOS ${kernel.version} (\\l)`)
    // the host name is the line below the version
    expect(issue.split('\n')[1]).toBe('🌐  \\n')
    expect(issue).not.toContain('\\r')
    expect(issue).toContain('log in as root, password root')
  })

  it('takes the first-boot line out of the login banner when root\'s password changes, and leaves an edited one alone', async () => {
    // the banner is the whole default (the version and the host), and the first boot added its line after it
    const banner = defaultIssue(kernel.version).replace(/\n$/, '')
    expect(await fs().readFile('/etc/issue', 'utf-8')).toBe(`${defaultIssue(kernel.version)}${FIRST_BOOT_ISSUE}`)
    const edited = `${banner}\nFirst boot: log in as root, password root (my own words)\n`
    await fs().writeFile('/etc/issue', edited)
    expect((await run('passwd root newpassword1')).code, 'passwd OLD NEW').toBe(0)
    expect(await fs().readFile('/etc/issue', 'utf-8')).toBe(edited)

    await fs().writeFile('/etc/issue', `${banner}\n${FIRST_BOOT_ISSUE}`)
    expect((await run('passwd root newpassword2')).code, 'a wrong old password changes nothing').toBe(1)
    expect(await fs().readFile('/etc/issue', 'utf-8')).toContain(FIRST_BOOT_ISSUE)
    expect((await run('passwd newpassword1 newpassword2')).code).toBe(0)
    expect(await fs().readFile('/etc/issue', 'utf-8')).toBe(`${banner}\n`)
  })

  it('gives every login colored, grouped listings from /etc/profile.d, and root the skeleton a new home gets', async () => {
    const colors = await fs().readFile('/etc/profile.d/colorls.sh', 'utf-8')
    expect(colors).toContain("alias ls='ls --color=auto --group-directories-first -p'")
    expect(colors).toContain("alias grep='grep --color=auto'")
    expect(await fs().readFile('/root/.bashrc', 'utf-8')).toContain("alias ll='ls -alF'")
    expect((await fs().stat('/root/.bashrc')).uid).toBe(0)
  })

  it('keeps what an administrator wrote', async () => {
    await fs().writeFile('/etc/issue', 'mine\n')
    await kernel.boot().catch(() => {})
    expect(await fs().readFile('/etc/issue', 'utf-8')).toBe('mine\n')
  })

  it('mount -a with the template fstab mounts nothing and succeeds', async () => {
    expect((await run('mount -a')).code).toBe(0)
  })

  it('mounts tmpfs like memory', async () => {
    const mounted = await run('mount -t tmpfs /scratch')
    expect(mounted.err).toBe('')
    expect(mounted.code).toBe(0)
    await fs().writeFile('/scratch/x', 'hi')
    expect(await fs().readFile('/proc/mounts', 'utf-8')).toMatch(/^tmpfs \/scratch tmpfs/m)
    expect(await fs().readFile('/proc/filesystems', 'utf-8')).toMatch(/\btmpfs\b/)
  })

  it('a login shell starts with the variables in /etc/environment', async () => {
    await fs().writeFile('/etc/environment', '# vars\nEDITOR=vim\nGREETING="hello there"\n')
    await kernel.shell.loadProfile()
    const result = await run('{ echo $EDITOR; printenv EDITOR GREETING; }')
    expect(result.err).toBe('')
    expect(result.out).toBe('vim\nvim\nhello there\n')
  })
})
