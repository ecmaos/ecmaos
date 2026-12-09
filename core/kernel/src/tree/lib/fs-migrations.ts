/**
 * Versioned, ordered migrations for a persisted root filesystem, which outlives the kernel that created it.
 * `/etc/ecmaos-fs-version` records how far a filesystem has come, so each migration runs once. A fresh filesystem
 * (version 0) runs them all; each only touches what it finds.
 */

import type { promises } from '@zenfs/core'

import { publicKeyLine } from './keys.ts'
import { DEFAULT_AGING, daysSinceEpoch, findEntry, parseShadowLine, serializeShadow, setEntry } from './shadow.ts'
import type { ShadowFile } from './shadow.ts'

/** Where a filesystem records its schema version. */
export const FS_VERSION_FILE = '/etc/ecmaos-fs-version'

/** The header a legacy in-process command stub starts with (`#!ecmaos:bin:command:<name>`). */
export const COMMAND_STUB_HEADER = '#!ecmaos:bin:command:'

/** A stub is a one-line header; anything bigger under /bin is a real program, never a stub. */
const MAX_STUB_SIZE = 256

/** Where the root records which set of bundled commands its `/bin` and `/sbin` files were last made from. */
export const COMMANDS_STAMP_FILE = '/var/lib/ecmaos/commands.stamp'

/**
 * A short fingerprint of the commands a build bundles (`{ target, source }` for each), so a boot can tell that the files
 * on a persisted root are this build's without reading every one of them. cyrb53, which is not cryptographic: it only
 * has to notice that a build changed.
 */
export function commandSetStamp(commands: ReadonlyArray<{ target: string, source: string }>): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  const mix = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ code, 2654435761)
      h2 = Math.imul(h2 ^ code, 1597334677)
    }
  }
  for (const { target, source } of commands) { mix(target); mix('\0'); mix(source); mix('\0') }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${commands.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)}`
}

/** The programs 1.0 stopped shipping in /bin (they are test fixtures now). */
export const REMOVED_PILOT_PROGRAMS = ['/bin/pilot-pwd.js', '/bin/pilot-window.js']

/** The first line of a `/boot/init` the kernel's own shell ran, before init started it as any other script */
const LEGACY_INIT_HEADER = '#!ecmaos:bin:script:init'

/** The `/boot/init` a fresh filesystem gets. */
export const DEFAULT_BOOT_INIT = [
  '#!/bin/sh',
  '',
  '# The boot script, run by init as a sysinit entry of /etc/inittab. Edit this to change what runs',
  '# at startup. Daemons that never exit, such as crond, are respawn entries in /etc/inittab instead.',
  '# The message of the day is printed after login (by getty, or by the kernel when it logs in itself).',
  'screensaver-daemon',
  ''
].join('\n')

/**
 * Every `/boot/init` an earlier release wrote by default, byte for byte. A filesystem still holding
 * one of these never edited it, so it is safe to replace with the current default.
 */
export const PREVIOUS_DEFAULT_BOOT_INITS: readonly string[] = [
  // 0.1 - 0.2
  '#!ecmaos:script:init\n\n',
  // 0.3 - 0.x: an empty script; boot() itself ran motd, crontab loading and the screensaver daemon
  '#!ecmaos:bin:script:init\n\n'
]

type Fs = Pick<typeof promises, 'exists' | 'readdir' | 'stat' | 'readFile' | 'writeFile' | 'unlink' | 'rename' | 'mkdir' | 'rmdir' | 'chmod' | 'chown'>

export interface FsMigrationContext {
  fs: Fs
  log: { info(message: string): void, warn(message: string): void }
}

export interface FsMigration {
  /** The schema version a filesystem is at once this migration has run. */
  version: number
  description: string
  run(ctx: FsMigrationContext): Promise<void>
}

/**
 * Deletes every `/bin/<name>` that is a legacy command stub for a name not in `keep`. Such a stub
 * points at an in-process command that no longer exists, so running it can only fail.
 * @returns the names removed
 */
export async function removeStaleCommandStubs(fs: Fs, keep: ReadonlySet<string>): Promise<string[]> {
  if (!await fs.exists('/bin')) return []
  const removed: string[] = []
  for (const name of await fs.readdir('/bin')) {
    if (keep.has(name)) continue
    const path = `/bin/${name}`
    const stat = await fs.stat(path)
    if (!stat.isFile() || stat.size > MAX_STUB_SIZE) continue
    const content = await fs.readFile(path, 'utf8')
    if (!content.startsWith(COMMAND_STUB_HEADER)) continue
    await fs.unlink(path)
    removed.push(name)
  }
  return removed
}

/**
 * Brings `/boot/init` up to the current default if it still holds an older default. A script the
 * user edited is left alone, and the new default is written beside it as `/boot/init.new`.
 */
async function upgradeBootInit(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx
  if (!await fs.exists('/boot/init')) return // boot() writes the default for a fresh filesystem

  const current = await fs.readFile('/boot/init', 'utf8')
  // init runs it with `execve`, which needs the execute bit a script written by an older release lacks
  await fs.chmod('/boot/init', 0o755)
  if (current === DEFAULT_BOOT_INIT) return

  if (PREVIOUS_DEFAULT_BOOT_INITS.includes(current)) {
    await fs.writeFile('/boot/init', DEFAULT_BOOT_INIT)
    log.info('Updated /boot/init to the current default')
    return
  }

  // An edit is kept, but its old header is replaced: nothing runs a file that starts with it (exit 126)
  if (current.startsWith(LEGACY_INIT_HEADER)) {
    await fs.writeFile('/boot/init', `#!/bin/sh${current.slice(LEGACY_INIT_HEADER.length)}`)
    log.info('/boot/init now starts with #!/bin/sh; the rest of it is as it was')
  }
  await fs.writeFile('/boot/init.new', DEFAULT_BOOT_INIT)
  log.warn('/boot/init was edited, so it was kept; the new default is in /boot/init.new')
}

