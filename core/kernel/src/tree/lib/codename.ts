/** The codename of a version, from the `names` of `codenames.json` (one per minor: `1.1.3` is `1.1`'s), or an empty string */
export function codenameIn(names: Record<string, string>, version: string): string {
  const [major, minor] = version.split('.')
  return names[`${major}.${minor}`] ?? ''
}
