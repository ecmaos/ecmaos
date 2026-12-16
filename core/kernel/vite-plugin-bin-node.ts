/**
 * Bundles `src/bin/node.mjs` (the `/bin/node` interpreter, which must have no imports) into a virtual module
 * `virtual:bin-node` exporting its source as a string. Runs at dev, build and test time.
 */

import { build } from 'esbuild'
import type { Plugin } from 'vite'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

// @ts-expect-error - a script, not a module with types
import { versionOf } from '../../utils/apps-packages.mjs'

function binWorkerPlugin(name: string, entryPoint: string): Plugin {
  const virtualModuleId = `virtual:bin-${name}`
  const resolvedVirtualModuleId = '\0' + virtualModuleId
  let cached: string | undefined

  return {
    name: `ecmaos:bin-${name}`,
    resolveId(id) {
      if (id === virtualModuleId) return resolvedVirtualModuleId
    },
    async load(id) {
      if (id !== resolvedVirtualModuleId) return

      if (!cached) {
        const result = await build({
          entryPoints: [entryPoint],
          bundle: true,
          format: 'esm',
          platform: 'browser',
          write: false,
          absWorkingDir: import.meta.dirname
        })

        const output = result.outputFiles[0]
        if (!output) throw new Error(`bin-${name}: esbuild produced no output`)
        cached = output.text
      }

      return `export default ${JSON.stringify(cached)}`
    }
  }
}

/**
 * Bundles the Node built-in modules and the ES module converter (`src/bin/node-builtins/`) into the virtual module
 * `virtual:bin-node-builtins`: `{ [path under /usr/lib/node]: source }`. Each is one self-contained CommonJS file (the
 * polyfill packages they are made from bundled in); a reference to another `node:` module is left for the loader to
 * resolve, so `fs` and `stream` share one `EventEmitter`. The kernel writes them at boot (`installNodeBuiltins`).
 */
const NODE_MODULES = [
  'assert', 'assert/strict', 'async_hooks', 'buffer', 'child_process', 'cluster', 'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain',
  'events', 'fs', 'fs/promises', 'http', 'http2', 'https', 'inspector', 'module', 'net', 'os', 'path', 'path/posix', 'path/win32', 'perf_hooks', 'process',
  'punycode', 'querystring', 'readline', 'readline/promises', 'repl', 'stream', 'stream/promises', 'string_decoder', 'timers', 'timers/promises', 'tls',
  'tty', 'url', 'util', 'util/types', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib'
]

/** `@polyfill/NAME` to the npm package that stands in for Node's NAME (a bare `NAME` would be the module itself) */
function polyfills(): Record<string, string> {
  const require = createRequire(path.join(import.meta.dirname, 'package.json'))
  const aliases = Object.fromEntries(['assert', 'buffer', 'events', 'string_decoder', 'url', 'util'].map(name => [`@polyfill/${name}`, require.resolve(`${name}/`)]))
  Object.assign(aliases, {
    '@polyfill/crypto-browserify': require.resolve('crypto-browserify'),
    '@polyfill/zlib': require.resolve('browserify-zlib'),
    '@polyfill/http': require.resolve('stream-http'),
    '@polyfill/https': require.resolve('https-browserify')
  })
  // `punycode` is not the kernel's own dependency: it is the `url` package's
  aliases['@polyfill/punycode'] = createRequire(require.resolve('url/')).resolve('punycode/')
  return aliases
}

