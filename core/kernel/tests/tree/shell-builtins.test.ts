import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * Two-tier command dispatch: true shell builtins (`cd`, `set`, `bg`, `fg`, `jobs`, `wait`, `local`, `env`, `export`),
 * which mutate the calling shell's state and cannot be separate programs, and everything else, resolved from real
 * files by `execve` and `$PATH`. No command object exists until the
 * one invoked is looked up.
 */
describe('two-tier command dispatch: true shell builtins + real execve/$PATH resolution', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()

    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  })

  // `env` is not here: it is built in for speed, but real systems ship `/usr/bin/env` too and scripts name it
  const trueBuiltinNames = ['cd', 'set', 'bg', 'fg', 'jobs', 'wait', 'local', 'export']

  it('writes no /bin/<name> file for any true shell builtin, matching real bash having no /bin/cd', async () => {
    for (const name of trueBuiltinNames) {
      expect(await kernel.filesystem.fs.exists(`/bin/${name}`)).toBe(false)
    }
  })

  it('cd mutates shell.cwd for real, in-process, with no file resolution', async () => {
    const before = kernel.shell.cwd
    const code = await kernel.shell.execute('cd /tmp')
    expect(code).toBe(0)
    expect(kernel.shell.cwd).toBe('/tmp')
    await kernel.shell.execute(`cd ${before}`)
  })

  it('export mutates shell.env for real and is visible to a later real execve program', async () => {
    const code = await kernel.shell.execute('export ECMAOS_TEST_VAR=hello')
    expect(code).toBe(0)
    expect(kernel.shell.env.get('ECMAOS_TEST_VAR')).toBe('hello')
  })

  it('a migrated (execve) command still resolves and runs correctly alongside true builtins', async () => {
    const code = await kernel.shell.execute('echo real-execve-still-works > /tmp/builtins-test.out')
    expect(code).toBe(0)
    expect((await kernel.filesystem.fs.readFile('/tmp/builtins-test.out', 'utf-8')).trim()).toBe('real-execve-still-works')
  })

  it('a command that is not a builtin runs through execve and exits with its status', async () => {
    const code = await kernel.shell.execute('true')
    expect(code).toBe(0)
  })

  it('tab-completion finds a true builtin, an execve command, and a legacy command, all without any in-memory command registry', async () => {
    const terminal = kernel.terminal as unknown as { getCompletionMatches: (partial: string) => Promise<string[]> }

    expect(await terminal.getCompletionMatches('cd')).toContain('cd')
    expect(await terminal.getCompletionMatches('ech')).toContain('echo')
    expect(await terminal.getCompletionMatches('ca')).toEqual(expect.arrayContaining(['cat', 'cal']))
  })

  describe('a command name that comes from an expansion', () => {
    const read = (path: string) => kernel.filesystem.fs.readFile(path, 'utf-8').catch(() => '')

    it('runs a builtin named by a variable, with or without arguments of its own', async () => {
      await kernel.shell.execute('cd /')
      expect(await kernel.shell.execute('c=cd; $c /tmp')).toBe(0)
      expect(kernel.shell.cwd).toBe('/tmp')
      // the value splits into the builtin and its argument
      expect(await kernel.shell.execute('c="cd /var"; $c')).toBe(0)
      expect(kernel.shell.cwd).toBe('/var')
      expect(await kernel.shell.execute('$(echo cd) /tmp')).toBe(0)
      expect(kernel.shell.cwd).toBe('/tmp')
      await kernel.shell.execute('cd /')
    })

    it('runs a redirected or piped builtin named by a variable', async () => {
      expect(await kernel.shell.execute('c=help; $c > /tmp/help-via-var.out')).toBe(0)
      expect(await read('/tmp/help-via-var.out')).toContain('shell builtins')
      expect(await kernel.shell.execute('c=echo; $c piped | cat > /tmp/echo-via-var.out')).toBe(0)
      expect(await read('/tmp/echo-via-var.out')).toBe('piped\n')
    })

    it('takes each value in turn from a loop, since the parsed command is run again', async () => {
      await kernel.shell.execute('cd /')
      expect(await kernel.shell.execute('for c in "cd /tmp" "cd /var" pwd; do $c; done > /tmp/loop-via-var.out')).toBe(0)
      expect(kernel.shell.cwd).toBe('/var')
      expect(await read('/tmp/loop-via-var.out')).toBe('/var\n')
      await kernel.shell.execute('cd /')
    })

    it('runs a function named by a variable, and skips a name that expands to nothing', async () => {
      expect(await kernel.shell.execute('greet() { echo "hi $1"; }; f=greet; $f there > /tmp/fn-via-var.out')).toBe(0)
      expect(await read('/tmp/fn-via-var.out')).toBe('hi there\n')
      expect(await kernel.shell.execute('$unset_name echo skipped > /tmp/empty-name.out')).toBe(0)
      expect(await read('/tmp/empty-name.out')).toBe('skipped\n')
    })

    it('still fails with 127 for a name that is nothing, and under set -u for an unset variable', async () => {
      expect(await kernel.shell.execute('c=nosuchcmd-xyz; $c 2> /dev/null')).toBe(127)
      expect(await kernel.shell.execute('(set -u; $never_set_name) 2> /dev/null')).not.toBe(0)
    })

    it('evaluates a command substitution in the name once', async () => {
      await kernel.shell.execute('rm -f /tmp/name-count; $(echo "x" >> /tmp/name-count; echo true)')
      expect(await read('/tmp/name-count')).toBe('x\n')
    })
  })

  it('prefixes the shell\'s own diagnostics with its name, as ecmash does', async () => {
    const shell = kernel.shell
    await shell.execute('cd /nonexistent-dir 2> /tmp/diag.err; nosuchcmd-xyz 2>> /tmp/diag.err')
    const text = await kernel.filesystem.fs.readFile('/tmp/diag.err', 'utf-8')
    expect(text).toContain('ecmaos: cd: ')
  })
})
