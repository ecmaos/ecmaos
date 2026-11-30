import type { DesktopEntry } from './desktop-entry.js'

/**
 * The start menu's groups, in the order they are shown. Each takes the freedesktop categories
 * (https://specifications.freedesktop.org/menu-spec/latest/category-registry.html) listed; an entry goes in the first
 * group, in this order, that has one of its categories, and in `Other` when none does.
 */
export const MenuGroups: Array<{ name: string, categories: string[] }> = [
  { name: 'Accessories', categories: ['Utility', 'TextEditor', 'Calculator', 'Accessibility'] },
  { name: 'Development', categories: ['Development', 'IDE', 'Database'] },
  { name: 'Games', categories: ['Game'] },
  { name: 'Graphics', categories: ['Graphics'] },
  { name: 'Internet', categories: ['Network'] },
  { name: 'Multimedia', categories: ['AudioVideo', 'Audio', 'Video'] },
  { name: 'System', categories: ['System', 'Settings', 'Monitor', 'TerminalEmulator'] }
]

export const OtherGroup = 'Other'

/** The name of the group an entry is shown under */
export function groupOf(entry: Pick<DesktopEntry, 'categories'>): string {
  // Games and Graphics come before the broad Utility, so a paint program that is also a Utility is under Graphics
  const priority = ['Game', 'Graphics', 'Development', 'Network', 'AudioVideo', 'Audio', 'Video', 'System', 'Settings', 'Monitor', 'TerminalEmulator', 'Utility', 'TextEditor', 'Calculator', 'Accessibility', 'IDE', 'Database']
  const found = priority.find(category => entry.categories.includes(category))
  return MenuGroups.find(group => found && group.categories.includes(found))?.name ?? OtherGroup
}

/** Entries by group, in the order of {@link MenuGroups} with `Other` last, each group's entries by name; empty groups are left out */
export function groupEntries<T extends Pick<DesktopEntry, 'name' | 'categories'>>(entries: T[]): Array<{ name: string, entries: T[] }> {
  const groups = new Map<string, T[]>()
  for (const entry of entries) {
    const name = groupOf(entry)
    groups.set(name, [...(groups.get(name) ?? []), entry])
  }
  return [...MenuGroups.map(group => group.name), OtherGroup]
    .filter(name => groups.has(name))
    .map(name => ({ name, entries: groups.get(name)!.sort((a, b) => a.name.localeCompare(b.name)) }))
}

/** Whether an entry matches what was typed in the menu's search box: every word is in its name, comment or id */
export function matchesQuery(entry: Pick<DesktopEntry, 'id' | 'name' | 'comment'>, query: string): boolean {
  const haystack = `${entry.name} ${entry.comment ?? ''} ${entry.id}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word))
}