export function binNodeBuiltins(): Plugin {
  const virtualModuleId = 'virtual:bin-node-builtins'
  const resolvedVirtualModuleId = '\0' + virtualModuleId
  const root = path.join(import.meta.dirname, 'src', 'bin', 'node-builtins')
  let cached: Record<string, string> | undefined

  const entries = (directory = ''): string[] => readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry => {
    const relative = path.join(directory, entry.name)
    return entry.isDirectory() ? entries(relative) : /\.(cjs|mjs)$/.test(entry.name) ? [relative] : []
  })

  return {
    name: 'ecmaos:bin-node-builtins',
    resolveId(id) {
      if (id === virtualModuleId) return resolvedVirtualModuleId
    },
    async load(id) {
      if (id !== resolvedVirtualModuleId) return
      if (!cached) {
        const built: Record<string, string> = {}
        for (const entry of entries()) {
          const result = await build({
            entryPoints: [path.join(root, entry)],
            bundle: true,
            format: 'cjs',
            platform: 'browser',
            mainFields: ['browser', 'main', 'module'],
            // a reference to a Node module is the loader's to resolve at run time (so every built-in shares one `Buffer`
            // and one `EventEmitter`); the shims reach the polyfill packages as `@polyfill/NAME`, which is bundled
            external: ['node:*', ...NODE_MODULES],
            alias: polyfills(),
            target: 'es2022',
            write: false,
            absWorkingDir: import.meta.dirname
          })
          const output = result.outputFiles[0]
          if (!output) throw new Error(`bin-node-builtins: esbuild produced no output for ${entry}`)
          built[entry.replace(/\.mjs$/, '.cjs').split(path.sep).join('/')] = output.text
        }
        // one stamp for the lot, so a boot compares one file, not thirty
        const hash = createHash('sha256')
        for (const name of Object.keys(built).sort()) hash.update(name).update(built[name]!)
        built['.stamp'] = hash.digest('hex')
        cached = built
      }
      return `export default ${JSON.stringify(cached)}`
    }
  }
}

export function binNode(): Plugin {
  return binWorkerPlugin('node', 'src/bin/node.mjs')
}

/**
 * Bundles `src/bin/wali.mjs` - ecmaOS's `/bin/wali` interpreter for WALI-format WebAssembly
 * modules - into `virtual:bin-wali`, the same way `binNode` does for `/bin/node`.
 */
export function binWali(): Plugin {
  return binWorkerPlugin('wali', 'src/bin/wali.mjs')
}

/**
 * Bundles `tests/fixtures/pilot/pilot-pwd.mjs` - a syscall-only program proving `execve` plus
 * `Kernel.bridgeStdio` work together - into `virtual:bin-pilot-pwd`, the same way `binNode` does.
 * A test fixture only: tests install it into `/bin` themselves; it never ships in the OS.
 */
export function binPilotPwd(): Plugin {
  return binWorkerPlugin('pilot-pwd', 'tests/fixtures/pilot/pilot-pwd.mjs')
}

/**
 * Bundles `tests/fixtures/pilot/pilot-window.mjs` - a program proving the `window_create`/`window_write`/
 * `window_close` main-thread-syscall bridge works end to end - into `virtual:bin-pilot-window`.
 * A test fixture only, like `binPilotPwd`.
 */
export function binPilotWindow(): Plugin {
  return binWorkerPlugin('pilot-window', 'tests/fixtures/pilot/pilot-window.mjs')
}

/**
 * The coreutils that ship as `execve` programs, from `@ecmaos/coreutils` (`core/utils/src/commands-
 * execve/<name>.mjs`). Keyed by command name (`/bin/<name>`); `@ecmaos/kernel` owns only the bundling mechanism.
 */
