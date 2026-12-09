/**
 * `/etc/os-release`: what the system says it is, in the format `os-release(5)` describes (`KEY=value` lines, a value quoted
 * when it has a space). `lsb_release`, `fastfetch` and `hostnamectl` read it. `codename` is the release's wind
 * (`codenames.json`), shown capitalized beside the version and as a lowercase `VERSION_CODENAME`, as Debian does.
 */

export interface OsReleaseInfo {
  version: string
  /** The release's codename; none for a version `codenames.json` does not name */
  codename?: string
  /** The commit the build was made from */
  buildId?: string
  homepage?: string
  /** Where to report a bug */
  bugs?: string
  /** Where to ask for help */
  support?: string
}

/** `bora` as shown to a person: `Bora` */
export const codenameTitle = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

export function osRelease(info: OsReleaseInfo): string {
  const { version, codename } = info
  const shown = codename ? `${version} (${codenameTitle(codename)})` : version
  return [
    'NAME="ecmaOS"',
    `VERSION="${shown}"`,
    'ID=ecmaos',
    `VERSION_ID="${version}"`,
    codename ? `VERSION_CODENAME=${codename}` : '',
    `PRETTY_NAME="ecmaOS ${shown}"`,
    // green, the colour of the boot banner
    'ANSI_COLOR="0;32"',
    info.homepage ? `HOME_URL="${info.homepage}"` : '',
    info.support ? `SUPPORT_URL="${info.support}"` : '',
    info.bugs ? `BUG_REPORT_URL="${info.bugs}"` : '',
    info.buildId ? `BUILD_ID="${info.buildId}"` : ''
  ].filter(Boolean).join('\n') + '\n'
}