/**
 * Converts a 6-field `/etc/passwd` (`name:uid:gid:groups:home:shell`) to the 7-field format
 * (`name:x:uid:gid:gecos:home:shell`) and writes supplementary groups to a new `/etc/group`, naming each group after
 * the user with that primary gid or `group<gid>`. A file already in 7-field form is left alone.
 */
async function convertPasswdAndGroup(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx
  if (!await fs.exists('/etc/passwd')) return

  const lines = (await fs.readFile('/etc/passwd', 'utf8')).split('\n').filter(line => line.trim() !== '')
  if (lines.length === 0 || lines[0]?.split(':')[1] === 'x') return // already 7-field

  interface Entry { username: string, uid: number, gid: number, groups: number[], home: string, shell: string }
  const entries: Entry[] = []
  for (const line of lines) {
    const [username, uidStr, gidStr, groupsStr, home, shell] = line.split(':')
    if (!username || !uidStr || !gidStr || !home || !shell) continue
    entries.push({
      username,
      uid: Number(uidStr),
      gid: Number(gidStr),
      groups: (groupsStr ?? '').split(',').filter(Boolean).map(Number),
      home,
      shell
    })
  }

  const passwdOut = entries.map(e => `${e.username}:x:${e.uid}:${e.gid}:${e.username}:${e.home}:${e.shell}`).join('\n') + '\n'
  await fs.writeFile('/etc/passwd', passwdOut, { mode: 0o644 })

  const byGid = new Map<number, { name: string, members: Set<string> }>()
  const nameFor = (gid: number, owner?: Entry) => byGid.get(gid)?.name ?? owner?.username ?? `group${gid}`
  for (const entry of entries) if (!byGid.has(entry.gid)) byGid.set(entry.gid, { name: nameFor(entry.gid, entry), members: new Set() })
  for (const entry of entries) {
    for (const gid of entry.groups) {
      if (!byGid.has(gid)) byGid.set(gid, { name: nameFor(gid), members: new Set() })
      byGid.get(gid)!.members.add(entry.username)
    }
  }
  const groupOut = Array.from(byGid.entries())
    .sort(([a], [b]) => a - b)
    .map(([gid, { name, members }]) => `${name}:x:${gid}:${Array.from(members).join(',')}`)
    .join('\n') + '\n'
  await fs.writeFile('/etc/group', groupOut, { mode: 0o644 })

  log.info(`Converted /etc/passwd to the 7-field format and wrote /etc/group (${entries.length} user(s))`)
}