export const migratedCommands = [
  'echo', 'basename', 'dirname', 'tr', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'chmod', 'cat',
  'head', 'tail', 'wc', 'nl', 'rev', 'tac', 'uniq', 'cut', 'fold', 'expand', 'unexpand', 'cksum',
  'strings', 'xxd', 'od', 'hash', 'cmp', 'comm', 'column',
  'seq', 'factor', 'rmdir', 'join', 'paste', 'sleep', 'mktemp', 'shuf',
  'split', 'pr', 'tee', 'stat',
  'readlink', 'realpath', 'ln',
  'dd', 'sort', 'find',
  'diff', 'grep', 'sed', 'awk',
  'ls', 'tar',
  'cal', 'date', 'printf', 'which',
  'whoami', 'logname', 'pwd', 'hostname', 'uname', 'nproc', 'uptime', 'motd',
  'fmt', 'crypto', 'curl', 'fetch',
  'id', 'groups',
  'chown',
  'zip', 'unzip', 'git', 'less', 'man',
  'free', 'who', 'last', 'ecmash', 'init', 'getty', 'login', 'env', 'printenv', 'su', 'sudo', 'sudoedit', 'fsck', 'true', 'false', 'test', '[', 'yes', 'xargs', 'timeout', 'nohup', 'watch', 'strace', 'md5sum', 'sha1sum', 'sha256sum', 'sha384sum', 'sha512sum', 'base64', 'expr', 'du', 'egrep', 'fgrep', 'more', 'chgrp', 'gzip', 'gunzip', 'zcat', 'file', 'hexdump', 'getent', 'stty', 'tput', 'visudo', 'dmesg', 'lscpu', 'findmnt', 'mountpoint', 'diff3', 'locate', 'updatedb', 'ssh-keygen', 'mesg', 'nice', 'renice', 'logger', 'lsb_release', 'unshare', 'chroot', 'nsenter', 'fastfetch', 'wall', 'write', 'ss', 'w', 'ip', 'lsblk', 'licenses',
  'crontab', 'at', 'systemd-cat', 'systemctl', 'service', 'journalctl', 'hostnamectl', 'timedatectl', 'localectl', 'locale',
  'truncate', 'sync', 'setsid', 'flock', 'base32', 'numfmt', 'b2sum', 'sha224sum', 'tsort', 'csplit', 'pstree', 'fuser', 'iconv',
  'dos2unix', 'shred', 'fallocate', 'lslocks', 'inotifywait', 'arch', 'users', 'link', 'unlink', 'sum', 'pathchk',
  'wget', 'gpg', 'cowsay', 'script', 'scriptreplay', 'lsattr', 'chattr', 'getfattr', 'setfattr', 'wasm', 'mkfifo', 'mknod',
  'envsubst', 'stdbuf', 'taskset', 'ionice', 'getopt', 'dircolors', 'reset',
  'ifconfig', 'route', 'arp', 'blkid', 'look', 'dc',
  'ncal', 'lastlog', 'finger', 'pinky', 'getfacl', 'setfacl', 'units', 'install'
] as const

/**
 * The kernel commands that ship as `execve` programs. They live in `@ecmaos/kernel` (`src/bin/commands/<name>.mjs`)
 * because they need kernel-only custom syscalls (see `#lib/main-thread-syscalls.ts`).
 */
export const migratedKernelCommands = ['backup', 'restore', 'clear', 'df', 'reboot', 'halt', 'poweroff', 'tty', 'sockets', 'user', 'umount', 'theme', 'crond', 'cron', 'kill', 'killall', 'pgrep', 'pkill', 'useradd', 'userdel', 'usermod', 'chage', 'groupadd', 'groupdel', 'groupmod', 'gpasswd', 'chpasswd', 'history', 'time', 'nc', 'open', 'video', 'play', 'web', 'view', 'mount', 'passkey', 'screensaver-daemon', 'app', 'devcli', 'download', 'load', 'passwd', 'chsh', 'screensaver', 'snake', 'upload', 'pkg', 'connect', 'share', 'attach', 'gateway', 'quota', 'notify-send', 'zenity', 'xclip', 'say', 'top', 'wmctrl', 'fbwin', 'telinit', 'runlevel', 'ipcs', 'ipcrm', 'host', 'nslookup', 'dig', 'ping', 'insmod', 'rmmod', 'modinfo', 'sign-module', 'depmod', 'modprobe', 'apt', 'apt-get', 'apt-cache', 'dpkg', 'pacman', 'rpm', 'dnf', 'yum', 'npm', 'npx', 'yarn', 'pnpm', 'command-not-found', 'profile', 'software'] as const

/** Resolves once: the real, on-disk directory `@ecmaos/coreutils`'s `commands-execve/` sources live in. */
function coreutilsExecveDir(): string {
  const require = createRequire(import.meta.url)
  // Resolves the package root through its `package.json`, which works for a workspace symlink and an installed
  // dependency alike.
  const pkgJsonPath = require.resolve('@ecmaos/coreutils/package.json')
  return path.join(path.dirname(pkgJsonPath), 'src', 'commands-execve')
}

/**
 * Bundles every migrated coreutil's real program (`@ecmaos/coreutils`'s `commands-execve/<name>.mjs`)
 * into one virtual module, `virtual:bin-commands`, exporting `{ [name]: string }`, so
 * `Kernel.registerCommands` can look a name up directly.
 */
