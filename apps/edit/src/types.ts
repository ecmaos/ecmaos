
export type EditorMode = 'normal' | 'insert' | 'replace' | 'command'

export interface EditorState {
  lines: string[]
  cursorX: number
  cursorY: number
  mode: EditorMode
  startLine: number
  message?: string
  filePath: string
  modified: boolean
  shell: Shell
}

/** One key press, as the modes read it */
export interface KeyEvent {
  key: string
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  shiftKey: boolean
  preventDefault(): void
}

/** The files the editor reads and writes */
export interface Shell {
  cwd: string
  context: { fs: { promises: {
    readFile(path: string, encoding: 'utf-8'): Promise<string>
    writeFile(path: string, data: string, encoding: 'utf-8'): Promise<void>
  } } }
}

/** The terminal it draws on and reads keys from (see \`host.ts\`) */
export interface Terminal {
  rows: number
  ansi: { style: { gray: string, green: string, red: string } }
  write(text: string): void
  writeln(text?: string): void
  prompt(): string
  listen(): void
  unlisten(): void
  onKey(listener: (event: { key: string, domEvent: KeyEvent }) => void): void
  readline(prompt: string, hide?: boolean, escapable?: boolean): Promise<string>
}
