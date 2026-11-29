/**
 * `/sbin/getty`: the login prompt on one terminal, run by init as a `respawn` entry whose id names the terminal
 * (`tty1::respawn:/sbin/getty tty1`). Prints `/etc/issue`, asks for a user name, runs `/bin/login` with it and waits;
 * when `login` returns, asks again. It does not exit between logins, so init's backoff never counts a logout as a
 * crash. `^C` and `^\` at the prompt are ignored.
 */

import { makeLoginIO } from './lib/login-io.mjs'

const sys = globalThis.ecmaosSyscalls
const { write, custom, spawn, waitpid, onSignal, argv, exit, readlink } = sys
const { out, readFile, readLine, isInterrupt } = makeLoginIO(sys)

const SIGINT = 2
const SIGQUIT = 3
const SIGTSTP = 20

const encoder = new TextEncoder()

/** `getty -p` (or `pts/N`): a login prompt on the terminal the program already has, a pty, not on a numbered one. */
const onPty = argv.slice(1).some(arg => arg === '-p' || /(^|\/)pts\/\d+$/.test(arg))

/** `getty tty2`, `getty 2` or `getty /dev/tty2`: the terminal number, 0 when none is given. */
function ttyNumber() {
  const match = /(\d+)$/.exec(argv[1] ?? '')
  return match ? Number(match[1]) : 0
}

/** The terminal's name for `\l`: the one named on the command line, or what standard input is when `-p` says it is the one it already has (`pts/3`) */
function terminalName() {
  const named = argv.slice(1).find(arg => arg !== '-p')
  if (named) return named.replace(/^\/dev\//, '')
  try { return readlink('/proc/self/fd/0').replace(/^\/dev\//, '') } catch { return 'console' }
}

const HOLIDAYS = {
  '01-01': '🎉', '02-14': '💝', '03-17': '☘️', '04-01': '🎭', '05-05': '🇲🇽', '06-19': '✊',
  '07-04': '🇺🇸', '10-31': '🎃', '11-11': '🪖', '11-24': '🦃', '12-25': '🎄', '12-31': '🎇'
}

/** The date line, led by the day's holiday or a calendar */
function dateLine() {
  const now = new Date()
  const day = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `${HOLIDAYS[day] ?? '🗓️'}  ${now.toLocaleString()}`
}

/** Where this is served from, with a lock when the page is a secure context, as the browser shows it */
function originLine() {
  const loc = globalThis.location
  if (!loc?.hostname) return null
  const port = loc.port && loc.port !== '80' && loc.port !== '443' ? `:${loc.port}` : ''
  return `${globalThis.isSecureContext ? '🔒' : '🔓'}  ${loc.protocol}//${loc.hostname}${port}`
}

/** agetty's escapes in `/etc/issue`: `\n` host name, `\l` terminal, `\r` release, `\s` system, `\m` machine, `\\` a backslash */
function expandIssue(text, hostname) {
  const release = (readFile('/proc/sys/kernel/osrelease') ?? '').trim() || 'unknown'
  const table = { n: hostname, l: terminalName() || 'console', r: release, s: 'Linux', m: 'x86_64', '\\': '\\' }
  return text.replace(/\\(.)/g, (whole, key) => table[key] ?? whole)
}

async function main() {
  const tty = ttyNumber()
  for (const signal of [SIGINT, SIGQUIT, SIGTSTP]) onSignal(signal, () => {})
  await custom('system_ready')

  for (;;) {
    const issue = readFile('/etc/issue')
    out(`\n${dateLine()}\n`)
    const hostname = (readFile('/etc/hostname') ?? 'localhost').trim()
    if (issue) out(expandIssue(issue, hostname).replace(/\n?$/, '\n'))
    const origin = originLine()
    if (origin) out(`${origin}\n`)

    out('👤  Username: ')
    let username
    try {
      username = readLine()
    } catch (error) {
      if (isInterrupt(error)) { out('\n'); continue }
      throw error
    }
    if (username === null) { await new Promise(resolve => setTimeout(resolve, 1000)); continue }
    if (!username.trim()) continue

    try {
      // on a pty the login inherits it; a numbered terminal is named
      const pid = onPty
        ? await spawn('/bin/login', ['login', '-p', username.trim()], { cwd: '/' })
        : await spawn('/bin/login', ['login', '-t', String(tty), username.trim()], { cwd: '/', tty })
      await waitpid(pid, false)
    } catch (error) {
      out(`getty: cannot run /bin/login: ${error?.message ?? error}\n`)
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
  }
}

try {
  await main()
} catch (error) {
  write(2, encoder.encode(`getty: ${error?.message ?? error}\n`))
  exit(1)
}
