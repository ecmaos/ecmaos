import type { WindowInfo } from '@ecmaos/types'

/** The windows an overview shows, by workspace: a workspace with none is left out, the windows keep the order of the list (bottom to top, so the last is the one in front) */
export function overviewGroups(windows: Array<Pick<WindowInfo, 'id' | 'title' | 'workspace' | 'modal' | 'state' | 'focused'>>): Array<{ workspace: number, windows: typeof windows }> {
  const groups = new Map<number, typeof windows>()
  for (const info of windows) {
    if (info.modal) continue
    groups.set(info.workspace, [...(groups.get(info.workspace) ?? []), info])
  }
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([workspace, list]) => ({ workspace, windows: list }))
}
