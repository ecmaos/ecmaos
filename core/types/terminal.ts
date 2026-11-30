/**
 * Terminal types and interfaces
 */

import type { ITerminalAddon, ITerminalOptions, Terminal as XTerm } from '@xterm/xterm'
import type { OptionDefinition } from 'command-line-args'
import type { TTY } from '@zenfs/linux'

import type { Dom } from './dom.ts'
import type { Kernel, KernelContext, KernelState } from './kernel.ts'
import type { CommandInvocation } from './processes.ts'
import type { Shell } from './shell.ts'
import type { Users } from './users.ts'

/**
 * Terminal configuration options
 */
export interface TerminalOptions extends ITerminalOptions {
  /** XTerm addons to load */
  addons?: Map<string, ITerminalAddon>
  /** The cross-cutting kernel primitives (log, events, i18n) */
  context: KernelContext
  /** The DOM service, for the topbar and mobile controls */
  dom: Dom
  /**
   * Used for narrow direct reads such as `kernel.state` while booting; most needs go through `context`, `dom`,
   * `users` and `wire()`.
   */
  kernel: Kernel
  /** The user registry, for resolving the current user's display name/prompt */
  users: Users
  /** Reference to shell instance */
  shell?: Shell
  /** Terminal theme */
  theme?: {
    background?: string
    foreground?: string
    promptColor?: string
  }
}

/**
 * What `Terminal` needs from `Kernel` that is not a subsystem (`switchTty`, `reboot`, `getState`), delivered by
 * `wire()` once the `Kernel` exists.
 */
export interface TerminalWiring {
  switchTty: (tty: number) => Promise<void>
  reboot: () => void
  getState: () => KernelState
}

/**
 * Terminal events
 */
export enum TerminalEvents {
  ATTACH = 'terminal:attach',
  CREATED = 'terminal:created',
  EXECUTE = 'terminal:execute',
  INPUT = 'terminal:input',
  INTERRUPT = 'terminal:interrupt',
  KEY = 'terminal:key',
  LISTEN = 'terminal:listen',
  MESSAGE = 'terminal:message',
  MOUNT = 'terminal:mount',
  PASTE = 'terminal:paste',
  RESIZE = 'terminal:resize',
  UNLISTEN = 'terminal:unlisten',
  WRITE = 'terminal:write',
  WRITELN = 'terminal:writeln'
}

/**
 * Terminal event interfaces
 */
export interface TerminalAttachEvent {
  terminal: Terminal
  socket: WebSocket
}

export interface TerminalCreatedEvent {
  terminal: Terminal
}

export interface TerminalExecuteEvent {
  terminal: Terminal
  command: string
}

export interface TerminalInputEvent {
  terminal: Terminal
  data: string
}

export interface TerminalInterruptEvent {
  terminal: Terminal
}

export interface TerminalKeyEvent {
  key: string
  domEvent: KeyboardEvent
}

export interface TerminalListenEvent {
  terminal: Terminal
}

export interface TerminalMessageEvent {
  terminal: Terminal
  message: MessageEvent
}

export interface TerminalMountEvent {
  terminal: Terminal
  element: HTMLElement
}

export interface TerminalPasteEvent {
  text: string
}

export interface TerminalResizeEvent {
  cols: number
  rows: number
}

export interface TerminalUnlistenEvent {
  terminal: Terminal
}

export interface TerminalWriteEvent {
  text: string
}

export interface TerminalWritelnEvent {
  text: string
}

/**
 * Interface for terminal functionality
 */
export interface Terminal extends XTerm {
  /** The `@zenfs/linux` TTY this terminal is attached to, once `mount()` has run */
  readonly zfsTty: TTY | undefined
  /**
   * Routes raw terminal input into the `@zenfs/linux` TTY's line discipline while held, so a
   * foreground worker program gets real canonical/raw input. Reference-counted; returns an idempotent release.
   */
  attachInput(): () => void
  /** Whether the line discipline currently owns the keyboard */
  readonly ttyInputAttached: boolean
  /** Bookkeeping when the foreground job's process was stopped (`^Z`): mark it stopped and return to the prompt */
  foregroundStopped(): void
  /** Get terminal addons */
  readonly addons: Map<string, ITerminalAddon>
  /** Get ANSI escape sequences */
  readonly ansi: {
    style: {
      reset: string
      bold: string
      green: string
      red: string
      yellow: string
      gray: string
      cyan: string
      [key: string]: string
    }
  }
  /** Get current command */
  readonly cmd: string
  /** Get current working directory */
  readonly cwd: string
  /** Get if terminal is running on mobile */
  readonly isMobile: boolean
  /** Get emoji utilities */
  readonly emojis: any
  /** Get event emitter */
  readonly events: any
  /** Get terminal ID */
  readonly id: string
  /** Get standard input stream */
  readonly stdin: ReadableStream<Uint8Array>
  /** Get standard output stream */
  readonly stdout: WritableStream<Uint8Array>
  /** Get standard error stream */
  readonly stderr: WritableStream<Uint8Array>

  /** Get/set prompt template */
  promptTemplate: string

  /**
   * Mount terminal to DOM element
   * @param element - Element to mount to
   */
  mount(element: HTMLElement): void

  /**
   * Attach a shell to the terminal, updating shell reference and commands
   * @param shell - Shell to attach
   */
  attachShell(shell: Shell): void

