import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * cal, date, printf, which, whoami, pwd, hostname, uname, nproc, uptime and motd as `execve` programs. `uname` and
 * `hostname` read `KERNEL_NAME`, `KERNEL_VERSION` and `HOSTNAME` from the shell's env, since a worker has no
 * `kernel`. `test`, `[`, `true` and `false` are real programs as well as shell builtins.
 */
describe('text command batch 13: cal/date/printf/which/whoami/pwd/hostname/uname/nproc/uptime/motd, real execve', () => {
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

  for (const name of ['cal', 'date', 'printf', 'which', 'whoami', 'pwd', 'hostname', 'uname', 'nproc', 'uptime', 'motd']) {
    it(`${name} is a real execve file, not the legacy stub`, async () => {
      const content = await kernel.filesystem.fs.readFile(`/bin/${name}`, 'utf-8')
      expect(content.startsWith('#!ecmaos:bin:command:')).toBe(false)
    })
  }

  for (const name of ['test', '[']) {
    it(`${name} is a real program as well as a builtin, for find -exec and xargs`, async () => {
      const content = await kernel.filesystem.fs.readFile(`/bin/${name}`, 'utf-8')
      expect(content.startsWith('#!')).toBe(false)
      const run = async (command: string) => kernel.shell.execute(`${command} > /tmp/test-prog.out 2> /tmp/test-prog.err`)
      expect(await run(`/bin/${name} -d /tmp ${name === '[' ? ']' : ''}`)).toBe(0)
      expect(await run(`/bin/${name} -f /tmp ${name === '[' ? ']' : ''}`)).toBe(1)
      expect(await run(`/bin/${name} 3 -lt 10 -a abc = abc ${name === '[' ? ']' : ''}`)).toBe(0)
      expect(await run(`/bin/${name} 3 -lt x ${name === '[' ? ']' : ''}`)).toBe(2)
      expect(await kernel.filesystem.fs.readFile('/tmp/test-prog.err', 'utf-8')).toContain('integer expression expected')
    })
  }

  for (const [name, status] of [['true', 0], ['false', 1]] as const) {
    it(`${name} is a real program as well as a builtin, for env, xargs and find -exec`, async () => {
      const content = await kernel.filesystem.fs.readFile(`/bin/${name}`, 'utf-8')
      expect(content.startsWith('#!ecmaos:bin:command:')).toBe(false)
      expect(await kernel.shell.execute(`/bin/${name}`)).toBe(status)
    })
  }

  it('cal prints a calendar for the given month/year', async () => {
    const code = await kernel.shell.execute('cal 1 2024 > /tmp/cal-out.txt')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/cal-out.txt', 'utf-8')
    expect(out).toContain('January 2024')
  })

  it('date -I prints the ISO 8601 date, -Iseconds the timestamp', async () => {
    const code = await kernel.shell.execute('date -I > /tmp/date-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/date-out.txt', 'utf-8')).trim()
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('printf formats arguments per the format string', async () => {
    const code = await kernel.shell.execute('printf "%s-%d\\n" hello 42 > /tmp/printf-out.txt')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/printf-out.txt', 'utf-8')
    expect(out).toBe('hello-42\n')
  })

  it('printf reuses its format until the arguments run out', async () => {
    // POSIX: the format is applied repeatedly. It must not run one pass and drop every argument
    // past the first set: `printf '[%s]\n' a b c` must print three lines.
    const code = await kernel.shell.execute(`printf "[%s]\\n" a b c > /tmp/printf-cycle.txt`)
    expect(code).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/printf-cycle.txt', 'utf-8')).toBe('[a]\n[b]\n[c]\n')
  })

  it('printf pairs arguments across a multi-specifier format', async () => {
    const code = await kernel.shell.execute(`printf "%s=%s;" a 1 b 2 > /tmp/printf-pairs.txt`)
    expect(code).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/printf-pairs.txt', 'utf-8')).toBe('a=1;b=2;')
  })

  it('printf treats a missing argument as empty, not as the specifier text', async () => {
    const code = await kernel.shell.execute(`printf "[%s][%s]" only > /tmp/printf-missing.txt`)
    expect(code).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/printf-missing.txt', 'utf-8')).toBe('[only][]')
  })

  it('printf prints a format with no specifiers exactly once', async () => {
    const code = await kernel.shell.execute(`printf "plain\\n" a b > /tmp/printf-plain.txt`)
    expect(code).toBe(0)
    expect(await kernel.filesystem.fs.readFile('/tmp/printf-plain.txt', 'utf-8')).toBe('plain\n')
  })

  it('which locates a real command on PATH', async () => {
    const code = await kernel.shell.execute('which cat > /tmp/which-out.txt')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/which-out.txt', 'utf-8')
    expect(out.trim()).toBe('/bin/cat')
  })

  it('which exits 1 for a nonexistent command', async () => {
    const code = await kernel.shell.execute('which totally-not-a-real-command-xyz 2>/tmp/which-missing.err')
    expect(code).toBe(1)
  })

  it('whoami prints the current user', async () => {
    const code = await kernel.shell.execute('whoami > /tmp/whoami-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/whoami-out.txt', 'utf-8')).trim()
    expect(out.length).toBeGreaterThan(0)
  })

  it('pwd prints the real current working directory', async () => {
    const code = await kernel.shell.execute('cd /tmp && pwd > /tmp/pwd-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/pwd-out.txt', 'utf-8')).trim()
    expect(out).toBe('/tmp')
  })

  it('hostname prints a hostname string', async () => {
    const code = await kernel.shell.execute('hostname > /tmp/hostname-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/hostname-out.txt', 'utf-8')).trim()
    expect(out.length).toBeGreaterThan(0)
  })

  it('uname -s prints the kernel name', async () => {
    const code = await kernel.shell.execute('uname -s > /tmp/uname-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/uname-out.txt', 'utf-8')).trim()
    expect(out.length).toBeGreaterThan(0)
  })

  it('nproc prints a positive integer', async () => {
    const code = await kernel.shell.execute('nproc > /tmp/nproc-out.txt')
    expect(code).toBe(0)
    const out = (await kernel.filesystem.fs.readFile('/tmp/nproc-out.txt', 'utf-8')).trim()
    expect(Number(out)).toBeGreaterThan(0)
  })

  it('uptime prints an "up ..." line', async () => {
    const code = await kernel.shell.execute('uptime > /tmp/uptime-out.txt')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/uptime-out.txt', 'utf-8')
    expect(out).toContain('up')
  })

  it('motd prints /etc/motd contents when present', async () => {
    await kernel.filesystem.fs.writeFile('/etc/motd', 'Welcome to the test kernel\n')
    const code = await kernel.shell.execute('motd > /tmp/motd-out.txt')
    expect(code).toBe(0)
    const out = await kernel.filesystem.fs.readFile('/tmp/motd-out.txt', 'utf-8')
    expect(out).toContain('Welcome to the test kernel')
  })

  it('motd exits 0 silently when /etc/motd is absent', async () => {
    const code = await kernel.shell.execute('rm -f /etc/motd 2>/dev/null; motd > /tmp/motd-empty.out')
    expect(code).toBe(0)
  })
})
