import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { PROGRAMS_ALL, TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * `/boot/init` and its script commands: MOTD display, user-crontab loading and the screensaver idle-timeout daemon
 * run from the script, as a tracked process. One shared booted kernel for the file, since several kernels in one
 * process leak `char_dev`/`Device` registrations (module-level globals).
 */
describe('/boot/init and its script commands', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions,
      programs: PROGRAMS_ALL
    })
    await kernel.boot()
    await kernel.whenProgramsReady()

    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  })

  it('writes a real, editable script at /boot/init on first boot', async () => {
    const content = await kernel.filesystem.fs.readFile('/boot/init', 'utf-8')
    expect(content).toMatch(/^#!\/bin\/sh/)
    expect(content).not.toContain('\nmotd')
    expect(content).toContain('screensaver-daemon')
  })

  it('starts crond as a real process, outside this shell\'s own job table', async () => {
    // Started directly from `Kernel.boot()`, not a `crond &` line in /boot/init's own script - see
    // the comment left in that script (and at the real call site) for why: backgrounding it through
    // `Shell`'s own pipeline parsing would push it onto `this.shell`'s `_jobs`, and since crond never
    // finishes, a later bare `wait` (every non-done job) would hang forever.
    expect(kernel.shell.listJobs().some(job => job.commandLine.includes('crond'))).toBe(false)

    // `void this.execute(...)` (the real call site) is fire-and-forget - boot() doesn't await
    // crond actually registering its real Process, so give it a moment before checking `ps`.
    await new Promise(resolve => setTimeout(resolve, 100))

    const code = await kernel.shell.execute('ps -e > /tmp/init-script-ps.out')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/init-script-ps.out', 'utf-8')
    expect(out).toContain('crond')
  })

  it('registers the screensavers so a daemon started from the script has one to show', () => {
    expect(kernel.screensavers.size).toBeGreaterThan(0)
    expect(kernel.screensavers.has('matrix')).toBe(true)
  })

  describe('motd command', () => {
    it('prints nothing and exits 0 when /etc/motd does not exist', async () => {
      if (await kernel.filesystem.fs.exists('/etc/motd')) await kernel.filesystem.fs.unlink('/etc/motd')
      const code = await kernel.shell.execute('motd > /tmp/motd-test-empty.out')
      expect(code).toBe(0)
      const output = await kernel.filesystem.fs.exists('/tmp/motd-test-empty.out')
        ? await kernel.filesystem.fs.readFile('/tmp/motd-test-empty.out', 'utf-8')
        : ''
      expect(output.trim()).toBe('')
    })

    it('prints /etc/motd when it exists', async () => {
      await kernel.filesystem.fs.writeFile('/etc/motd', 'Welcome to the test suite')
      const code = await kernel.shell.execute('motd > /tmp/motd-test.out')
      expect(code).toBe(0)
      const output = await kernel.filesystem.fs.readFile('/tmp/motd-test.out', 'utf-8')
      expect(output).toContain('Welcome to the test suite')
    })
  })

  describe('screensaver-daemon command', () => {
    it('starts successfully for the default (matrix) screensaver', async () => {
      // Quiet on success like a real daemon (see screensaver-daemon.ts) - exit code plus the
      // real Kernel.startScreensaverDaemon() stop-function contract is the actual signal here,
      // not stdout text, which /boot/init prints on every boot and shouldn't have to carry this.
      const code = await kernel.shell.execute('screensaver-daemon > /tmp/daemon-test.out')
      expect(code).toBe(0)
      const output = await kernel.filesystem.fs.exists('/tmp/daemon-test.out')
        ? await kernel.filesystem.fs.readFile('/tmp/daemon-test.out', 'utf-8')
        : ''
      expect(output.trim()).toBe('')
    })

    it('reports failure for an unconfigured screensaver', async () => {
      kernel.storage.local.setItem('screensaver', 'no-such-screensaver')
      const code = await kernel.shell.execute('screensaver-daemon 2> /tmp/daemon-test-err.out')
      expect(code).toBe(1)
      const output = await kernel.filesystem.fs.readFile('/tmp/daemon-test-err.out', 'utf-8')
      expect(output).toContain('no such screensaver configured')
      kernel.storage.local.setItem('screensaver', 'matrix')
    })
  })
})
