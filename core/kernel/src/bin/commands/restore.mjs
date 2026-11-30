/**
 * `restore`: unpack a `backup` archive (any gzipped tar of absolute paths) over the machine. It lists what the archive
 * holds first and does nothing without `--yes`, because every file in it replaces the one of the same name.
 */
import { findProgram, readAll, run, waitFor } from '../../../../utils/src/commands-execve/lib/run.mjs'

const sys = globalThis.ecmaosSyscalls
const { argv, exit, write, stat, getcwd, spawn, pipe, close } = sys

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const out = text => write(1, encoder.encode(text + '\n'))
const err = text => write(2, encoder.encode(text + '\n'))

const usage = `Usage: restore [--yes] [-C DIR] FILE
Put the files of a backup (a gzipped tar made by \`backup\`) back on the machine.

Every file in the archive replaces the file of the same name. Without --yes it
only lists what the archive holds.

  -C, --directory=DIR  unpack under DIR instead of /
      --yes            do it
      --help           display this help and exit

Reload the page (or \`reboot\`) afterwards, so that nothing keeps running on what was replaced.`

const absolute = path => path.startsWith('/') ? path : `${getcwd().replace(/\/$/, '')}/${path}`

/** The member names `tar` lists for `file`, or an error message */
async function members(tar, file) {
  const [reader, writer] = pipe()
  const pid = await spawn(tar, ['tar', '-tzf', file], { cwd: getcwd(), env: sys.env, fds: { 0: 0, 1: writer, 2: 2 } })
  close(writer)
  const listing = decoder.decode(readAll(reader))
  close(reader)
  const done = await waitFor(pid)
  if (done.code !== 0 || done.signal) return { error: `${file}: not a gzipped tar archive that tar can read` }
  return { names: listing.split('\n').filter(Boolean) }
}

async function main() {
  const args = argv.slice(1)
  let yes = false
  let directory = '/'
  let file
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') { out(usage); return 0 }
    else if (arg === '--yes') yes = true
    else if (arg === '-C' || arg === '--directory') directory = args[++i] ?? ''
    else if (arg.startsWith('--directory=')) directory = arg.slice('--directory='.length)
    else if (arg.startsWith('-') && arg !== '-') { err(`restore: unknown option '${arg}'\nTry 'restore --help' for more information.`); return 2 }
    else if (file === undefined) file = arg
    else { err('restore: only one archive at a time'); return 2 }
  }
  if (!file) { err('restore: missing archive operand\nTry \'restore --help\' for more information.'); return 2 }
  if (!directory) { err('restore: -C needs a directory'); return 2 }
  file = absolute(file)
  directory = absolute(directory)
  try { stat(file) } catch { err(`restore: ${file}: no such file or directory`); return 1 }

  const tar = findProgram('tar')
  if (!tar) { err('restore: tar: command not found'); return 127 }

  const listed = await members(tar, file)
  if (listed.error) { err(`restore: ${listed.error}`); return 1 }
  const { names } = listed
  if (!names.length) { err('restore: the archive is empty'); return 1 }

  // An archive of someone else's making must not reach outside the directory it is unpacked in
  const escaping = names.find(name => name.split('/').includes('..'))
  if (escaping) { err(`restore: refusing ${file}: it holds ${escaping}, which leaves the directory`); return 1 }

  const tops = [...new Set(names.map(name => name.replace(/^\/+/, '').split('/')[0]))]
  out(`${file}: ${names.length} entries under ${tops.map(top => `/${top}`).join(' ')}`)
  if (!yes) {
    out(`Nothing was changed. Run again with --yes to unpack them into ${directory}, replacing files of the same name.`)
    return 1
  }

  const done = await run(tar, ['tar', '-xzpf', file, '-C', directory, '--numeric-owner'])
  if (done.status !== 0) { err(`restore: tar failed (${done.status})`); return 1 }
  out(`restore: done. Reload the page (or run \`reboot\`) to start from what was restored.`)
  return 0
}

try {
  exit(await main())
} catch (error) {
  err(`restore: ${error instanceof Error ? error.message : String(error)}`)
  exit(1)
}
