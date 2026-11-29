/**
 * `/bin/app`: the interpreter of an app, a file that starts `#!/bin/app` and is run as `app <file> [args...]` (by `execve`,
 * so `./code` and a shell's `code` both work). An app builds DOM, so its `main` runs on the main thread through the `app`
 * presenter, which first checks that the file is root's (see `presentApp`); this process is the app's real identity (pid,
 * signals, exit code), and the app's return value becomes its exit code.
 *
 * A file with the `#!ecmaos:` header of 0.x (`bin:app`, `bin:program`, `bin:script`, `bin:command`) ends here too, with
 * the reason it does not run: the header is gone, and a command-line program is a plain program that needs none.
 */

import { present } from './lib/present.mjs'

const syscalls = globalThis.ecmaosSyscalls
const { argv, exit, write, open, read, close } = syscalls

const fail = (message, code = 1) => {
  write(2, new TextEncoder().encode(`app: ${message}\n`))
  exit(code)
}

function firstLine(path) {
  const fd = open(path, 0, 0)
  try {
    const buffer = new Uint8Array(200)
    const n = read(fd, buffer, -1)
    return new TextDecoder().decode(buffer.subarray(0, Math.max(n, 0))).split('\n')[0] ?? ''
  } finally {
    close(fd)
  }
}

const file = argv[1]
if (!file) fail('usage: app <file> [args...]', 2)

try {
  const header = firstLine(file)
  if (header.startsWith('#!ecmaos:')) {
    fail(`${file}: its ${header.split(':').slice(0, 3).join(':')} header is from ecmaOS 0.x and is not run any more; update the package that installed it (an app starts #!/bin/app, and any other program needs no ecmaOS header)`, 126)
  }
  if (!header.startsWith('#!/bin/app')) fail(`${file}: not an app (it does not start #!/bin/app)`, 126)

  const { result } = await present(syscalls, 'app', { file, args: argv.slice(2), command: file.split('/').pop() })
  exit(typeof result === 'number' ? result : 0)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  write(2, new TextEncoder().encode(`${message}\n`))
  exit(message.includes('is not run as an app') ? 126 : 1)
}