export function binCommands(): Plugin {
  const virtualModuleId = 'virtual:bin-commands'
  const resolvedVirtualModuleId = '\0' + virtualModuleId
  let cached: string | undefined

  return {
    name: 'ecmaos:bin-commands',
    resolveId(id) {
      if (id === virtualModuleId) return resolvedVirtualModuleId
    },
    async load(id) {
      if (id !== resolvedVirtualModuleId) return

      if (!cached) {
        const execveDir = coreutilsExecveDir()
        const entries: Record<string, string> = {}
        for (const name of migratedCommands) {
          const result = await build({
            entryPoints: [path.join(execveDir, `${name}.mjs`)],
            bundle: true,
            format: 'esm',
            platform: 'browser',
            write: false
          })
          const output = result.outputFiles[0]
          if (!output) throw new Error(`bin-commands: esbuild produced no output for ${name}`)
          entries[name] = output.text
        }
        cached = JSON.stringify(entries)
      }

      return `export default ${cached}`
    }
  }
}

/**
 * Bundles every kernel command (`src/bin/commands/<name>.mjs`) into the virtual module `virtual:bin-kernel-commands`,
 * exporting `{ [name]: string }` like `binCommands()`.
 */
export function binKernelCommands(): Plugin {
  const virtualModuleId = 'virtual:bin-kernel-commands'
  const resolvedVirtualModuleId = '\0' + virtualModuleId
  let cached: string | undefined

  return {
    name: 'ecmaos:bin-kernel-commands',
    resolveId(id) {
      if (id === virtualModuleId) return resolvedVirtualModuleId
    },
    async load(id) {
      if (id !== resolvedVirtualModuleId) return

      if (!cached) {
        const entries: Record<string, string> = {}
        for (const name of migratedKernelCommands) {
          const result = await build({
            entryPoints: [path.join(import.meta.dirname, 'src', 'bin', 'commands', `${name}.mjs`)],
            bundle: true,
            format: 'esm',
            platform: 'browser',
            write: false,
            absWorkingDir: import.meta.dirname
          })
          const output = result.outputFiles[0]
          if (!output) throw new Error(`bin-kernel-commands: esbuild produced no output for ${name}`)
          entries[name] = output.text
        }
        cached = JSON.stringify(entries)
      }

      return `export default ${cached}`
    }
  }
}

/**
 * The packages that ship prebuilt WebAssembly programs, each with a `programs/manifest.json`. `path` is where the
 * site serves them (`/programs/<path>/<file>`). The copyleft package is left out when not installed or when
 * `ECMAOS_COPYLEFT` is `0`, `false`, `off` or `no`.
 */
const PROGRAM_PACKAGES = [
  { name: '@ecmaos/coreutils', path: 'coreutils', optional: false },
  { name: '@ecmaos/coreutils-copyleft', path: 'coreutils-copyleft', optional: true }
]

export interface ProgramPackageManifest {
  name: string
  path: string
  dir: string
  programs: Record<string, { file: string, size: number, sha256: string, version: string, license: string, description: string, runtime?: { file: string, size: number, sha256: string }, sources?: { archive: string }[], package?: string, aliasOf?: string, app?: Record<string, unknown> }>
  /** The programs left out because they are npm packages now, by package */
  moved: Record<string, string>
}

/**
 * Workspace apps the catalog carries so a fresh machine has them without `install`: JavaScript built to `dist/index.js`
 * (the desktop), one catalog program per `bin`. The first bin is the program the app's npm package is; the others are
 * the same file under another name and are not recorded as packages of their own. An app that is not built is left out.
 */
const WORKSPACE_APPS = ['desktop', 'news']

