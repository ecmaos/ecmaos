/**
 * Copy files and set their attributes, as GNU `install` does: `install -m 644 a b`, `install -d dir`, `install -D a
 * dir/b`. A file gets exactly the mode asked for (`rwxr-xr-x` unless `-m` says otherwise; the umask is not applied), the
 * owner and group of `-o` and `-g`, and the times of its source with `-p`. A destination that exists is replaced, not
 * written through: it is unlinked first, so a link to it keeps the old contents. `-d` makes directories (each parent
 * too), `-D` makes the parents of the destination, `-C` leaves a destination alone when nothing about it would change,
 * and `-b` keeps a backup. This is a file-copying tool, as on Linux; ecmaOS's package manager is `pkg`.
 *
 * `-s` and `--strip-program` are accepted and do nothing: there is no `strip` to run. `-c` is ignored, as in GNU.
 */

import { resolve, join, basename, dirname } from './lib/path-utils.mjs'
import { chmodOwned, chownOwned, utimesOwned } from './lib/owner-ops.mjs'
import { getopt, tryHelp } from './lib/getopt.mjs'
import { reasonOf } from './lib/errno.mjs'
import { compile } from './lib/mode.mjs'
import { backupName, backupOptions, backupSettings, backupUsage } from './lib/backup.mjs'
import { readTextFile } from './lib/fs-text.mjs'
import { readFileBytes } from './lib/bytes.mjs'

const sys = globalThis.ecmaosSyscalls
const { argv, exit, writeAll, getcwd, stat, mkdir, copyFile, unlink, rename, readdir } = sys

const encoder = new TextEncoder()
const out = text => writeAll(1, encoder.encode(text))
const err = text => writeAll(2, encoder.encode(`install: ${text}\n`))
const hint = () => writeAll(2, encoder.encode(tryHelp('install') + '\n'))

const S_IFMT = 0xf000
const S_IFDIR = 0x4000
const S_IFREG = 0x8000

const usage = `Usage: install [OPTION]... [-T] SOURCE DEST
  or:  install [OPTION]... SOURCE... DIRECTORY
  or:  install [OPTION]... -t DIRECTORY SOURCE...
  or:  install [OPTION]... -d DIRECTORY...
This install program copies files (often just compiled) into destination
locations you choose.

In the first three forms, copy SOURCE to DEST or multiple SOURCE(s) to
the existing DIRECTORY, while setting permission modes and owner/group.
In the 4th form, create all components of the given DIRECTORY(ies).

Mandatory arguments to long options are mandatory for short options too.
${backupUsage}
  -c                  (ignored)
  -C, --compare       compare content of source and destination files, and
                        if no change to content, ownership, and permissions,
                        do not modify the destination at all
  -d, --directory     treat all arguments as directory names; create all
                        components of the specified directories
  -D                  create all leading components of DEST except the last,
                        or all components of --target-directory,
                        then copy SOURCE to DEST
  -g, --group=GROUP   set group ownership, instead of process' current group
  -m, --mode=MODE     set permission mode (as in chmod), instead of rwxr-xr-x
  -o, --owner=OWNER   set ownership (super-user only)
  -p, --preserve-timestamps   apply access/modification times of SOURCE files
                        to corresponding destination files
  -s, --strip         strip symbol tables (does nothing here)
      --strip-program=PROGRAM  program used to strip binaries (ignored)
  -t, --target-directory=DIRECTORY  copy all SOURCE arguments into DIRECTORY
  -T, --no-target-directory  treat DEST as a normal file
  -v, --verbose       print the name of each created file or directory
  -Z                  set SELinux security context (ignored)
      --context[=CTX]  like -Z (ignored)
      --help        display this help and exit
      --version     output version information and exit`

const kind = stats => stats.mode & S_IFMT
const tryStat = path => { try { return stat(path) } catch { return null } }
const same = (a, b) => a && b && String(a.dev) === String(b.dev) && a.ino === b.ino

/** A user id from a name in `/etc/passwd` or a number; `undefined` for a name nobody has */
function userId(spec) {
  if (/^\d+$/.test(spec)) return Number(spec)
  let text = ''
  try { text = readTextFile('/etc/passwd') } catch { /* none */ }
  for (const line of text.split('\n')) {
    const [name, , uid] = line.split(':')
    if (name === spec && uid !== undefined) return Number(uid)
  }
  return undefined
}

/** A group id from a name in `/etc/group` or a number; `undefined` for a name nobody has */
function groupId(spec) {
  if (/^\d+$/.test(spec)) return Number(spec)
  let text = ''
  try { text = readTextFile('/etc/group') } catch { /* none */ }
  for (const line of text.split('\n')) {
    const [name, , gid] = line.split(':')
    if (name === spec && gid !== undefined) return Number(gid)
  }
  return undefined
}

