import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

const screen = (kernel: Kernel) => {
  const b = kernel.terminal.buffer.active
  let t = ''
  for (let i = 0; i < b.length; i++) t += (b.getLine(i)?.translateToString(true) ?? '') + '\n'
  return t
}

/**
 * `rescue: true` (`?rescue` in a browser page) boots to a root shell with no login: no `/etc/inittab` entry runs, so
 * there is no getty, cron or `/boot/init`, and nothing from the user's or the system's startup files is read.
 */
describe('rescue boot', () => {
  let kernel: Kernel

  beforeAll(async () => {
    // no credentials: a normal boot would stop at a login prompt
    kernel = new Kernel({ rescue: true, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  }, 60000)

  afterAll(async () => { await kernel.shutdown?.() })

  it('boots to a root shell without asking who is there', () => {
    expect(kernel.state).toBe('running')
    expect(kernel.shell.credentials.euid).toBe(0)
    expect(kernel.shell.env.get('USER')).toBe('root')
    expect(screen(kernel)).toContain('RESCUE MODE')
  })

  it('runs no inittab entry', async () => {
    expect(kernel.rescue).toBe(true)
    // a normal boot has `/bin/crond` under init; here init is alone
    const pids = (await kernel.filesystem.fs.readdir('/proc')).filter(name => /^\d+$/.test(name))
    const commands = await Promise.all(pids.map(async pid => String(await kernel.filesystem.fs.readFile(`/proc/${pid}/cmdline`, 'utf-8').catch(() => '')).replace(/\0/g, ' ').trim()))
    expect(commands).toContain('/sbin/init')
    expect(commands).not.toContain('/bin/crond')
    expect(commands.some(command => command.includes('getty'))).toBe(false)
  })

  it('runs a command', async () => {
    expect(await kernel.shell.execute('echo mended > /tmp/rescue.txt')).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/rescue.txt', 'utf-8')).toBe('mended\n')
  })
})
