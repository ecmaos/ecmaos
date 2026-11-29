/**
 * `zenity` on the terminal: the dialogs a program shows by running `/usr/bin/zenity` (a fatal error from a game
 * engine, a script's question) drawn as lines on the program's own terminal. Only the dialogs that mean the same
 * thing as text are here: --error, --warning, --info, --question, --entry and --password. Windows that need a
 * toolkit (--file-selection, --calendar, --list and the others) are refused, as is the case when zenity is not installed.
 */
import { echoOff, isTty } from '../../../../utils/src/commands-execve/lib/tty.mjs'

const { argv, exit, write, read } = globalThis.ecmaosSyscalls
const encoder = new TextEncoder()
const say = (fd, text) => write(fd, encoder.encode(text + '\n'))

const usage = `Usage: zenity [--error | --warning | --info | --question | --entry | --password] [OPTION...]
Show a dialog on the terminal. An answer goes to standard output; the exit status says which button was chosen.

  --error, --warning, --info   show a message and wait for Enter
  --question                   ask yes or no (exit 0 for yes, 1 for no)
  --entry                      ask for a line of text (--hide-text hides it as it is typed)
  --password                   ask for a password (nothing is shown as it is typed)

  --text=TEXT                  the message or the question (\\n is a newline; markup tags are dropped)
  --title=TEXT                 the title, shown before the message
  --entry-text=TEXT            the text an --entry starts with, used when Enter is pressed on an empty line
  --ok-label=TEXT, --cancel-label=TEXT   the names of the buttons, shown in a question
  --no-wrap, --no-markup, --modal, --width=N, --height=N, --icon=NAME, --window-icon=NAME,
  --timeout=N, --attach=WINDOW, --class=NAME, --name=NAME, --display=NAME   accepted and ignored
  --version                    print the version and exit
  --help                       display this help and exit

Exit status: 0 for OK or yes, 1 for Cancel or no (or end of input), 255 for a mistake.`

const kinds = ['error', 'warning', 'info', 'question', 'entry', 'password']
const refused = ['file-selection', 'calendar', 'list', 'color-selection', 'font-selection', 'forms', 'scale', 'progress', 'text-info', 'notification', 'scale', 'about']
const ignored = ['no-wrap', 'no-markup', 'modal', 'width', 'height', 'icon', 'window-icon', 'icon-name', 'timeout', 'attach', 'class', 'name', 'display', 'ellipsize', 'no-cancel', 'extra-button', 'switch']
const withValue = ['text', 'title', 'entry-text', 'ok-label', 'cancel-label', 'width', 'height', 'icon', 'window-icon', 'icon-name', 'timeout', 'attach', 'class', 'name', 'display', 'extra-button']

/** The text of a message: `\n` is a newline, and Pango markup (`<b>`, `&amp;`) is shown as the plain text it stands for */
export function plain(text) {
  // strip until nothing changes, so `<<b>script>` cannot leave a tag behind
  let stripped = text.replace(/\\n/g, '\n')
  for (let previous; previous !== stripped;) { previous = stripped; stripped = stripped.replace(/<\/?[a-zA-Z][^>]*>/g, '') }
  return stripped.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

/** One line from standard input without its newline, or undefined at the end of input */
function readLine() {
  const bytes = []
  const buffer = new Uint8Array(256)
  while (true) {
    const n = read(0, buffer, -1)
    if (n <= 0) return bytes.length ? new TextDecoder().decode(new Uint8Array(bytes)) : undefined
    const newline = buffer.subarray(0, n).indexOf(10)
    bytes.push(...buffer.subarray(0, newline === -1 ? n : newline))
    if (newline !== -1) return new TextDecoder().decode(new Uint8Array(bytes)).replace(/\r$/, '')
  }
}

/** A line typed with the echo off (and the newline the user's Enter would have shown), or undefined at the end of input */
function readHidden() {
  const restore = echoOff(0)
  try {
    return readLine()
  } finally {
    restore()
    if (isTty(0)) write(2, encoder.encode('\n'))
  }
}

function parse(args) {
  const options = { values: {}, kind: undefined }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('--')) return { error: `unexpected argument '${arg}'` }
    const [name, inline] = arg.slice(2).split(/=(.*)/s)
    if (name === 'help' || name === 'version' || name === 'hide-text') { options.values[name] = true; continue }
    if (kinds.includes(name)) { options.kind ??= name; continue }
    if (refused.includes(name)) return { error: `--${name} needs a window, and this zenity draws on the terminal` }
    if (withValue.includes(name)) {
      const value = inline ?? args[++i]
      if (value === undefined) return { error: `option '--${name}' requires an argument` }
      options.values[name] = value
      continue
    }
    if (ignored.includes(name)) continue
    return { error: `unrecognized option '--${name}'` }
  }
  return options
}

function main() {
  const options = parse(argv.slice(1))
  if (options.error) { say(2, `zenity: ${options.error}`); say(2, "Try 'zenity --help' for more information."); return 255 }
  const { values, kind } = options
  if (values.help) { say(1, usage); return 0 }
  if (values.version) { say(1, '3.44.0 (ecmaOS terminal dialogs)'); return 0 }
  if (!kind) { say(2, 'zenity: no dialog type was given'); say(2, "Try 'zenity --help' for more information."); return 255 }

  const title = values.title ? plain(values.title) : undefined
  const text = values.text !== undefined ? plain(values.text) : ''
  const heading = kind === 'error' ? 'Error' : kind === 'warning' ? 'Warning' : undefined
  const head = [title, heading].filter(Boolean).join(': ')
  const interactive = isTty(0)

  if (kind === 'error' || kind === 'warning' || kind === 'info') {
    say(2, `${head ? head + ': ' : ''}${text}`)
    if (interactive) {
      write(2, encoder.encode(`[${values['ok-label'] ?? 'OK'}] Press Enter `))
      readLine()
    }
    return 0
  }

  if (kind === 'question') {
    const yes = values['ok-label'] ?? 'Yes'
    const no = values['cancel-label'] ?? 'No'
    if (title) say(2, title)
    write(2, encoder.encode(`${text} [${yes}/${no}] `))
    const answer = readLine()
    if (interactive === false && answer !== undefined) write(2, encoder.encode('\n'))
    if (answer === undefined) { write(2, encoder.encode('\n')); return 1 }
    const typed = answer.trim().toLowerCase()
    return typed !== '' && (typed === yes.toLowerCase() || typed === 'y' || typed === 'yes' || typed === 'ok') ? 0 : 1
  }

  const hidden = kind === 'password' || values['hide-text']
  const initial = values['entry-text'] ?? ''
  if (title) say(2, title)
  write(2, encoder.encode(`${text || (kind === 'password' ? 'Password:' : 'Enter text:')}${initial && !hidden ? ` [${initial}]` : ''} `))
  const answer = hidden ? readHidden() : readLine()
  if (answer === undefined) { write(2, encoder.encode('\n')); return 1 }
  say(1, answer === '' ? initial : answer)
  return 0
}

try {
  exit(main())
} catch (error) {
  say(2, `zenity: ${error instanceof Error ? error.message : String(error)}`)
  exit(255)
}
