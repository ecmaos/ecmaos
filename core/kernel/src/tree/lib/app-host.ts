import path from 'path'

import { bindContext } from '@zenfs/core'
import type { Process } from '@zenfs/linux'

import type { AppLaunch, WindowHandle } from '@ecmaos/types'

import type { Kernel } from '#kernel.ts'
import { APP_MANIFESTS_DIRECTORY } from '#lib/programs.ts'

/** The largest file an app may read in one call; bigger would not fit one message to the display */
/** The largest a window may be made by its app, either way */
const MaxWindow = 8192
const MaxRead = 32 * 1024 * 1024
/** The largest piece of data in one write: the SDK sends 32 KiB at a time */
const MaxWrite = 256 * 1024

const isBytes = (value: unknown): value is { $bytes: string } => !!value && typeof value === 'object' && typeof (value as { $bytes?: unknown }).$bytes === 'string'

const bytesOf = (value: unknown): Uint8Array => {
  if (!isBytes(value)) throw new Error('expected bytes')
  // base64 is 4 characters for 3 bytes, so a write that is too large is refused before it is decoded
  if (value.$bytes.length > Math.ceil(MaxWrite / 3) * 4) throw new Error(`a write is limited to ${MaxWrite} bytes at a time`)
  const native = (Uint8Array as unknown as { fromBase64?: (text: string) => Uint8Array }).fromBase64
  if (native) return native(value.$bytes)
  const binary = atob(value.$bytes)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const encodeBytes = (bytes: Uint8Array) => {
  const native = (bytes as unknown as { toBase64?: () => string }).toBase64
  if (native) return { $bytes: native.call(bytes) }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { $bytes: btoa(binary) }
}

const text = (value: unknown, name: string) => {
  if (typeof value !== 'string' || !value) throw new Error(`${name} must be a path`)
  return value
}

export interface ServedApp {
  /** Resolves to the app's exit code when it exits, fails, or its window closes */
  closed: Promise<number>
  /** Ends the app and closes its window (the process was killed) */
  dispose(): void
}

/**
 * Answers the calls an app makes from its window's sandbox (`AppSdk`). It acts as the process that started the app: files
 * are read and written with that process's credentials, so the permission checks are the ones that process is under. The
 * app can do nothing that is not an operation below.
 */
export function serveApp(kernel: Kernel, proc: Process, win: WindowHandle, launch: AppLaunch): ServedApp {
  // the process's own credentials and root: every call is checked as that process would be
  const fs = bindContext.call(proc.context, { pwd: launch.cwd, credentials: proc.context.credentials }).fs.promises
  const resolve = (value: unknown, name = 'path') => path.resolve(launch.cwd, text(value, name))
  let finish!: (code: number) => void
  const closed = new Promise<number>(done => { finish = done })

  const operations: Record<string, (...args: unknown[]) => Promise<unknown> | unknown> = {
    'fs.readFile': async file => {
      const target = resolve(file)
      const { size } = await fs.stat(target)
      if (size > MaxRead) throw new Error(`${target} is larger than ${MaxRead} bytes`)
      return encodeBytes(new Uint8Array(await fs.readFile(target)))
    },
    'fs.readRange': async (file, offset, length) => {
      const at = Number(offset), count = Number(length)
      if (!Number.isInteger(at) || at < 0 || !Number.isInteger(count) || count < 0 || count > MaxRead) throw new Error('bad range')
      const handle = await fs.open(resolve(file), 'r')
      try {
        const buffer = new Uint8Array(count)
        const { bytesRead } = await handle.read(buffer, 0, count, at)
        return encodeBytes(buffer.subarray(0, bytesRead))
      } finally { await handle.close() }
    },
    'fs.writeFile': (file, data) => fs.writeFile(resolve(file), bytesOf(data)),
    'fs.appendFile': (file, data) => fs.appendFile(resolve(file), bytesOf(data)),
    'fs.mkdir': async (file, options) => { await fs.mkdir(resolve(file), { recursive: !!(options as { recursive?: boolean } | undefined)?.recursive }) },
    'fs.readdir': async file => (await fs.readdir(resolve(file))).map(String),
    'fs.stat': async file => {
      const stats = await fs.stat(resolve(file))
      return { size: stats.size, mode: stats.mode, mtimeMs: stats.mtimeMs, isFile: stats.isFile(), isDirectory: stats.isDirectory(), isSymbolicLink: stats.isSymbolicLink() }
    },
    'fs.access': file => fs.access(resolve(file)),
    'fs.unlink': file => fs.unlink(resolve(file)),
    'fs.rename': (from, to) => fs.rename(resolve(from, 'from'), resolve(to, 'to')),
    'window.setTitle': title => { win.setTitle(String(title)) },
    'window.resize': (width, height) => {
      const w = Number(width), h = Number(height)
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) throw new Error('bad size')
      win.resize(Math.min(Math.round(w), MaxWindow), Math.min(Math.round(h), MaxWindow))
    },
    'window.close': () => { win.close(true) },
    log: message => { kernel.log.info(`${launch.command}[${launch.pid}]: ${String(message)}`) },
    exit: code => { kernel.log.info(`${launch.command}[${launch.pid}]: exit ${String(code)}`); finish(typeof code === 'number' ? code : 0); win.close(true) },
    fail: message => { kernel.log.error(`${launch.command}[${launch.pid}]: ${String(message)}`); finish(1); win.close(true) }
  }

  win.onCall(async (op, args) => {
    const operation = Object.hasOwn(operations, op) ? operations[op] : undefined
    if (!operation) throw new Error(`unknown call: ${op}`)
    return (await operation(...args)) ?? null
  })
  const unsubscribe = kernel.windows.on('close', info => {
    if (info.id !== win.id) return
    unsubscribe()
    finish(0)
  })
  return { closed, dispose: () => { win.close(true) } }
}

