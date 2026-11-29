/**
 * `backup`: the machine's own files in one gzipped tar, which the browser downloads. The archive is made by `tar` and
 * handed over by `download`, so what it holds is exactly what `tar -tzf` lists, and `restore` (or `tar -xzpf`) puts it back.
 */
import { findProgram, run } from '../../../../utils/src/commands-execve/lib/run.mjs'

const { argv, exit, write, stat, getcwd } = globalThis.ecmaosSyscalls

const encoder = new TextEncoder()
const out = text => write(1, encoder.encode(text + '\n'))
const err = text => write(2, encoder.encode(text + '\n'))

/** What a machine is, as opposed to what it can fetch again: its users, its settings and what was installed by hand. */
const DEFAULT_PATHS = ['/root', '/home', '/etc', '/usr/local']
const SECRETS = ['etc/shadow', 'etc/shadow-', 'etc/gshadow', 'etc/gshadow-']

const usage = `Usage: backup [-o FILE] [--no-shadow] [PATH...]
Save the machine's files in a gzipped tar, and download it through the browser.

With no PATH it saves ${DEFAULT_PATHS.join(', ')} (those that exist), with owners and modes.

  -o, --output=FILE  write FILE and stop; without it the archive is made in /tmp
                     (which lives in memory) and downloaded
      --no-shadow    leave out the password hashes (/etc/shadow); the archive is
                     then safe to share, but a restored machine has no password
      --help         display this help and exit

Restore with: restore FILE`

const exists = path => { try { stat(path); return true } catch { return false } }
const absolute = path => path.startsWith('/') ? path : `${getcwd().replace(/\/$/, '')}/${path}`

/** `YYYYMMDD-HHMMSS`, in UTC */
const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-')

async function main() {
  const args = argv.slice(1)
  let output
  let shadow = true
  const paths = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') { out(usage); return 0 }
    else if (arg === '--no-shadow') shadow = false
    else if (arg === '-o' || arg === '--output') output = args[++i]
    else if (arg.startsWith('--output=')) output = arg.slice('--output='.length)
    else if (arg.startsWith('-') && arg !== '-') { err(`backup: unknown option '${arg}'\nTry 'backup --help' for more information.`); return 2 }
    else paths.push(arg)
  }
  if ((args.includes('-o') || args.includes('--output')) && !output) { err('backup: -o needs a file name'); return 2 }

  const tar = findProgram('tar')
  if (!tar) { err('backup: tar: command not found'); return 127 }

  const sources = (paths.length ? paths : DEFAULT_PATHS).map(absolute).filter(path => {
    if (exists(path)) return true
    if (paths.length) err(`backup: ${path}: no such file or directory`)
    return false
  })
  if (!sources.length) { err('backup: nothing to save'); return 1 }
  if (paths.length && sources.length < paths.length) return 1

  const file = output ? absolute(output) : `/tmp/ecmaos-backup-${stamp()}.tar.gz`
  const excludes = shadow ? [] : SECRETS.map(name => `--exclude=${name}`)
  const done = await run(tar, ['tar', '-czpf', file, '--numeric-owner', ...excludes, ...sources])
  if (done.status !== 0) { err(`backup: tar failed (${done.status})`); return 1 }

  out(`backup: ${file} (${sources.join(' ')})`)
  if (shadow && sources.some(path => path === '/' || path === '/etc' || path === '/etc/shadow')) err('backup: this archive holds the password hashes of /etc/shadow; keep it private (--no-shadow leaves them out)')
  if (output) return 0

  const download = findProgram('download')
  if (!download) { err('backup: download: command not found; the archive stays at ' + file); return 127 }
  return (await run(download, ['download', file])).status
}

try {
  exit(await main())
} catch (error) {
  err(`backup: ${error instanceof Error ? error.message : String(error)}`)
  exit(1)
}
