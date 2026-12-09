import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

import { codenameIn } from './src/tree/lib/codename.ts'

/**
 * Names this build, so that a running page can tell whether the site has been deployed again since it loaded:
 * `ECMAOS_BUILD_ID`, else the commit's short hash, else the time. A version number changes only on a release; this changes
 * on every deploy.
 */
export function buildId(): string {
  const set = process.env['ECMAOS_BUILD_ID']
  if (set) return set
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || Date.now().toString(36)
  } catch {
    return Date.now().toString(36)
  }
}

/** Writes `version.json` (`{ version, build }`) beside the site, which the kernel fetches to see whether it is out of date. */
export function buildInfo(version: string, build: string): Plugin {
  return {
    name: 'ecmaos-build-info',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, build }) + '\n' })
    }
  }
}

/**
 * The release's codename, from `codenames.json`: one name per minor version (`1.1.3` is `1.1`'s), or an empty string for a
 * version that has none. The kernel shows it in `/etc/os-release` (`VERSION_CODENAME`), which `lsb_release -c` prints.
 */
export function codenameOf(version: string): string {
  try {
    const { names } = JSON.parse(readFileSync(fileURLToPath(new URL('./codenames.json', import.meta.url)), 'utf-8')) as { names: Record<string, string> }
    return codenameIn(names, version)
  } catch {
    return ''
  }
}
