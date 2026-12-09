import '../../vitest.tmpdir.mts'

import i18nextLoader from 'vite-plugin-i18next-loader'
import path from 'path'
import { configDefaults, defineConfig, ViteUserConfig } from 'vitest/config'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import dts from 'vite-plugin-dts'
import { playwright } from '@vitest/browser-playwright'
import type { ViteDevServer } from 'vite'

import { devApps } from './vite-plugin-dev-apps.ts'
import { buildId, buildInfo } from './vite-plugin-build-info.ts'
import { codenameIn } from './src/tree/lib/codename.ts'
import { binCommands, binKernelCommands, binPrograms, binNode, binNodeBuiltins, binPilotPwd, binPilotWindow, binWali } from './vite-plugin-bin-node.ts'

import pkg from './package.json' with { type: 'json' }
import codenames from './codenames.json' with { type: 'json' }

const xterm = pkg.dependencies['@xterm/xterm']
const build = buildId()
const xtermVersion = xterm.replace('^', '').replace('~', '')
const zenfs = pkg.dependencies['@zenfs/core']
const zenfsVersion = zenfs.replace('^', '').replace('~', '')
const zenfsLinuxVersion = pkg.dependencies['@zenfs/linux'].replace('^', '').replace('~', '')

const gzipFixPlugin = () => {
  const fixHeader = (server: ViteDevServer) => {
    server.middlewares.use((req, res, next) => {
      if (req.url?.includes(".gz")) {
        res.setHeader("Content-Type", "application/x-gzip")
        // `res.removeHeader("Content-Encoding")` does not work
        res.setHeader("Content-Encoding", "invalid-value")
      }
      
      if (req.url?.includes('.wasm')) {
        res.setHeader("Content-Type", "application/wasm")
      }

      next()
    })
  }

  return {
    name: "gzip-fix-plugin",
    configureServer: fixHeader,
    configurePreviewServer: fixHeader
  }
}

