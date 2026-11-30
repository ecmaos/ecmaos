import path from 'path'

import type { Process } from '@zenfs/linux'

import type { ProcessEntryParams, Shell } from '@ecmaos/types'

import type { Kernel } from '#kernel.ts'

import { launchSandboxed, readManifest } from '#lib/app-host.ts'

import type { Presented } from './index.ts'

/**
 * The shell a DOM app acts through: the user's own. Where programs run as their user, a process of its own (a `su`, a
 * login's child) has no shell registered, and the kernel's shell is root's: a window opened there would run its
 * commands as root. So it gets a shell for the process's user.
 */
export function appShell(kernel: Pick<Kernel, 'programsRunAsUser' | 'shell' | 'shellAsProcess'>, proc: Pick<Process, 'context' | 'env'>, shell?: Shell): Shell {
  const { euid } = proc.context.credentials
  const asRoot = !kernel.programsRunAsUser || euid === 0
  if (shell && (asRoot || shell.credentials.euid === euid)) return shell
  return asRoot ? kernel.shell : kernel.shellAsProcess(proc)
}

/**
 * The main-thread half of a DOM app (a `#!/bin/app` file: webamp, the Monaco `code` editor, and
 * anything else that builds real DOM). The real process is `/bin/app`, a worker with a pid, signals and an
 * exit code; the app's own `main(params)` still needs `document`, so it runs here, on the main thread,
 * with the live `kernel`/`shell`/`terminal` it was written against - the ABI DOM apps already have.
 *
 * The process lives as long as `main` does and exits with its number. A
 * main-thread `main` cannot be interrupted from outside, so `^C` ends the process but the app's own
 * windows stay until it (or the user) closes them.
 */
export async function presentApp(kernel: Kernel, proc: Process, params: Record<string, unknown>, shell?: Shell): Promise<Presented> {
  const file = String(params['file'])
  const args = (params['args'] ?? []) as string[]
  const command = String(params['command'] ?? path.basename(file))

  // An app is sandboxed unless its package says it is privileged. `main` of a privileged one gets the live kernel, so
  // it is code the system's owner vouches for: a file only root can write (an installed package, which `install`
  // makes root's), not one a user made. The check is here, on the main thread, so that a program calling
  // `window_present` itself cannot go round `/bin/app`.
  const manifest = await readManifest(kernel, file)
  if (!manifest.privileged) {
    const served = await launchSandboxed(kernel, proc, params, shell, manifest)
    return { closed: served.closed, dispose: served.dispose }
  }
  const info = await kernel.filesystem.fs.stat(file)
  if (info.uid !== 0 || (info.mode & 0o022) !== 0) throw new Error(`${file} is not run as an app: it must belong to root and be writable by no one else`)

  const contents = await kernel.filesystem.fs.readFile(file, 'utf-8')
  // Installed apps are symlinks into their package (imports resolve relative to it); a plain file is its own base
  const binLink = await kernel.filesystem.fs.readlink(file).catch(() => file)
  const source = await kernel.replaceImports(contents, path.dirname(binLink))

  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  let main: (params: ProcessEntryParams) => unknown
  try {
    const module = await import(/* @vite-ignore */ url)
    main = module?.main || module?.default
    if (typeof main !== 'function') throw new Error('No main function found in module')
  } finally {
    URL.revokeObjectURL(url)
  }

  const owner = appShell(kernel, proc, shell)

  // Apps written for the `executeApp` ABI call `instance.open/exit/keepAlive` directly. `exit` and `keepAlive` decide
  // whether the process ends when `main` returns or stays alive until the app calls `exit`; this shim ties them to
  // the `closed` promise `window_present` awaits.
  let resolveClosed!: (code: number) => void
  let rejectClosed!: (error: unknown) => void
  const closed = new Promise<number>((resolve, reject) => { resolveClosed = resolve; rejectClosed = reject })
  let keptAlive = false
  let onDispose: (() => void) | undefined
  const instance = {
    open: (path: string, flags: string = 'r') => kernel.filesystem.fs.open(path, flags),
    exit: (code: number = 0) => resolveClosed(code),
    keepAlive: () => { keptAlive = true },
    onDispose: (callback: () => void) => { onDispose = callback }
  }

  const entryParams = {
    args,
    command,
    cwd: owner.cwd,
    uid: owner.credentials.uid,
    gid: owner.credentials.gid,
    pid: proc.pid,
    instance,
    kernel,
    shell: owner,
    terminal: kernel.terminal,
    stdin: kernel.terminal.stdin,
    stdout: kernel.terminal.stdout,
    stderr: kernel.terminal.stderr
  } as unknown as ProcessEntryParams

  Promise.resolve(main(entryParams))
    .then(code => { if (!keptAlive) resolveClosed(typeof code === 'number' ? code : 0) })
    .catch(rejectClosed)

  return { closed, dispose: () => onDispose?.() }
}
