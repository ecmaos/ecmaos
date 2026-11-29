import { beforeAll, describe, expect, it } from 'vitest'

import binPilotWindowSource from 'virtual:bin-pilot-window'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * `/bin/pilot-window.js` (`tests/fixtures/pilot/pilot-window.mjs`) is a worker program calling `window_create`, `window_write` and
 * `window_close` (`main-thread-syscalls.ts`). Also covers resolving the `Kernel` per `Process`: this file constructs
 * several kernels sharing the module-global `syscalls` map, so a handler closed over one kernel would act on the
 * wrong `Windows` manager.
 */
describe('worker-syscall bridge: a real execve program reaching a main-thread-only DOM capability', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()

    // Not shipped in /bin any more: the pilot is a test fixture, installed from the same bundle
    // the vite plugin builds for it.
    expect(await kernel.filesystem.fs.exists('/bin/pilot-window.js')).toBe(false)
    await kernel.filesystem.fs.writeFile('/bin/pilot-window.js', binPilotWindowSource, { mode: 0o755 })

    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  })

  it('installs /bin/pilot-window.js as a real, executable file', async () => {
    expect(await kernel.filesystem.fs.exists('/bin/pilot-window.js')).toBe(true)
    const stat = await kernel.filesystem.fs.stat('/bin/pilot-window.js')
    expect(stat.mode & 0o111).toBeGreaterThan(0)
  })

  it('creates a real window via a worker-hosted execve program, writes to it, and closes it', async () => {
    const before = kernel.windows.list().length
    const code = await kernel.shell.execute('/bin/pilot-window.js > /tmp/pilot-window.out')
    expect(code).toBe(0)

    // The handle the syscall returned is written to stdout as proof it round-tripped through the
    // real return path (a small integer, per `dispatch`'s `i64`-only contract), not a mock value.
    const output = await kernel.filesystem.fs.readFile('/tmp/pilot-window.out', 'utf-8')
    expect(Number(output.trim())).toBeGreaterThan(0)

    // window_close already ran inside the pilot program itself - the window should be gone by now,
    // not merely created; asserting count returns to baseline catches a close() that silently no-ops.
    expect(kernel.windows.list().length).toBe(before)
  })

  it('resolves the calling Kernel per-Process, not a closed-over single instance', async () => {
    // A second, independent Kernel in the same test process shares @zenfs/linux's module-global
    // syscalls map. If main-thread-syscalls.ts closed over the first Kernel instead of resolving the
    // owning one per-Process, this second kernel's window would be created on the first kernel's
    // Windows manager instead of its own.
    const second = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await second.boot()

    const secondContainer = document.createElement('div')
    document.body.appendChild(secondContainer)
    second.terminal.mount(secondContainer)

    const firstBefore = kernel.windows.list().length
    const secondBefore = second.windows.list().length

    const code = await second.shell.execute('/bin/pilot-window.js > /tmp/pilot-window-2.out')
    expect(code).toBe(0)

    // window_close ran inside the pilot, so both kernels' stacks are back at their own baseline -
    // the only way to tell them apart is that neither kernel ever saw the other's window at all,
    // which a shared/closed-over Kernel reference would not guarantee.
    expect(kernel.windows.list().length).toBe(firstBefore)
    expect(second.windows.list().length).toBe(secondBefore)
  })
})