/**
 * Rewrites `/etc/shadow` in the Linux shape (`name:hash:lastchg:min:max:warn:inactive:expire:reserved`) from
 * `name:uid:gid:hash:publicKey:wrappedKey`. Hashes are kept (old forms still verify and are upgraded at login). A
 * surviving key moves to `~/.ssh/id_ecdsa` and `id_ecdsa.pub` when the home exists, otherwise it is dropped. An
 * account with no line gets a locked one. A file already in the new shape is left alone.
 */
async function convertShadow(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx
  if (!await fs.exists('/etc/passwd')) return

  const accounts = new Map<string, { uid: number, gid: number, home: string }>()
  for (const line of (await fs.readFile('/etc/passwd', 'utf8')).split('\n')) {
    const [name, , uid, gid, , home] = line.split(':')
    if (name && uid && gid && home && !line.startsWith('#')) accounts.set(name, { uid: Number(uid), gid: Number(gid), home })
  }

  const before = await fs.exists('/etc/shadow') ? await fs.readFile('/etc/shadow', 'utf8') : ''
  const file: ShadowFile = { lines: [] }
  const today = daysSinceEpoch()
  let converted = 0
  let moved = 0

  for (const raw of before.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (line.trim() === '') continue
    const fields = line.split(':')
    // a uid in the second field; a hash is never ten digits or fewer (an unsalted hex digest of only digits is 64)
    const old = !line.startsWith('#') && /^\d{1,10}$/.test(fields[1] ?? '') && fields.length >= 4
    if (!old) {
      const entry = line.startsWith('#') ? undefined : parseShadowLine(line)
      if (entry) setEntry(file, entry)
      else file.lines.push({ text: line })
      continue
    }

    const [name = '', , , hash = '', publicKey, salt, iv, data] = fields
    setEntry(file, { name, hash, lastChange: today, ...DEFAULT_AGING, rest: [] })
    converted++

    const account = accounts.get(name)
    if (!account || !publicKey || !salt || !iv || !data || fields.length !== 8) continue
    try {
      if (!await fs.exists(account.home)) continue
      const directory = `${account.home}/.ssh`
      if (await fs.exists(`${directory}/id_ecdsa`)) continue
      const jwk = JSON.parse(atob(publicKey)) as JsonWebKey
      await fs.mkdir(directory, { recursive: true, mode: 0o700 })
      await fs.chown(directory, account.uid, account.gid).catch(() => {})
      const wrapped = JSON.stringify({ v: 1, alg: 'ECDSA-P-384', kdf: 'pbkdf2-sha256', salt, iv, data })
      for (const [path, text, mode] of [[`${directory}/id_ecdsa`, wrapped + '\n', 0o600], [`${directory}/id_ecdsa.pub`, publicKeyLine(jwk, name), 0o644]] as const) {
        await fs.writeFile(path, text, { mode })
        await fs.chmod(path, mode).catch(() => {})
        await fs.chown(path, account.uid, account.gid).catch(() => {})
      }
      moved++
    } catch (error) {
      log.warn(`Could not move the key of ${name} to ~/.ssh: ${(error as Error).message}`)
    }
  }

  // an account without a line exists but cannot log in, as on Linux
  for (const name of accounts.keys()) {
    if (findEntry(file, name)) continue
    setEntry(file, { name, hash: '!', lastChange: today, ...DEFAULT_AGING, rest: [] })
    converted++
  }

  const after = serializeShadow(file)
  if (after === before) return
  await fs.writeFile('/etc/shadow', after, { mode: 0o640 })
  await fs.chmod('/etc/shadow', 0o640).catch(() => {})
  log.info(`Converted /etc/shadow to the Linux format (${converted} line(s), ${moved} key(s) moved to ~/.ssh)`)
}