async function main() {
  const { options, operands, error } = getopt(argv.slice(1), {
    short: 'cCdDg:m:o:pst:TvZ' + backupOptions.short,
    long: {
      compare: 'C', directory: 'd', group: { key: 'g', arg: 'required' }, mode: { key: 'm', arg: 'required' },
      owner: { key: 'o', arg: 'required' }, 'preserve-timestamps': 'p', strip: 's', 'strip-program': { key: 'strip-program', arg: 'required' },
      'target-directory': { key: 't', arg: 'required' }, 'no-target-directory': 'T', verbose: 'v', debug: 'debug',
      'preserve-context': 'preserve-context', context: { key: 'Z', arg: 'optional' }, help: 'help', version: 'version', ...backupOptions.long
    }
  })
  if (error) { err(error); hint(); return 1 }

  let compare = false, directories = false, parentsOfDest = false, preserveTimes = false, noTargetDir = false, verbose = false
  let targetDir, modeText, ownerSpec, groupSpec
  for (const [key, value] of options) {
    if (key === 'help') { out(usage + '\n'); return 0 }
    else if (key === 'version') { out('install (ecmaOS coreutils) 1.0\n'); return 0 }
    else if (key === 'C') compare = true
    else if (key === 'd') directories = true
    else if (key === 'D') parentsOfDest = true
    else if (key === 'p') preserveTimes = true
    else if (key === 'T') noTargetDir = true
    else if (key === 'v' || key === 'debug') verbose = true
    else if (key === 't') targetDir = value
    else if (key === 'm') modeText = value
    else if (key === 'o') ownerSpec = value
    else if (key === 'g') groupSpec = value
  }
  const backup = backupSettings(options)
  if (backup.error) { err(backup.error); hint(); return 1 }

  let umask = 0o022
  try { const m = Number(await sys.custom('proc_umask', -1)); if (m >= 0) umask = m } catch { /* default */ }

  // `-m` is read from nothing: install's default is rwxr-xr-x, and a symbolic mode starts from no bits at all
  let mode = 0o755
  if (modeText !== undefined) {
    const compiled = compile(String(modeText), 0)
    if (!compiled) { err(`invalid mode '${modeText}'`); return 1 }
    mode = compiled(0, false) & 0o7777
  }
  let uid, gid
  if (ownerSpec !== undefined) {
    uid = userId(ownerSpec)
    if (uid === undefined) { err(`invalid user '${ownerSpec}'`); return 1 }
  }
  if (groupSpec !== undefined) {
    gid = groupId(groupSpec)
    if (gid === undefined) { err(`invalid group '${groupSpec}'`); return 1 }
  }

  const cwd = getcwd()
  let failed = false
  const fail = text => { err(text); failed = true }

  /** Gives `path` the owner and group asked for, leaving the one not asked for as it is */
  const own = async path => {
    if (uid === undefined && gid === undefined) return
    const now = stat(path)
    await chownOwned(sys, path, uid ?? now.uid, gid ?? now.gid)
  }

  /** Makes `path` and the directories above it that are missing, as `mkdir -p` does; `last` is for the final one */
  const makeDirectories = async (shown, path, last) => {
    const missing = []
    for (let at = path; at !== '/' && !tryStat(at); at = dirname(at)) missing.unshift(at)
    for (const at of missing) {
      const isLast = at === path
      try {
        // a parent is made as `mkdir -p` makes it: the umask applies, and its owner can write and search it
        mkdir(at, isLast && last ? 0o700 : (0o777 & ~umask) | 0o300)
        if (verbose) out(`install: creating directory ${quote(isLast ? shown : at)}\n`)
        if (isLast && last) {
          await chmodOwned(sys, at, mode)
          await own(at)
        }
      } catch (e) { fail(`cannot create directory ${quote(isLast ? shown : at)}: ${reasonOf(e)}`); return false }
    }
    return true
  }

  if (directories) {
    if (targetDir !== undefined) { err('cannot combine --target-directory (-t) and --directory (-d)'); hint(); return 1 }
    if (operands.length === 0) { err('missing file operand'); hint(); return 1 }
    for (const operand of operands) {
      const path = resolve(cwd, operand)
      const existing = tryStat(path)
      if (existing && kind(existing) !== S_IFDIR) { fail(`cannot create directory ${quote(operand)}: File exists`); continue }
      if (existing) {
        // a directory that is there keeps its mode and owner unless they were asked for
        try {
          if (modeText !== undefined) await chmodOwned(sys, path, mode)
          await own(path)
        } catch (e) { fail(`cannot change permissions of ${quote(operand)}: ${reasonOf(e)}`) }
        continue
      }
      await makeDirectories(operand, path, true)
    }
    return failed ? 1 : 0
  }

  let sources = operands
  let destination
  if (targetDir !== undefined) {
    if (noTargetDir) { err('cannot combine --target-directory (-t) and --no-target-directory (-T)'); hint(); return 1 }
    if (sources.length === 0) { err('missing file operand'); hint(); return 1 }
    destination = targetDir
    if (parentsOfDest && !tryStat(resolve(cwd, destination))) { if (!await makeDirectories(destination, resolve(cwd, destination), false)) return 1 }
    const target = tryStat(resolve(cwd, destination))
    if (!target || kind(target) !== S_IFDIR) { err(`target ${quote(destination)} is not a directory`); return 1 }
  } else {
    if (sources.length === 0) { err('missing file operand'); hint(); return 1 }
    if (sources.length === 1) { err(`missing destination file operand after ${quote(sources[0])}`); hint(); return 1 }
    destination = sources[sources.length - 1]
    sources = sources.slice(0, -1)
  }
  const destPath = resolve(cwd, destination)
  let destStats = tryStat(destPath)
  const destIsDir = Boolean(destStats) && kind(destStats) === S_IFDIR
  if (noTargetDir && sources.length > 1) { err(`extra operand ${quote(sources[1])}`); hint(); return 1 }
  if (targetDir === undefined && !noTargetDir && sources.length > 1 && !destIsDir) { err(`target ${quote(destination)} is not a directory`); return 1 }
  const into = !noTargetDir && (targetDir !== undefined || destIsDir)

  for (const source of sources) {
    const srcPath = resolve(cwd, source)
    const srcStats = tryStat(srcPath)
    if (!srcStats) { fail(`cannot stat ${quote(source)}: No such file or directory`); continue }
    if (kind(srcStats) === S_IFDIR) { fail(`omitting directory ${quote(source)}`); continue }

    let dstPath = destPath
    let dstName = destination
    if (into) {
      dstPath = join(destPath, basename(source.replace(/\/+$/, '') || source))
      dstName = `${destination.replace(/\/+$/, '') || ''}/${basename(source.replace(/\/+$/, '') || source)}`
    } else if (destination.endsWith('/')) {
      fail(`cannot create regular file ${quote(destination)}: ${tryStat(destPath) ? 'Not a directory' : 'No such file or directory'}`)
      continue
    } else if (parentsOfDest && !tryStat(dirname(destPath))) {
      if (!await makeDirectories(dirname(destination) === '.' ? '.' : dirname(destination), dirname(destPath), false)) continue
    }

    const existing = tryStat(dstPath)
    if (existing && kind(existing) === S_IFDIR) { fail(`cannot overwrite directory ${quote(dstName)} with non-directory`); continue }
    if (same(srcStats, existing)) { fail(`${quote(source)} and ${quote(dstName)} are the same file`); continue }

    // -C: nothing is touched when the contents, the mode and the owner are what they would become
    if (compare && existing && kind(existing) === S_IFREG && existing.size === srcStats.size && (existing.mode & 0o7777) === mode
      && (uid === undefined || existing.uid === uid) && (gid === undefined || existing.gid === gid) && !(mode & 0o7000)) {
      try {
        const a = readFileBytes(srcPath), b = readFileBytes(dstPath)
        if (a.length === b.length && a.every((byte, i) => byte === b[i])) continue
      } catch { /* unreadable: copy it */ }
    }

    let saved
    try {
      if (existing) {
        saved = backupName(dstPath, backup, readdir)
        // a backup is the old file renamed; otherwise it is removed, so the new file is a new file (not written through a link)
        if (saved) rename(dstPath, saved)
        else unlink(dstPath)
      }
      copyFile(srcPath, dstPath, mode & 0o777)
      await chmodOwned(sys, dstPath, mode)
      await own(dstPath)
      // last, since changing the mode and the owner leaves the times alone but a copy sets them
      if (preserveTimes) await utimesOwned(sys, dstPath, srcStats.atimeMs / 1000, srcStats.mtimeMs / 1000)
    } catch (e) {
      fail(`cannot create regular file ${quote(dstName)}: ${reasonOf(e)}`)
      continue
    }
    if (verbose) out(`${quote(source)} -> ${quote(dstName)}${saved ? ` (backup: ${quote(saved)})` : ''}\n`)
  }
  return failed ? 1 : 0
}

/** A name as GNU quotes it in a message: in single quotes */
function quote(name) { return `'${name}'` }

try {
  exit(await main())
} catch (error) {
  err(error instanceof Error ? error.message : String(error))
  exit(1)
}