const jcoBrowserFixPlugin = () => {
  return {
    name: 'jco-browser-fix',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (id.includes('js-component-bindgen-component.js')) {
        let modified = code

        // Fix base64Compile to always use browser path (atob instead of Buffer)
        // The Buffer polyfill causes issues with WebAssembly.compile
        modified = modified.replace(
          /const\s+base64Compile\s*=\s*str\s*=>\s*WebAssembly\.compile\(\s*typeof\s+Buffer\s*!==\s*['"]undefined['"]\s*\?\s*Buffer\.from\(str,\s*['"]base64['"]\)\s*:\s*Uint8Array\.from\(atob\(str\),\s*b\s*=>\s*b\.charCodeAt\(0\)\)\s*\);?/g,
          `const base64Compile = str => WebAssembly.compile(Uint8Array.from(atob(str), b => b.charCodeAt(0)));`
        )
        
        // Fix fetchCompile - async function returns Promise without await, causing Promise<Promise<Module>>
        modified = modified.replace(
          /return\s+fetch\(url\)\.then\(WebAssembly\.compileStreaming\);/g,
          `return await fetch(url).then(WebAssembly.compileStreaming);`
        )

        // Fix instantiateCore to return { exports } instead of Instance, and handle Promise sources
        const instantiateCorePattern = /const\s+instantiateCore\s*=\s*WebAssembly\.instantiate;?/g
        if (instantiateCorePattern.test(code)) {
          modified = modified.replace(
            instantiateCorePattern,
            `const _originalInstantiateCore = WebAssembly.instantiate;
const instantiateCore = (source, imports) => {
  const sourceHasThen = source && typeof source.then === 'function';
  const sourceTypeName = source?.constructor?.name;
  const isLikelyPromise = sourceTypeName === 'Promise' || sourceHasThen;
  const sourceIsModule = source instanceof WebAssembly.Module;
  
  // If source is a Promise (e.g., from fetchCompile), await it first
  if (isLikelyPromise && !sourceIsModule) {
    return source.then(resolvedSource => {
      return _originalInstantiateCore(resolvedSource, imports).then(result => {
        const exportsValue = result instanceof WebAssembly.Instance ? result.exports : (result?.instance?.exports || result?.exports);
        return { exports: exportsValue };
      });
    });
  }
  
  // If source is not a Promise, proceed normally
  return _originalInstantiateCore(source, imports).then(result => {
    const exportsValue = result instanceof WebAssembly.Instance ? result.exports : (result?.instance?.exports || result?.exports);
    return { exports: exportsValue };
  });
};`
          )
        }

        // The runner waits on what the init generator yields only when it is `instanceof Promise`; zone.js (OpenTelemetry's
        // context manager) replaces the global Promise, the browser's promises are not instances of it, and jco never
        // loaded. Any thenable is waited on instead.
        modified = modified.replace(/while \(!\(value instanceof Promise\) && !done\);/g, `while (!(value && typeof value.then === 'function') && !done);`)

        if (modified !== code) {
          return { code: modified, map: null }
        }
      }
      return null
    }
  }
}

export default defineConfig({
  envPrefix: 'ECMAOS_',
  // Tests boot against the kernel's built-in defaults, never the developer's (or CI's) `.env`:
  // Vite 8's unbundled path exposes `.env` values to `import.meta.env` under vitest, which would
  // make every boot fetch initfs from the network.
  envDir: process.env['VITEST'] ? false : undefined,
  plugins: [
    buildInfo(pkg.version, build),
    binNode(),
    binNodeBuiltins(),
    binWali(),
    binPilotPwd(),
    binPilotWindow(),
    binCommands(),
    binKernelCommands(),
    binPrograms(),
    devApps(),
    gzipFixPlugin(),
    jcoBrowserFixPlugin(),
    nodePolyfills({
      protocolImports: true,
      // Under vitest the code runs on real Node: injecting the browser `process` shim there would
      // shadow Node's own (tests reach `process.getBuiltinModule` for real fs/http fixtures).
      globals: { Buffer: true, global: true, process: !process.env['VITEST'] },
      include: [
        'assert', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto',
        'events', 'fs', 'http', 'http2', 'https', 'os', 'path', 'punycode', 'querystring',
        'stream', 'string_decoder', 'timers', 'timers/promises', 'tty', 'url', 'util', 'vm', 'zlib'
      ]
    }),
    i18nextLoader({ namespaceResolution: 'basename', paths: ['locales'] }),
    dts({ exclude: ['src/ui.ts'] })
  ] as ViteUserConfig['plugins'],
  define: {
    // a regular expression: the corpus suites run only the commands it matches (see `pnpm test:changed`)
    __CORPUS_FILTER__: JSON.stringify(process.env['CORPUS_FILTER'] ?? ''),
    'import.meta.env.NAME': JSON.stringify(pkg.name),
    'import.meta.env.VERSION': JSON.stringify(pkg.version),
    'import.meta.env.BUILD_ID': JSON.stringify(build),
    'import.meta.env.CODENAME': JSON.stringify(codenameIn(codenames.names, pkg.version)),
    'import.meta.env.BUGS_URL': JSON.stringify(pkg.bugs?.url),
    'import.meta.env.XTERM_VERSION': JSON.stringify(xtermVersion),
    'import.meta.env.ZENFS_VERSION': JSON.stringify(zenfsVersion),
    'import.meta.env.ZENFS_LINUX_VERSION': JSON.stringify(zenfsLinuxVersion),
    'import.meta.env.DESCRIPTION': JSON.stringify(pkg.description),
    'import.meta.env.HOMEPAGE': JSON.stringify(pkg.homepage),
    'import.meta.env.REPOSITORY': JSON.stringify(pkg.repository),
    'import.meta.env.AUTHOR': JSON.stringify(pkg.author),
    'import.meta.env.KNOWN_ISSUES': JSON.stringify(pkg.knownIssues)
  },
  resolve: {
    alias: {
      '@zenfs/core-dev': path.resolve(process.env['HOME'] || process.env['USERPROFILE'] || import.meta.dirname, 'code/zenfs-core/dist'),
      // Ensure buffer shim resolves correctly (both singular and plural for compatibility)
      'vite-plugin-node-polyfills/shim/buffer': 'vite-plugin-node-polyfills/shims/buffer',
      'vite-plugin-node-polyfills/shim/global': 'vite-plugin-node-polyfills/shims/global',
      'vite-plugin-node-polyfills/shim/process': 'vite-plugin-node-polyfills/shims/process',
      // Stub node:fs/promises for browser builds (jco library tries to import it)
      'node:fs/promises': path.resolve(import.meta.dirname, 'src/stubs/node-fs-promises.ts'),
      // preview2-shim's `node` build is WASI on the host's own filesystem and stdio; a kernel module (`*.ko.wasm`,
      // `lib/wasm-module.ts`) is a guest of the kernel, so the tests on Node get the browser build the site has (the Node
      // host aliases it the same way)
      ...Object.fromEntries(['cli', 'clocks', 'filesystem', 'io', 'random', 'sockets'].map(name => [
        `@bytecodealliance/preview2-shim/${name}`,
        path.join(import.meta.dirname, `node_modules/@bytecodealliance/preview2-shim/dist/browser/${name}.js`)
      ]))
    },
    dedupe: ['vite-plugin-node-polyfills']
  },
  optimizeDeps: {
    include: ['vite-plugin-node-polyfills/shims/buffer', 'vite-plugin-node-polyfills/shims/global', 'vite-plugin-node-polyfills/shims/process'],
    exclude: ['@wasmer/sdk', '@bytecodealliance/jco']
  },
  server: {
    allowedHosts: [
      '127.0.0.1',
      'localhost',
      'ecmaos.local',
      '.ngrok-free.app',
      '.share.zrok.io'
    ],
    port: Number(process.env['ECMAOS_PORT']) || 30443,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    },
    watch: {
      ignored: ['**/node_modules/**', '**/dist/**', '**/docs/**', '**/wasm/**']
    }
  },
  css: {
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler'
      }
    }
  },
  esbuild: {
    minifyIdentifiers: false,
    keepNames: true
  },
  build: {
    sourcemap: true,
    minify: false,
    manifest: true,
    target: ['es2020'],
    lib: {
      entry: ['src/ui.ts', 'src/tree/kernel.ts'],
      formats: ['es'],
      name: 'ecmaos',
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    // `*.slow.test.ts` (Vim, which each test starts anew) is a run of its own: `pnpm test:slow`. `*.corpus.test.ts` are the
    // suites that run hundreds of commands against what the real tools printed; they are left out of a plain `pnpm test`
    // and run by `pnpm test:full`, `pnpm test:corpus` and `pnpm test:changed`.
    exclude: [
      ...configDefaults.exclude,
      ...(process.env['SLOW'] ? [] : ['**/*.slow.test.ts']),
      ...(process.env['CORPUS'] ? [] : ['**/*.corpus.test.ts'])
    ],
    // Each test file boots a kernel and spawns a worker per program, so a run is CPU-bound. One fork per core made
    // full runs fail on timing-sensitive tests; 4 forks is stable and no slower.
    maxWorkers: 4,
    // A file's beforeAll boots a kernel: a second or two alone, but past vitest's 10s default now and then in a full run
    // (text-commands-batch2 and quota did); most files gave their own 30s or more already
    hookTimeout: 60_000,
    // The 5s default is enough alone, but a shared runner running the whole suite took longer than that for the first install
    // (key generation and signing) and for lsusb; a timeout inside install-engine left the registry's keys behind and failed
    // the five tests after it, so one slow test reported as six failures
    testTimeout: process.env['CI'] ? 30_000 : 5_000,
    // A runner with 4 cores shared by 4 workers now and then starves one test (a program that starts in 3 s alone takes 30 s);
    // a second try tells that from a test that is wrong, and a test that fails twice still fails the run
    retry: process.env['CI'] ? 1 : 0,
    deps: {
      optimizer: {
        client: {
          include: ['vitest-canvas-mock', '@ecmaos/coreutils']
        }
      }
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html', 'json-summary', 'json'],
    },
    browser: {
      enabled: false,
      provider: playwright({ launchOptions: { devtools: true } }),
      instances: [{ browser: 'chromium' }]
    },
    environmentOptions: {
      jsdom: {
        resources: 'usable'
      }
    },
    execArgv: ['--no-warnings=ExperimentalWarning']
  }
})
