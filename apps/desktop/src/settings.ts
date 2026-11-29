import { formatHotAction, HotZoneNames, parseHotAction } from './hotzones.js'
import type { HotAction, HotZone } from './hotzones.js'
import { formatChord, parseChord } from './keys.js'

/**
 * The desktop's settings, kept in the user's `~/.config/ecmaos/desktop.json`: the wallpaper, the number of workspaces and
 * the key bindings.
 */

export type Wallpaper =
  | { kind: 'preset', id: string }
  | { kind: 'color', value: string }
  /** A file under the user's configuration directory, copied there when it was chosen */
  | { kind: 'image', file: string }

/**
 * The key bindings, as text (`Alt+Shift+ArrowLeft`, see `keys.ts`). `workspace`, `workspaceMove` and `console` are
 * modifiers only: the key is the digit 1 to 9 (a workspace) or F1 to F8 (a console).
 */
export interface KeyBindings {
  tileLeft: string
  tileRight: string
  tileUp: string
  tileDown: string
  /** Show a workspace */
  workspace: string
  /** Send the focused window to a workspace, and show it */
  workspaceMove: string
  /** Leave the desktop for a console */
  console: string
}

export interface DesktopSettings {
  wallpaper: Wallpaper
  workspaces: number
  keys: KeyBindings
  /** What the pointer at an edge or corner of the screen does; nothing is mapped until the user does it */
  hotZones: Partial<Record<HotZone, HotAction>>
  /** How long the pointer stays in a zone before it acts, in milliseconds */
  hotDelay: number
}

export const DefaultKeys: KeyBindings = {
  tileLeft: 'Alt+Shift+ArrowLeft',
  tileRight: 'Alt+Shift+ArrowRight',
  tileUp: 'Alt+Shift+ArrowUp',
  tileDown: 'Alt+Shift+ArrowDown',
  workspace: 'Alt+Shift',
  workspaceMove: 'Ctrl+Shift',
  console: 'Alt+Shift'
}

/** Bindings that take a key of their own, and those that take a digit; two in a group cannot be the same */
const KeyGroups: Array<Array<keyof KeyBindings>> = [['tileLeft', 'tileRight', 'tileUp', 'tileDown'], ['workspace', 'workspaceMove']]
const ModifierOnly: Array<keyof KeyBindings> = ['workspace', 'workspaceMove', 'console']

const MaxHotDelay = 5000

function parseHotZones(value: unknown): Partial<Record<HotZone, HotAction>> {
  const zones: Partial<Record<HotZone, HotAction>> = {}
  if (typeof value !== 'object' || value === null) return zones
  for (const name of HotZoneNames) {
    const action = parseHotAction((value as Record<string, unknown>)[name])
    if (action) zones[name] = action
  }
  return zones
}

function parseKeys(value: unknown): KeyBindings {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const keys = { ...DefaultKeys }
  for (const name of Object.keys(DefaultKeys) as Array<keyof KeyBindings>) {
    const chord = parseChord(given[name], { modifiersOnly: ModifierOnly.includes(name) })
    if (chord) keys[name] = formatChord(chord)
  }
  // a binding that another one in its group already has is not used: it goes back to its default
  for (const group of KeyGroups) {
    const seen = new Set<string>()
    for (const name of group) {
      if (seen.has(keys[name])) keys[name] = DefaultKeys[name]
      seen.add(keys[name])
    }
  }
  return keys
}


export const Presets: Array<{ id: string, name: string, css: string }> = [
  { id: 'dusk', name: 'Dusk', css: 'radial-gradient(circle at 30% 20%, #2a3b55 0%, #141a26 60%, #0b0e14 100%)' },
  { id: 'ember', name: 'Ember', css: 'radial-gradient(circle at 70% 30%, #5a2a2a 0%, #251417 60%, #0e0809 100%)' },
  { id: 'forest', name: 'Forest', css: 'radial-gradient(circle at 25% 75%, #284a3a 0%, #13241d 60%, #090e0c 100%)' },
  { id: 'slate', name: 'Slate', css: 'linear-gradient(160deg, #3a3f4b 0%, #1d2027 100%)' },
  { id: 'paper', name: 'Paper', css: 'linear-gradient(160deg, #e9e6df 0%, #cfcabe 100%)' }
]

export const DefaultSettings: DesktopSettings = { wallpaper: { kind: 'preset', id: 'dusk' }, workspaces: 4, keys: DefaultKeys, hotZones: {}, hotDelay: 400 }

const MaxWorkspaces = 16
const ColorPattern = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const ImageFilePattern = /^wallpaper\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i

/** Where the settings live for a home directory */
export const settingsPaths = (home: string) => ({
  directory: `${home}/.config/ecmaos`,
  file: `${home}/.config/ecmaos/desktop.json`
})

/** Reads settings text; anything missing or invalid is the default, so a bad file never keeps the desktop from starting */
export function parseSettings(text: string | undefined): DesktopSettings {
  let value: unknown
  try { value = text === undefined ? undefined : JSON.parse(text) } catch { return { ...DefaultSettings } }
  if (typeof value !== 'object' || value === null) return { ...DefaultSettings }
  const { wallpaper, workspaces, keys, hotZones, hotDelay } = value as { wallpaper?: unknown, workspaces?: unknown, keys?: unknown, hotZones?: unknown, hotDelay?: unknown }
  return {
    keys: parseKeys(keys),
    hotZones: parseHotZones(hotZones),
    hotDelay: typeof hotDelay === 'number' && Number.isFinite(hotDelay) ? Math.min(MaxHotDelay, Math.max(0, Math.round(hotDelay))) : DefaultSettings.hotDelay,
    wallpaper: parseWallpaper(wallpaper) ?? DefaultSettings.wallpaper,
    workspaces: typeof workspaces === 'number' && Number.isInteger(workspaces) ? Math.min(MaxWorkspaces, Math.max(1, workspaces)) : DefaultSettings.workspaces
  }
}

function parseWallpaper(value: unknown): Wallpaper | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, id, value: color, file } = value as Record<string, unknown>
  if (kind === 'preset' && typeof id === 'string' && Presets.some(preset => preset.id === id)) return { kind, id }
  if (kind === 'color' && typeof color === 'string' && ColorPattern.test(color)) return { kind, value: color }
  if (kind === 'image' && typeof file === 'string' && ImageFilePattern.test(file)) return { kind, file }
}

export const serializeSettings = (settings: DesktopSettings) => JSON.stringify({
  ...settings,
  hotZones: Object.fromEntries(Object.entries(settings.hotZones).map(([name, action]) => [name, formatHotAction(action)]))
}, null, 2) + '\n'

/** The CSS `background` for a wallpaper; an image needs the URL it was loaded as */
export function wallpaperCss(wallpaper: Wallpaper, imageUrl?: string): string {
  switch (wallpaper.kind) {
    case 'preset': return (Presets.find(preset => preset.id === wallpaper.id) ?? Presets[0]!).css
    case 'color': return wallpaper.value
    case 'image': return imageUrl ? `center / cover no-repeat url("${imageUrl.replace(/["\\\n]/g, '')}")` : Presets[0]!.css
  }
}

/** The file name an image is stored as: `wallpaper` and the extension of the chosen file, when it is a picture type */
export function imageFileName(chosen: string): string | undefined {
  const match = /\.([a-z0-9]+)$/i.exec(chosen)
  const name = match ? `wallpaper.${match[1]!.toLowerCase()}` : undefined
  return name && ImageFilePattern.test(name) ? name : undefined
}