/**
 * Renames a persisted `shell.toml` to `terminal.toml`, since every key in it is a terminal property. An existing
 * `terminal.toml` wins and the old file is removed.
 */
async function renameTerminalConfigs(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx

  const homes = new Set<string>(['/root'])
  if (await fs.exists('/etc/passwd')) {
    const lines = (await fs.readFile('/etc/passwd', 'utf8')).split('\n').filter(line => line.trim() !== '')
    for (const line of lines) {
      const home = line.split(':')[5]
      if (home) homes.add(home)
    }
  }

  const pairs: Array<[string, string]> = [['/etc/shell.toml', '/etc/terminal.toml']]
  for (const home of homes) pairs.push([`${home}/.config/shell.toml`, `${home}/.config/terminal.toml`])

  let renamed = 0
  for (const [from, to] of pairs) {
    if (!await fs.exists(from)) continue
    if (await fs.exists(to)) {
      await fs.unlink(from)
      continue
    }
    await fs.rename(from, to)
    renamed++
  }

  if (renamed) log.info(`Renamed ${renamed} shell.toml to terminal.toml`)
}

/**
 * Moves a directory to a new name, keeping its owner and modes. A new name that is free takes the whole directory; one
 * that exists takes each entry it lacks, and nothing it has is overwritten (the old directory is removed only once it is
 * empty). Used when a program changes the name it keeps its files under.
 * @returns whether anything moved
 */
async function moveDirectory(fs: Fs, from: string, to: string): Promise<boolean> {
  if (!await fs.exists(from)) return false
  if (!await fs.exists(to)) {
    await fs.mkdir(to.slice(0, to.lastIndexOf('/')) || '/', { recursive: true })
    await fs.rename(from, to)
    return true
  }
  let moved = false
  for (const entry of await fs.readdir(from)) {
    if (await fs.exists(`${to}/${entry}`)) continue
    await fs.rename(`${from}/${entry}`, `${to}/${entry}`)
    moved = true
  }
  await fs.rmdir(from).catch(() => {})
  return moved
}

/**
 * 1.1 names the package manager `pkg` (`install` is GNU's file-copying command again), and its files move with it: the
 * database and the package index (`/var/lib`), the downloads (`/var/cache`), the signing keys and the list of packages
 * allowed to run scripts (`/etc`), and each user's own database and cache.
 */
export const PKG_MOVES: ReadonlyArray<readonly [string, string]> = [
  ['/var/lib/install', '/var/lib/pkg'],
  ['/var/cache/install', '/var/cache/pkg'],
  ['/etc/install', '/etc/pkg']
]
export const PKG_HOME_MOVES: ReadonlyArray<readonly [string, string]> = [
  ['.local/state/install', '.local/state/pkg'],
  ['.cache/install', '.cache/pkg']
]

async function renamePackageData(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx
  const homes = new Set<string>(['/root'])
  if (await fs.exists('/etc/passwd')) {
    for (const line of (await fs.readFile('/etc/passwd', 'utf8')).split('\n')) {
      const home = line.split(':')[5]
      if (home) homes.add(home)
    }
  }
  const moves: Array<readonly [string, string]> = [...PKG_MOVES]
  for (const home of homes) for (const [from, to] of PKG_HOME_MOVES) moves.push([`${home}/${from}`, `${home}/${to}`])
  let moved = 0
  for (const [from, to] of moves) if (await moveDirectory(fs, from, to)) moved++
  if (moved) log.info(`Moved ${moved} package manager folder(s) from install to pkg names`)
}