function readWorkspaceApps(): ProgramPackageManifest[] {
  const found: ProgramPackageManifest[] = []
  for (const app of WORKSPACE_APPS) {
    const root = path.resolve(import.meta.dirname, '../../apps', app)
    const bundle = path.join(root, 'dist/index.js')
    if (!existsSync(bundle)) continue
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string, license?: string, description?: string, bin?: Record<string, string>, ecmaos?: { app?: Record<string, unknown> } }
    const bytes = readFileSync(bundle)
    // `ecmaos.app` is what a package's `package.json` says about its app (privileged, window size); a program in /bin has no package beside it
    const appManifest = pkg.ecmaos?.app
    const entry = { file: 'index.js', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), version: pkg.version, license: pkg.license ?? 'MIT OR Apache-2.0', description: pkg.description ?? '', ...(appManifest ? { app: appManifest } : {}) }
    const bins = Object.keys(pkg.bin ?? {})
    // the program named for the app is the one its package is; the other bins are the same file
    const first = bins.includes(app) ? app : bins[0]
    const rest = bins.filter(name => name !== first)
    if (!first) continue
    found.push({
      name: `@ecmaos-apps/${app}`, path: app, dir: path.dirname(bundle), moved: {},
      programs: { [first]: entry, ...Object.fromEntries(rest.map(name => [name, { ...entry, aliasOf: first }])) }
    })
  }
  return found
}

/**
 * Reads the manifests of the program packages that this build includes. A program a manifest marks as moved
 * (`"package": "@ecmaos-apps/NAME"`) is an npm package now, so the catalog, and the files the site serves, leave it out.
 */
export function readProgramPackages(): ProgramPackageManifest[] {
  const require = createRequire(import.meta.url)
  const copyleft = !['0', 'false', 'off', 'no'].includes(String(process.env['ECMAOS_COPYLEFT'] ?? '').toLowerCase())
  const found: ProgramPackageManifest[] = []
  for (const entry of PROGRAM_PACKAGES) {
    if (entry.optional && !copyleft) continue
    let dir: string
    try { dir = path.join(path.dirname(require.resolve(`${entry.name}/package.json`)), 'programs') } catch (error) {
      if (entry.optional) continue
      throw error
    }
    const { programs } = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Pick<ProgramPackageManifest, 'programs'>
    const kept = Object.fromEntries(Object.entries(programs).filter(([, program]) => !program.package))
    const moved = Object.fromEntries(Object.entries(programs).filter(([, program]) => program.package).map(([name, program]) => [name, program.package as string]))
    found.push({ name: entry.name, path: entry.path, dir, programs: kept, moved })
  }
  return [...found, ...readWorkspaceApps()]
}

/**
 * The catalog the kernel fetches (`/programs/index.json`): what each package offers, without where it lives on disk.
 */
/**
 * The smallest profile that has each program, from `utils/package-index/groups.json`: a program is in the smallest
 * profile whose groups list it (or lists its group). A program no group names has no entry, and every profile gets it.
 */