/** What a package says about its app, under `ecmaos.app` in its package.json. Everything is optional. */
export interface AppManifest {
  title?: string
  width?: number
  height?: number
  /** No title bar or border: the app draws its own window */
  frameless?: boolean
  /** Runs on the main thread with the live kernel instead of in a sandbox. Honoured only for a root-owned package. */
  privileged?: boolean
  /** Origins the app may reach over the network. Honoured only for a root-owned package, like `privileged`. */
  network?: string[]
}

const origins = (value: unknown) => Array.isArray(value)
  ? value.filter((host): host is string => typeof host === 'string' && /^https?:\/\/(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i.test(host))
  : undefined

const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

/**
 * Reads the manifest of the package an app was installed from: the file is a symlink into the package, whose
 * package.json is in its directory or above it. A file that is not in a package, or a package that says nothing, has no
 * manifest, and its app is sandboxed. `privileged` counts only when root owns the package.json and no one else can write it.
 */
export async function readManifest(kernel: Pick<Kernel, 'filesystem'>, file: string): Promise<AppManifest> {
  const fs = kernel.filesystem.fs
  const describe = (app: Record<string, unknown>, info: { uid: number, mode: number }): AppManifest => {
    const trusted = info.uid === 0 && (info.mode & 0o022) === 0
    return {
      title: typeof app['title'] === 'string' ? app['title'] : undefined,
      width: finite(app['width']),
      height: finite(app['height']),
      frameless: app['frameless'] === true,
      privileged: app['privileged'] === true && trusted,
      network: trusted ? origins((app['permissions'] as { network?: unknown } | undefined)?.network) : undefined
    }
  }
  const target = await fs.readlink(file).then(link => path.resolve(path.dirname(file), String(link)), () => file)
  for (let dir = path.dirname(target), depth = 0; depth < 4; dir = path.dirname(dir), depth++) {
    const manifest = path.join(dir, 'package.json')
    let raw: string
    let info
    try { [info, raw] = [await fs.stat(manifest), await fs.readFile(manifest, 'utf-8')] } catch { if (dir === '/') break; continue }
    let app: Record<string, unknown> | undefined
    try { app = (JSON.parse(raw) as { ecmaos?: { app?: Record<string, unknown> } }).ecmaos?.app } catch { return {} }
    if (!app || typeof app !== 'object') return {}
    return describe(app, info)
  }
  // An app the boot catalog put in /bin (the desktop) has no package beside it: boot wrote what its package.json says
  // to a file of its own, which counts on the same terms (root's, and no one else can write it)
  const sidecar = path.join(APP_MANIFESTS_DIRECTORY, `${path.basename(file)}.json`)
  try {
    const [info, raw] = [await fs.stat(sidecar), await fs.readFile(sidecar, 'utf-8')]
    const app = JSON.parse(raw) as unknown
    if (app && typeof app === 'object') return describe(app as Record<string, unknown>, info)
  } catch { /* none */ }
  return {}
}

/**
 * Starts a sandboxed app in a window: the app's `display(sdk)` runs in a frame with no authority of its own, and
 * everything it does goes through `serveApp` as the process that started it.
 */
export async function launchSandboxed(kernel: Kernel, proc: Process, params: Record<string, unknown>, shell: { cwd?: string, envObject?: Record<string, string> } | undefined, manifest: AppManifest): Promise<ServedApp> {
  const file = String(params['file'])
  const args = Array.isArray(params['args']) ? params['args'].map(String) : []
  const command = typeof params['command'] === 'string' && params['command'] ? params['command'] : path.basename(file)
  const source = await kernel.filesystem.fs.readFile(file, 'utf-8')
  const { uid, gid, euid, egid } = proc.context.credentials
  const launch: AppLaunch = {
    source, command, args,
    cwd: shell?.cwd ?? proc.context.pwd ?? '/',
    env: shell?.envObject ?? {},
    pid: proc.pid, uid: euid ?? uid, gid: egid ?? gid,
    network: manifest.network
  }
  const win = kernel.windows.create({
    title: manifest.title ?? command,
    width: manifest.width ?? 900,
    height: manifest.height ?? 600,
    frameless: manifest.frameless,
    owner: { pid: proc.pid, uid: launch.uid, gid: launch.gid }
  })
  const served = serveApp(kernel, proc, win, launch)
  win.setContent({ app: launch })
  return served
}