/**
 * Renames each home's `~/.history` to `~/.ecmash_history`, the name `ecmash` and the kernel shell now
 * share. A history already at the new name wins and the old file is dropped, as with the terminal
 * config rename above.
 */
async function renameHistoryFiles(ctx: FsMigrationContext): Promise<void> {
  const { fs, log } = ctx
  const homes = new Set<string>(['/root'])
  if (await fs.exists('/etc/passwd')) {
    for (const line of (await fs.readFile('/etc/passwd', 'utf8')).split('\n')) {
      const home = line.split(':')[5]
      if (home) homes.add(home)
    }
  }

  let renamed = 0
  for (const home of homes) {
    const from = `${home}/.history`
    if (!await fs.exists(from)) continue
    const to = `${home}/.ecmash_history`
    if (await fs.exists(to)) await fs.unlink(from)
    else { await fs.rename(from, to); renamed++ }
  }
  if (renamed) log.info(`Renamed ${renamed} ~/.history to ~/.ecmash_history`)
}

export const FS_MIGRATIONS: readonly FsMigration[] = [
  {
    version: 1,
    description: '0.x to 1.0: drop stale command stubs and pilot programs, update /boot/init (a script init runs like any other: #!/bin/sh, executable)',
    async run(ctx) {
      const stale = await removeStaleCommandStubs(ctx.fs, new Set())
      if (stale.length) ctx.log.info(`Removed ${stale.length} stale command stub(s) from /bin`)

      for (const path of REMOVED_PILOT_PROGRAMS) {
        if (await ctx.fs.exists(path)) await ctx.fs.unlink(path)
      }

      await upgradeBootInit(ctx)
    }
  },
  {
    version: 2,
    description: '1.0: convert /etc/passwd to the real 7-field format and split supplementary groups into /etc/group',
    async run(ctx) {
      await convertPasswdAndGroup(ctx)
    }
  },
  {
    version: 3,
    description: '1.0: rename shell.toml to terminal.toml, which is the layer it actually configures',
    async run(ctx) {
      await renameTerminalConfigs(ctx)
    }
  },
  {
    version: 4,
    description: '1.0: rename ~/.history to ~/.ecmash_history',
    async run(ctx) {
      await renameHistoryFiles(ctx)
    }
  },
  {
    version: 5,
    description: '1.0: /etc/shadow in the Linux format, and the key pair out of it into ~/.ssh',
    async run(ctx) {
      await convertShadow(ctx)
    }
  },
  {
    version: 6,
    description: '1.1: the package manager is pkg; move its database, cache, keys and the users\' own copies from install to pkg names',
    async run(ctx) {
      await renamePackageData(ctx)
    }
  }
]

/** The schema version a filesystem is at: 0 if it has never been migrated. */
export async function readFsVersion(fs: Fs): Promise<number> {
  if (!await fs.exists(FS_VERSION_FILE)) return 0
  const version = Number.parseInt((await fs.readFile(FS_VERSION_FILE, 'utf8')).trim(), 10)
  return Number.isFinite(version) ? version : 0
}

/**
 * Runs, in order, every migration newer than the filesystem's recorded version, recording the new
 * version after each one so an interrupted run resumes where it stopped.
 * @returns the versions applied (empty if the filesystem was already current)
 */
export async function runFsMigrations(ctx: FsMigrationContext, migrations: readonly FsMigration[] = FS_MIGRATIONS): Promise<number[]> {
  const applied: number[] = []
  let version = await readFsVersion(ctx.fs)
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (migration.version <= version) continue
    await migration.run(ctx)
    version = migration.version
    await ctx.fs.writeFile(FS_VERSION_FILE, `${version}\n`, { mode: 0o644 })
    applied.push(version)
  }
  return applied
}
