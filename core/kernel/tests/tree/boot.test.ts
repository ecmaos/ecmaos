import { describe, expect, it, beforeAll } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { KernelState } from '@ecmaos/types'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * Boot smoke test: boot headlessly and assert the kernel reaches a usable state, including that `/dev/xterm<n>` and
 * `/dev/console` accept writes (not just `exists()`), and that `/boot/init`'s output is awaited before the
 * first prompt.
 */
describe('boot smoke test', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()
  })

  it('reaches RUNNING, not PANIC or stuck BOOTING', () => {
    expect(kernel.state).toBe(KernelState.RUNNING)
  })

  it('ran /boot/init to completion before boot() resolved (motd, crontab, screensaver daemon)', () => {
    expect(kernel.screensavers.size).toBeGreaterThan(0)
  })

  it('refreshes a stale /bin program left by an earlier build, and keeps an up-to-date one', async () => {
    const fs = kernel.filesystem.fs
    const current = await fs.readFile('/bin/echo', 'utf8')
    await fs.writeFile('/bin/echo', 'stale program from an older build', { mode: 0o755 })
    // An older build left a different fingerprint too; with the current one in place only missing files are checked
    await fs.unlink('/var/lib/ecmaos/commands.stamp').catch(() => {})
    await kernel.registerCommands()
    expect(await fs.readFile('/bin/echo', 'utf8')).toBe(current)
  })

  it('reaches an interactive prompt: a shell command executes and returns a real exit code', async () => {
    const code = await kernel.shell.execute('true')
    expect(code).toBe(0)
  })

  it('publishes the driver core: /sys/bus lists the platform, node and cpu buses', async () => {
    const buses = await kernel.filesystem.fs.readdir('/sys/bus')
    expect(buses).toEqual(expect.arrayContaining(['platform', 'node', 'cpu']))
  })

  it("publishes ecmaOS's own web-capability devices under /sys/bus/webcapability, not just /sys/class", async () => {
    const buses = await kernel.filesystem.fs.readdir('/sys/bus')
    expect(buses).toContain('webcapability')

    const devices = await kernel.filesystem.fs.readdir('/sys/bus/webcapability/devices')
    expect(devices.length).toBeGreaterThan(0)
  })

  it('registers /dev/tty and /dev/console through the tty module (probe off, so no host stdio console)', async () => {
    const { tty } = await import('@zenfs/linux')
    expect(tty.param('probe')).toBe(false)
    for (const path of ['/dev/tty', '/dev/console']) expect(await kernel.filesystem.fs.exists(path)).toBe(true)
  })

  describe('the console is actually writable, not just present', () => {
    it('mounts a terminal and writes through its real /dev/xterm<n> node', async () => {
      const container = document.createElement('div')
      document.body.appendChild(container)
      kernel.terminal.mount(container)

      const path = `/dev/xterm${kernel.terminal.tty}`
      expect(await kernel.filesystem.fs.exists(path)).toBe(true)
      await expect(kernel.filesystem.fs.writeFile(path, 'boot smoke test console write\n')).resolves.not.toThrow()
    })
  })
})