  /** Hide terminal */
  hide(): void

  /** Show terminal */
  show(): void

  /**
   * Create a special terminal link
   * @param uri - Link URI
   * @param text - Link text
   */
  createSpecialLink(uri: string, text: string): string

  /**
   * Connect to WebSocket
   * @param socket - WebSocket to connect
   */
  connect(socket: WebSocket): void

  /** Start listening for input */
  listen(): void

  /** Stop listening for input */
  unlisten(): void

  /** Whether the terminal is listening for input */
  readonly listening: boolean

  /**
   * Reads a line of input.
   * @param prompt - the prompt
   * @param hide - hide the input
   * @param noListen - do not re-listen afterwards
   */
  readline(prompt?: string, hide?: boolean, noListen?: boolean): Promise<string>

  /**
   * Creates a spinner.
   * @param spinner - spinner type
   * @param prefix - prefix text
   * @param suffix - suffix text
   */
  spinner(spinner: string, prefix?: string, suffix?: string): any

  /**
   * Get terminal prompt
   * @param text - Prompt text
   */
  prompt(text?: string): string

  /**
   * Paste text to terminal
   * @param data - Text to paste
   */
  paste(data?: string): Promise<void>

  /**
   * Clear terminal command
   */
  clearCommand(): string

  /** The screen as escape sequences, or `null` when it cannot be taken */
  serialize(): string | null

  /** Calls `sink` with everything written to the terminal from now on (a remote display); returns how to stop */
  mirror(sink: (data: string | Uint8Array) => void): () => void

  /** Text typed at a remote display, as `onData` carries it */
  remoteData(data: string): void

  /** A remote display's window size */
  remoteResize(cols: number, rows: number): void

  /** A key pressed at a remote display, as `onKey` carries it */
  remoteKey(key: string, mods: { key: string, ctrl: boolean, alt: boolean, shift: boolean, meta: boolean }): void

  /**
   * Restore terminal command
   * @param cmd - Command to restore
   */
  restoreCommand(cmd: string): void

  /** Runs the terminal's own line editor as a login session until `exit` or `^D`; see `Terminal.runSession`. */
  runSession(): Promise<void>

  /**
   * Get input stream
   */
  getInputStream(): ReadableStream<Uint8Array>

  /**
   * Get a new input stream with a close function to signal EOF.
   * Use this when you need to close the stream gracefully (e.g., for Ctrl+D).
   */
  getInputStreamWithClose(): { stream: ReadableStream<Uint8Array>, close: () => void }

  /**
   * Dispatch data to all stdin subscribers.
   * Used to send keyboard input to processes reading from stdin.
   */
  dispatchStdin(key: string): void

  /**
   * Write text to terminal
   * @param data - Text to write
   */
  write(data: string | Uint8Array): void

  /**
   * Write line to terminal
   * @param data - Text to write
   */
  writeln(data: string | Uint8Array): void

  /**
   * Clear command history for a user
   * @param uid - User ID
   */
  clearHistory(uid: number): Promise<void>

  /**
   * Reload command history from file for a user
   * @param uid - User ID
   */
  reloadHistory(uid: number): Promise<void>

  /**
   * Update terminal configuration from shell config
   */
  updateConfig(): void

  /**
   * Supply the `Kernel`-level capabilities `Terminal` needs but that don't exist at construction
   * time; see {@link TerminalWiring}. Must be called before TTY switching (Ctrl+Shift+0-7) or
   * reboot (Ctrl+Alt+Delete) are used.
   */
  wire(wiring: TerminalWiring): void
}

/**
 * Terminal configuration from `/etc/terminal.toml` and `~/.config/terminal.toml`. Every key is an xterm.js property.
 */
export interface TerminalConfig {
  /** Disable the terminal bell */
  noBell?: boolean
  /** Font family for the terminal */
  fontFamily?: string
  /** Font size in pixels */
  fontSize?: number
  /** Whether the cursor should blink */
  cursorBlink?: boolean
  /** Style of the cursor */
  cursorStyle?: 'block' | 'underline' | 'bar'
  /** Terminal theme colors */
  theme?: {
    name?: string
    background?: string
    foreground?: string
    selection?: string
    cursor?: string
    promptColor?: string
  }
  /** Duration of smooth scrolling in milliseconds */
  smoothScrollDuration?: number
  /** Whether Option key on Mac should act as Meta */
  macOptionIsMeta?: boolean
  /**
   * Whether to turn on xterm.js's screen reader mode: what is printed is also kept in an accessibility tree (a live region)
   * that a screen reader announces. The page address overrides it: `?screenreader` turns it on, `?screenreader=0` off.
   * @default false
   */
  screenReaderMode?: boolean
  /**
   * Which xterm.js renderer to use: `webgl` (hardware-accelerated, falls back to `dom` if the context is lost) or
   * `dom`.
   * @default 'webgl'
   */
  renderer?: 'dom' | 'webgl'
}

/**
 * Terminal configuration manager interface
 */
export interface TerminalConfigManager extends TerminalConfig {
  /**
   * Load configuration
   */
  load(): Promise<void>
  
  /**
   * Set theme
   * @param theme - Theme name or theme object
   */
  setTheme(theme: string | TerminalConfig['theme']): void
}
