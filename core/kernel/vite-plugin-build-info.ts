import { execSync } from 'node:child_process'
import type { Plugin } from 'vite'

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
