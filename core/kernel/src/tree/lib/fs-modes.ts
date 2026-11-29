/**
 * Modes of the system directories. The initfs extraction creates `/`, `/etc`, `/bin` and `/tmp` as 0777, which
 * matters once programs run as their user. Applied on every boot, only to a listed directory that is world-writable,
 * so a mode the user tightened is kept. Temporary directories only gain the sticky bit. A private directory (root's
 * home) loses every group and other bit, whatever mode it was created with.
 */

type Fs = {
  stat(path: string): Promise<{ mode: number }>
  chmod(path: string, mode: number): Promise<void>
}

const STICKY = 0o1000
const WORLD_WRITABLE = 0o002

/** Directories that are world-writable by design: anyone may create files, only an owner may remove theirs. */
export const TEMPORARY_DIRECTORIES: readonly string[] = ['/tmp', '/var/tmp', '/dev/shm']

/** Directories only their owner may enter: closed whatever their mode, as a new machine's `/root` is created 0755 */
export const PRIVATE_DIRECTORIES: readonly string[] = ['/root']

/** Every other system directory and the mode it should have when found world-writable. */
export const SYSTEM_DIRECTORY_MODES: Readonly<Record<string, number>> = {
  '/': 0o755,
  '/bin': 0o755,
  '/sbin': 0o755,
  '/boot': 0o755,
  '/lib': 0o755,
  '/opt': 0o755,
  '/etc': 0o755,
  '/etc/default': 0o755,
  '/etc/opt': 0o755,
  '/home': 0o755,
  '/mnt': 0o755,
  '/media': 0o755,
  '/root': 0o700,
  '/run': 0o755,
  '/usr': 0o755,
  '/usr/bin': 0o755,
  '/usr/lib': 0o755,
  '/usr/sbin': 0o755,
  '/usr/share': 0o755,
  '/usr/share/docs': 0o755,
  '/usr/share/licenses': 0o755,
  '/usr/include': 0o755,
  '/usr/local': 0o755,
  '/var': 0o755,
  '/var/cache': 0o755,
  '/var/lib': 0o755,
  '/var/log': 0o755,
  '/var/spool': 0o755,
  '/var/lock': 0o755,
  '/var/opt': 0o755,
  '/var/games': 0o755
}

/** @returns the directories whose mode was changed */
export async function tightenDirectoryModes(fs: Fs): Promise<string[]> {
  const changed: string[] = []
  const permissions = (mode: number) => mode & 0o7777

  for (const path of TEMPORARY_DIRECTORIES) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || permissions(stats.mode) & STICKY) continue
    await fs.chmod(path, permissions(stats.mode) | STICKY)
    changed.push(path)
  }

  for (const path of PRIVATE_DIRECTORIES) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || !(permissions(stats.mode) & 0o077)) continue
    await fs.chmod(path, permissions(stats.mode) & ~0o077)
    changed.push(path)
  }

  for (const [path, mode] of Object.entries(SYSTEM_DIRECTORY_MODES)) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || !(permissions(stats.mode) & WORLD_WRITABLE)) continue
    await fs.chmod(path, mode)
    changed.push(path)
  }

  return changed
}

/**
 * Programs that run with their owner's privileges, which for these is root's: `su` and `sudo` check who
 * is asking and then start something as someone else, which a user's own program may not do; `crontab` and `at` keep
 * their spools under `/var/spool/cron`, which only root can write. The kernel
 * honours the bit when it starts a program (see `setuidCredentials`), as Linux does.
 */
export const SETUID_PROGRAMS: readonly string[] = ['/bin/su', '/bin/sudo', '/bin/sudoedit', '/bin/crontab', '/bin/at']

/**
 * Gives the setuid programs their bit, every boot, since a rewritten command file is a fresh one. @returns the
 * programs changed
 */
export async function ensureSetuidPrograms(fs: Fs): Promise<string[]> {
  const changed: string[] = []
  for (const path of SETUID_PROGRAMS) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || (stats.mode & 0o7777) === 0o4755) continue
    await fs.chmod(path, 0o4755)
    changed.push(path)
  }
  return changed
}

/** Account files every user has to read to look a name up: a mode that shuts them out breaks `ls -l` and `id` for everyone but root. */
export const WORLD_READABLE_FILES: readonly string[] = ['/etc/passwd', '/etc/group']

/**
 * The files that hold password hashes: no access for others, whatever else the mode is. Only the mode is looked at,
 * so a tighter one (0600) is kept and the owner is not touched.
 */
export const PRIVATE_FILES: readonly string[] = ['/etc/shadow']

/**
 * Repairs the mode of the account files, every boot: an unreadable `/etc/passwd` (a persisted machine had 0700) stops
 * every ordinary user's lookups, and a readable `/etc/shadow` shows their hashes. @returns the files changed
 */
export async function ensureAccountFileModes(fs: Fs): Promise<string[]> {
  const changed: string[] = []
  for (const path of WORLD_READABLE_FILES) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || (stats.mode & 0o444) === 0o444) continue
    await fs.chmod(path, 0o644)
    changed.push(path)
  }
  for (const path of PRIVATE_FILES) {
    const stats = await fs.stat(path).catch(() => undefined)
    if (!stats || !(stats.mode & 0o007)) continue
    await fs.chmod(path, stats.mode & 0o7770)
    changed.push(path)
  }
  return changed
}

/** Links scripts rely on: link name to the program it names. */
export const CommandLinks: Readonly<Record<string, string>> = {
  '/bin/sh': '/bin/ecmash',
  '/usr/bin/env': '/bin/env',
  '/usr/bin/zenity': '/bin/zenity',
  '/bin/vi': '/bin/vim',
  '/bin/shutdown': '/bin/halt',
  '/bin/dc': '/bin/bc',
  '/bin/bunzip2': '/bin/bzip2',
  '/bin/bzcat': '/bin/bzip2',
  '/bin/unxz': '/bin/xz',
  '/bin/xzcat': '/bin/xz',
  '/bin/lzma': '/bin/xz',
  '/bin/unlzma': '/bin/xz',
  '/bin/lzcat': '/bin/xz',
  '/bin/unzstd': '/bin/zstd',
  '/bin/zstdcat': '/bin/zstd',
  '/bin/unlz4': '/bin/lz4',
  '/bin/lz4cat': '/bin/lz4',
  '/bin/python': '/bin/python3',
  '/bin/ssh': '/bin/dropbear',
  '/bin/dbclient': '/bin/dropbear',
  '/bin/scp': '/bin/dropbear',
  '/bin/dropbearkey': '/bin/dropbear',
  '/bin/xdg-open': '/bin/open',
  '/bin/atq': '/bin/at',
  '/bin/atrm': '/bin/at',
  '/bin/batch': '/bin/at',
  '/bin/unix2dos': '/bin/dos2unix',
  '/bin/pbcopy': '/bin/xclip',
  '/bin/pbpaste': '/bin/xclip',
  '/bin/neofetch': '/bin/fastfetch',
  '/bin/cowthink': '/bin/cowsay'
}

/** Names that used to be programs of their own and are links now: a leftover file is replaced by the link. */
export const SupersededPrograms: ReadonlySet<string> = new Set(['/bin/vi'])
