/** What a build says about itself: the release (`package.json`) and the build, which changes on every deploy. */
export interface BuildInfo {
  version: string
  build: string
}

export type UpdateCheck = { available: false } | ({ available: true } & BuildInfo)

/**
 * Whether the site at `url` (a `version.json` beside it) is a different build from `current`. Any failure, a missing
 * file, a page that is not JSON (a host that answers every address with its home page) or a file that does not say
 * what build it is, means no update: the check must never be the reason something goes wrong.
 */
export async function checkForUpdate(current: BuildInfo, url: string, fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch): Promise<UpdateCheck> {
  try {
    const response = await fetcher(url, { cache: 'no-store' })
    if (!response.ok) return { available: false }
    const found = await response.json() as Partial<BuildInfo> | null
    if (!found || typeof found.build !== 'string' || !found.build || found.build === current.build) return { available: false }
    return { available: true, version: typeof found.version === 'string' ? found.version : '', build: found.build }
  } catch {
    return { available: false }
  }
}

/** The line that says an update is there; a reload loses the programs that are running, never the files. */
export function updateNotice(current: BuildInfo, found: BuildInfo): string {
  const what = found.version && found.version !== current.version ? `ecmaOS ${found.version}` : 'An updated ecmaOS'
  return `${what} is available. Reload the page to use it: programs that are running stop, and your files are kept.`
}
