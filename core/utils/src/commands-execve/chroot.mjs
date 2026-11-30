/**
 * `chroot NEWROOT [COMMAND [ARG]...]`: runs a command with a directory as its root. The process's own context takes the
 * directory (`proc_chroot`), so the command, and what it starts, resolve every path under it; the directory has to hold
 * what the command needs (its program, `/dev` and the rest), as on Linux.
 */

import { findProgram, run } from './lib/run.mjs'

const sys = globalThis.ecmaosSyscalls
const { argv, exit, writeAll, custom, env, isDirectory } = sys

const encoder = new TextEncoder()
const out = text => writeAll(1, encoder.encode(text + '\n'))
const err = text => writeAll(2, encoder.encode(text + '\n'))

const usage = `Usage: chroot NEWROOT [COMMAND [ARG]...]
Run COMMAND with root directory set to NEWROOT.

If no command is given, run '\${SHELL} -i' (default: '/bin/sh -i').

  --help     display this help and exit
  --version  output version information and exit

Only the file calls of the command are confined to NEWROOT: this is not a security boundary.`

async function main() {
  const args = argv.slice(1)
  if (args[0] === '--help' || args[0] === '-h') { out(usage); return 0 }
  if (args[0] === '--version') { out('chroot (ecmaOS coreutils) 1.0'); return 0 }
  if (args[0] === '--') args.shift()
  if (args.length === 0) { err("chroot: missing operand\nTry 'chroot --help' for more information."); return 125 }
  const [newRoot, ...command] = args
  if (newRoot.startsWith('-')) { err(`chroot: invalid option -- '${newRoot.replace(/^-+/, '')}'\nTry 'chroot --help' for more information.`); return 125 }

  try {
    if (!isDirectory(newRoot)) { err(`chroot: cannot change root directory to '${newRoot}': Not a directory`); return 125 }
    await custom('proc_chroot', newRoot)
  } catch (error) {
    err(`chroot: cannot change root directory to '${newRoot}': ${error?.message ?? error}`)
    return 125
  }

  const argvOut = command.length > 0 ? command : [env.SHELL || '/bin/sh', '-i']
  const program = findProgram(argvOut[0])
  if (!program) { err(`chroot: failed to run command '${argvOut[0]}': No such file or directory`); return 127 }
  const done = await run(program, argvOut, { cwd: '/' })
  return done.signal ? 128 + done.signal : done.status
}

try { exit(await main()) } catch (error) { err(`chroot: ${error?.message ?? error}`); exit(125) }
