import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * xterm.js's screen reader mode keeps what is printed in an accessibility tree that a screen reader announces. It is a
 * `terminal.toml` setting, and the page address (`?screenreader`, `?screenreader=0`) overrides it from the first prompt.
 */
describe('screen reader mode', () => {
  let kernel: Kernel
  const at = (search: string) => history.replaceState(null, '', `/${search}`)
  const reload = async () => { await kernel.shell.loadConfig() }

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  }, 60000)

  afterAll(() => at(''))

  it('is off by default', async () => {
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(false)
  })

  it('is turned on by terminal.toml', async () => {
    await kernel.filesystem.fs.writeFile('/etc/terminal.toml', 'screenReaderMode = true\n')
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(true)
  })

  it('is overridden by the page address, either way', async () => {
    at('?screenreader=0')
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(false)

    await kernel.filesystem.fs.writeFile('/etc/terminal.toml', 'screenReaderMode = false\n')
    at('?screenreader')
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(true)
    // xterm builds the tree the screen reader reads
    expect(document.querySelector('.xterm-accessibility')).not.toBeNull()
    at('?screenreader=on')
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(true)
  })

  it('goes back to the setting when the address says nothing', async () => {
    at('')
    await reload()
    expect(kernel.terminal.options.screenReaderMode).toBe(false)
  })
})
