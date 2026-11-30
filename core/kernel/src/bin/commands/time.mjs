/**
 * Run COMMAND and print a summary of the real, user, and system time used. `time cmd > file` and
 * `time cmd | grep x` redirect as expected.
 *
 * A shell builtin or function, or a name that isn't on PATH, is run through the shell instead of
 * spawned directly - timing still works, but such a command writes to the terminal rather than
 * through this command's own redirected stdout.
 */

import { join } from './lib/path-utils.mjs'

const { argv, exit, write, custom, stat, isDirectory, getcwd } = globalThis.ecmaosSyscalls

const usage = `Usage: time COMMAND [ARG]...
Run COMMAND and print a summary of the real, user, and system time used.

  --help  display this help and exit

Note: This is a simplified version that measures real (wall clock) time.`

function writeStderr(text) { write(2, new TextEncoder().encode(text + '\n')) }

/** bash's `0m0.076s` */
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60)
  return `${mins}m${(seconds - mins * 60).toFixed(3)}s`
}

function isFile(path) {
  try { stat(path); return !isDirectory(path) } catch { return false }
}

function resolveCommand(command) {
  const env = globalThis.ecmaosSyscalls.env
  const cwd = getcwd()
  if (command.includes('/')) {
    const full = command.startsWith('/') ? command : join(cwd, command)
    return isFile(full) ? full : undefined
  }
  const paths = (env['PATH'] || '$HOME/bin:/bin:/usr/bin:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin').split(':')
  for (const dir of paths) {
    const expanded = dir.replace(/\$([A-Z_]+)/g, (_, name) => env[name] || '')
    const full = `${expanded}/${command}`
    if (isFile(full)) return full
  }
  return undefined
}

const shellQuote = arg => `'${arg.replace(/'/g, `'\\''`)}'`

function report(startTime) {
  const elapsed = (performance.now() - startTime) / 1000
  writeStderr(`\nreal\t${formatTime(elapsed)}`)
  writeStderr(`user\t${formatTime(elapsed)}`)
  writeStderr(`sys\t${formatTime(0)}`)
}

async function main() {
  const args = argv.slice(1)

  if (args.length > 0 && (args[0] === '--help' || args[0] === '-h')) {
    writeStderr(usage)
    return 0
  }

  if (args.length === 0 || !args[0]) {
    writeStderr('time: missing command')
    writeStderr("Try 'time --help' for more information.")
    return 1
  }

  const command = args[0]
  const commandArgs = args.slice(1)
  const resolved = resolveCommand(command)

  const startTime = performance.now()
  let code
  try {
    if (resolved) {
      const pid = await custom('proc_spawn', resolved, JSON.stringify([command, ...commandArgs]), '')
      code = await custom('proc_wait', pid)
    } else {
      code = await custom('shell_exec', [command, ...commandArgs].map(shellQuote).join(' '))
    }
  } catch (error) {
    report(startTime)
    writeStderr(`time: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  report(startTime)
  return code
}

try {
  exit(await main())
} catch (error) {
  writeStderr(`time: ${error instanceof Error ? error.message : String(error)}`)
  exit(1)
}