export function programTiers(): Record<string, string> {
  let groups: { groups: Record<string, { members: string[] }>, profiles: Record<string, { groups: string[], packages?: string[] }> }
  try { groups = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../utils/package-index/groups.json'), 'utf8')) } catch { return {} }
  const tiers: Record<string, string> = {}
  for (const profile of ['minimal', 'standard', 'developer', 'everything']) {
    const wanted = groups.profiles[profile]
    if (!wanted) continue
    for (const name of [...(wanted.packages ?? []), ...wanted.groups.flatMap(group => groups.groups[group]?.members ?? [])]) tiers[name] ??= profile
  }
  return tiers
}

/** What a program costs to download, gzipped, which is how the site sends it; asked for once per file, as it needs reading it whole */
const wireSizes = new Map<string, number>()
function wireSize(file: string, sha256: string): number | undefined {
  if (!wireSizes.has(sha256)) {
    try { wireSizes.set(sha256, gzipSync(readFileSync(file)).length) } catch { return undefined }
  }
  return wireSizes.get(sha256)
}

/** The start menu entries of the catalog's programs (`utils/package-index/launchers.json`), by program */
function programLaunchers(): Record<string, object> {
  try {
    const all = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../utils/package-index/launchers.json'), 'utf8')) as Record<string, object>
    return Object.fromEntries(Object.entries(all).filter(([name]) => !name.startsWith('_')))
  } catch { return {} }
}

export function programCatalog(packages: ProgramPackageManifest[], launchers: Record<string, object> = programLaunchers()) {
  const tiers = programTiers()
  const groupFile = (() => { try { return JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../utils/package-index/groups.json'), 'utf8')) as { groups: object, profiles: object } } catch { return undefined } })()
  const entry = (dir: string, name: string, { file, size, sha256, version, revision, license, description, runtime, aliasOf, app }: ProgramPackageManifest['programs'][string] & { revision?: number }) => {
    // what the browser downloads: the program gzipped, and its runtime tarball, which is gzip already
    const program = wireSize(path.join(dir, file), sha256)
    const wire = program === undefined ? undefined : program + (runtime?.size ?? 0)
    // a second name for the same file has the first's profile and no package of its own to record
    const tier = tiers[aliasOf ?? name]
    const desktop = launchers[name]
    return { file, size, sha256, version, license, description, ...(aliasOf ? {} : { packageVersion: versionOf({ version, revision }) }), ...(wire === undefined ? {} : { wire }), ...(tier ? { profile: tier } : {}), ...(runtime ? { runtime } : {}), ...(desktop ? { desktop } : {}), ...(app ? { app } : {}) }
  }
  return {
    packages: packages.map(({ name, path: packagePath, dir, programs, moved }) => ({
      name, path: packagePath, programs: Object.fromEntries(Object.entries(programs).map(([program, value]) => [program, entry(dir, program, value)])),
      ...(Object.keys(moved).length ? { moved } : {})
    })),
    ...(groupFile ? { groups: groupFile.groups, profiles: groupFile.profiles } : {})
  }
}

/**
 * Serves the prebuilt WebAssembly programs as files rather than embedding them: from the packages in dev and preview,
 * as `programs/index.json` and `programs/<package>/<file>` in a build. The kernel reads the catalog at boot and
 * writes each program to `/bin` when it differs (`src/tree/lib/programs.ts`). This keeps each binary under its own
 * license and GPL code out of the published package.
 */
export function binPrograms(): Plugin {
  const serve = (server: { middlewares: { use: (handler: (req: any, res: any, next: () => void) => void) => void } }) => {
    server.middlewares.use((req, res, next) => {
      const url = String(req.url ?? '').split('?')[0]
      if (!url.startsWith('/programs/')) return next()
      const packages = readProgramPackages()
      if (url === '/programs/index.json') {
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(JSON.stringify(programCatalog(packages)))
        return
      }
      const [, , pkg, file] = url.split('/')
      const entry = packages.find(candidate => candidate.path === pkg)
      const served = entry && Object.values(entry.programs).flatMap(candidate => [candidate.file, candidate.runtime?.file]).find(candidate => candidate === file)
      if (!entry || !served) { res.statusCode = 404; res.end('Not found'); return }
      res.setHeader('Content-Type', served.endsWith('.wasm') ? 'application/wasm' : served.endsWith('.js') ? 'text/javascript' : 'application/gzip')
      res.end(readFileSync(path.join(entry.dir, served)))
    })
  }

  return {
    name: 'ecmaos:programs',
    configureServer: serve,
    configurePreviewServer: serve,
    generateBundle() {
      const packages = readProgramPackages()
      this.emitFile({ type: 'asset', fileName: 'programs/index.json', source: JSON.stringify(programCatalog(packages)) })
      for (const entry of packages) {
        const emitted = new Set<string>()
        for (const program of Object.values(entry.programs)) {
          if (emitted.has(program.file)) continue
          emitted.add(program.file)
          this.emitFile({ type: 'asset', fileName: `programs/${entry.path}/${program.file}`, source: readFileSync(path.join(entry.dir, program.file)) })
          if (program.runtime) this.emitFile({ type: 'asset', fileName: `programs/${entry.path}/${program.runtime.file}`, source: readFileSync(path.join(entry.dir, program.runtime.file)) })
          // Serving a copyleft binary means offering its source from the same place: the archives it was built from
          // go
          // out at `/sources/`. A build that cannot do that fails, rather than publish a site that breaks the offer.
          for (const source of program.sources ?? []) {
            const archive = path.join(entry.dir, '..', 'sources', source.archive)
            if (!existsSync(archive)) throw new Error(`${entry.name}: ${source.archive} is missing, so the source of ${program.file} cannot be served; run \`node scripts/sources.mjs all\` in the package (its build script does), or build without it with ECMAOS_COPYLEFT=0`)
            this.emitFile({ type: 'asset', fileName: `sources/${source.archive}`, source: readFileSync(archive) })
          }
        }
      }
    }
  }
}
