import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/** zenity: the dialogs a program asks for by running /usr/bin/zenity, drawn as lines on the terminal */
describe('zenity', () => {
  let kernel: Kernel
  const run = async (command: string) => {
    const code = await kernel.shell.execute(`${command} > /tmp/zenity.out 2> /tmp/zenity.err`)
    return {
      code,
      out: await kernel.filesystem.fs.readFile('/tmp/zenity.out', 'utf8'),
      err: await kernel.filesystem.fs.readFile('/tmp/zenity.err', 'utf8')
    }
  }

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()
  })

  it('shows an error with its title and goes on without a terminal', async () => {
    expect(await run('zenity --error --title=Doom --text="No <b>IWAD</b> &amp; no luck\\nsorry" < /dev/null')).toEqual({ code: 0, out: '', err: 'Doom: Error: No IWAD & no luck\nsorry\n' })
  })

  it('answers a question from standard input', async () => {
    expect((await run('echo y | zenity --question --text=Sure')).code).toBe(0)
    expect((await run('echo n | zenity --question --text=Sure')).code).toBe(1)
    expect((await run('zenity --question --text=Sure < /dev/null')).code).toBe(1)
  })

  it('reads an entry, and falls back to its starting text', async () => {
    expect(await run('echo hello | zenity --entry --text=Name')).toMatchObject({ code: 0, out: 'hello\n' })
    expect((await run('echo | zenity --entry --entry-text=world')).out).toBe('world\n')
  })

  it('is found by the path a program runs it by', async () => {
    expect(await run('/usr/bin/zenity --error --text=boom < /dev/null')).toMatchObject({ code: 0, err: 'Error: boom\n' })
  })

  it('refuses a dialog that needs a window, and a mistake', async () => {
    expect(await run('zenity --file-selection')).toMatchObject({ code: 255 })
    expect(await run('zenity')).toMatchObject({ code: 255 })
    expect((await run('zenity --help')).out).toContain('Usage: zenity')
  })
})
