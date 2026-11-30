import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'

import type { KeyEvent, Shell, Terminal } from './types.js'

const escapes: Record<string, string> = {
  '[A': 'ArrowUp', '[B': 'ArrowDown', '[C': 'ArrowRight', '[D': 'ArrowLeft', '[H': 'Home', '[F': 'End',
  '[1~': 'Home', '[2~': 'Insert', '[3~': 'Delete', '[4~': 'End', '[5~': 'PageUp', '[6~': 'PageDown',
  'OA': 'ArrowUp', 'OB': 'ArrowDown', 'OC': 'ArrowRight', 'OD': 'ArrowLeft', 'OH': 'Home', 'OF': 'End'
}

/** Splits what a raw terminal sent into keys: a character, a control key, or an escape sequence for a named key */
export function decodeKeys(data: string): { key: string, name: string }[] {
  const keys: { key: string, name: string }[] = []
  for (let i = 0; i < data.length; i++) {
    const char = data[i]!
    if (char === '\x1b') {
      const match = /^\x1b(\[[0-9;]*[A-Za-z~]|O[A-Za-z])/.exec(data.slice(i))
      const name = match ? escapes[match[1]!.replace(/;.*(?=[A-Za-z~])/, '')] : undefined
      if (match) { keys.push({ key: match[0], name: name ?? match[0] }); i += match[0].length - 1 } else keys.push({ key: char, name: 'Escape' })
    } else if (char === '\r' || char === '\n') keys.push({ key: char, name: 'Enter' })
    else if (char === '\x7f' || char === '\b') keys.push({ key: char, name: 'Backspace' })
    else if (char === '\t') keys.push({ key: char, name: 'Tab' })
    else keys.push({ key: char, name: char })
  }
  return keys
}

/** The terminal on stdin and stdout, in raw mode while keys are being read */
export function createTerminal(): Terminal {
  const pending: { key: string, name: string }[] = []
  let waiting: ((key: { key: string, name: string }) => void) | undefined
  let raw = false

  const deliver = () => {
    while (waiting && pending.length > 0) {
      const next = waiting
      waiting = undefined
      next(pending.shift()!)
    }
  }

  const onData = (chunk: Buffer | string) => {
    pending.push(...decodeKeys(chunk.toString()))
    deliver()
  }

  const start = () => {
    if (raw) return
    raw = true
    process.stdin.setRawMode?.(true)
    process.stdin.on('data', onData)
    process.stdin.resume()
  }

  const stop = () => {
    if (!raw) return
    raw = false
    process.stdin.off('data', onData)
    process.stdin.setRawMode?.(false)
    process.stdin.pause()
  }

  const nextKey = () => new Promise<{ key: string, name: string }>(resolve => { start(); waiting = resolve; deliver() })

  const event = (name: string, key: string): KeyEvent => ({ key: name, ctrlKey: key.length === 1 && key.charCodeAt(0) < 27 && name !== 'Enter' && name !== 'Tab' && name !== 'Backspace', altKey: false, metaKey: false, shiftKey: false, preventDefault() {} })

  const terminal: Terminal = {
    get rows() { return process.stdout.rows ?? 24 },
    ansi: { style: { gray: '\x1b[90m', green: '\x1b[32m', red: '\x1b[31m' } },
    write: text => { process.stdout.write(text) },
    writeln: (text = '') => { process.stdout.write(text + '\n') },
    prompt: () => '',
    // The shell draws its own prompt when the program ends, and the terminal is given back by `stop`
    listen() { stop() },
    unlisten() {},
    onKey(listener) { void nextKey().then(({ key, name }) => listener({ key: name, domEvent: event(name, key) })) },
    async readline(prompt, hide = false, escapable = false) {
      terminal.write(prompt)
      let line = ''
      while (true) {
        const { key, name } = await nextKey()
        if (name === 'Enter') { terminal.write('\r\n'); return line }
        if (name === 'Escape' && escapable) { terminal.write('\r\n'); return '' }
        if (name === 'Backspace') {
          if (line.length > 0) { line = line.slice(0, -1); if (!hide) terminal.write('\b \b') }
        } else if (key.length === 1 && key >= ' ') { line += key; if (!hide) terminal.write(key) }
      }
    }
  }
  return terminal
}

export function createShell(): Shell {
  return { cwd: process.cwd(), context: { fs: { promises: { readFile: (path, encoding) => readFile(path, encoding), writeFile: (path, data, encoding) => writeFile(path, data, encoding) } } } }
}
