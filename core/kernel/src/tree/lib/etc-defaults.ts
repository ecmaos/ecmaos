/**
 * The files under `/etc` a Linux machine has and a program or a person looks for. Each is written only when missing, so
 * what an administrator edits stays.
 */

export const DEFAULT_FSTAB = [
  '# /etc/fstab: what `mount -a` mounts at boot, one entry per line.',
  '#',
  '# <source>  <target>  <type>  <options>',
  '#',
  '# Types are those of /proc/filesystems. A type that needs no source takes `none`, for example:',
  '#   none  /scratch  memory  defaults',
  ''
].join('\n')

export const DEFAULT_ENVIRONMENT = [
  '# /etc/environment: variables every login shell starts with, one NAME=value per line.',
  '# There is no expansion and no `export`; quotes around a value are removed.',
  ''
].join('\n')

/**
 * `\n` host name, `\l` terminal, `\r` release, `\s` system, `\m` machine; getty expands them, as agetty does. The banner names
 * the kernel's own version, not `\r`, which is the release of the Linux layer underneath it.
 */
export const defaultIssue = (version: string) => `💻  ecmaOS ${version} (\\l)\n🌐  \\n\n`

/** What the first boot adds to `/etc/issue` when it creates root: a visitor to a fresh machine has no other way to know the password it was given */
export const FIRST_BOOT_ISSUE = '💡  First boot: log in as root, password root. Change it with `passwd`. Remove this in /etc/issue.\n'

/** 32 lowercase hexadecimal digits and a newline, as systemd writes `/etc/machine-id` */
export function newMachineId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') + '\n'
}

/**
 * `/etc/profile.d/colorls.sh`: colored listings and matches for every login, whatever a home directory holds. Only on a terminal
 * (`auto` stays plain in a pipe). Directories come first and end in `/`, so they stand out on a terminal without color too.
 */
export const COLORLS_SH = [
  '# /etc/profile.d/colorls.sh: colored listings and matches, on a terminal only; `auto` stays plain in a pipe.',
  '# Directories come first and end in `/`. To change this, define the alias in ~/.bashrc, which is read after this file.',
  "alias ls='ls --color=auto --group-directories-first -p'",
  "alias grep='grep --color=auto'",
  "alias egrep='egrep --color=auto'",
  "alias fgrep='fgrep --color=auto'",
  ''
].join('\n')
