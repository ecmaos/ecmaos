/**
 * Hot corners and hot edges: the pointer held at the edge of the screen runs an action. They are off until the user maps
 * one in `desktop.json` (`hotZones`), so no one meets one by accident.
 */

export const HotZoneNames = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const
export type HotZone = typeof HotZoneNames[number]

/** What a zone can do */
export type HotAction =
  | { kind: 'menu' }
  /** Every window, by workspace, to pick one */
  | { kind: 'overview' }
  /** Minimizes the windows on the workspace; the same again brings them back */
  | { kind: 'show-desktop' }
  | { kind: 'next-workspace' }
  | { kind: 'previous-workspace' }
  /** Runs an application of the menu, by the name of its `.desktop` file without the extension */
  | { kind: 'launch', id: string }

const Simple = ['menu', 'overview', 'show-desktop', 'next-workspace', 'previous-workspace'] as const
const LaunchPattern = /^launch:([A-Za-z0-9][A-Za-z0-9._@+-]*)$/

/** Reads an action as the settings spell it (`menu`, `show-desktop`, `launch:doom`); nothing for anything else */
export function parseHotAction(text: unknown): HotAction | undefined {
  if (typeof text !== 'string') return undefined
  const simple = Simple.find(kind => kind === text)
  if (simple) return { kind: simple }
  const launch = LaunchPattern.exec(text)
  return launch ? { kind: 'launch', id: launch[1]! } : undefined
}

export const formatHotAction = (action: HotAction) => action.kind === 'launch' ? `launch:${action.id}` : action.kind

/** How far from the edge the pointer is for an edge zone, and how far along both edges for a corner, in pixels */
export const HotEdge = 2
export const HotCorner = 8

/**
 * The zone the pointer is in, for a screen of `width` by `height`: a corner when it is within {@link HotCorner} of two
 * edges, an edge when it is within {@link HotEdge} of one; outside the screen is none
 */
export function hotZoneAt(x: number, y: number, width: number, height: number): HotZone | undefined {
  // outside the screen (the pointer left the page) is no zone
  if (x < 0 || y < 0 || x >= width || y >= height) return undefined
  const left = x <= HotEdge
  const right = x >= width - 1 - HotEdge
  const top = y <= HotEdge
  const bottom = y >= height - 1 - HotEdge
  const nearLeft = x <= HotCorner
  const nearRight = x >= width - 1 - HotCorner
  const nearTop = y <= HotCorner
  const nearBottom = y >= height - 1 - HotCorner
  if ((top && nearLeft) || (left && nearTop)) return 'top-left'
  if ((top && nearRight) || (right && nearTop)) return 'top-right'
  if ((bottom && nearLeft) || (left && nearBottom)) return 'bottom-left'
  if ((bottom && nearRight) || (right && nearBottom)) return 'bottom-right'
  if (top) return 'top'
  if (bottom) return 'bottom'
  if (left) return 'left'
  if (right) return 'right'
  return undefined
}

export interface HotZoneOptions {
  /** The zones and what they do */
  zones: Partial<Record<HotZone, HotAction>>
  /** How long the pointer stays in a zone before it fires, in milliseconds */
  delay: number
  run: (action: HotAction) => void
  /** Whether something that should keep the zones quiet is going on (a drag, a held button, a window that has taken the pointer) */
  suppressed: () => boolean
  /** The screen's size; the window's by default */
  size?: () => { width: number, height: number }
}

/**
 * Watches the pointer. A zone fires once the pointer has stayed in it for `delay`, and not again until the pointer has
 * been out of every zone. Nothing fires while `suppressed` says so, and a zone that was entered while it did waits for
 * the pointer to leave first.
 */
export class HotZoneWatcher {
  private readonly _options: HotZoneOptions
  private _zone?: HotZone
  private _fired = false
  private _timer?: ReturnType<typeof setTimeout>
  private _remove?: () => void

  constructor(options: HotZoneOptions) {
    this._options = options
  }

  start() {
    if (this._remove || !Object.keys(this._options.zones).length) return
    const move = (event: PointerEvent) => this.moved(event.clientX, event.clientY)
    const leave = () => this.moved(-1000, -1000)
    window.addEventListener('pointermove', move, true)
    document.documentElement.addEventListener('pointerleave', leave)
    this._remove = () => {
      window.removeEventListener('pointermove', move, true)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }

  stop() {
    this._remove?.()
    this._remove = undefined
    this._cancel()
    this._zone = undefined
  }

  /** The pointer is at `x`, `y` */
  moved(x: number, y: number) {
    const { width, height } = this._options.size?.() ?? { width: window.innerWidth, height: window.innerHeight }
    const zone = hotZoneAt(x, y, width, height)
    if (zone === this._zone) return
    this._zone = zone
    this._cancel()
    this._fired = false
    const action = zone ? this._options.zones[zone] : undefined
    if (!zone || !action) return
    this._timer = setTimeout(() => {
      this._timer = undefined
      if (this._zone !== zone || this._fired || this._options.suppressed()) return
      this._fired = true
      this._options.run(action)
    }, this._options.delay)
  }

  private _cancel() {
    if (this._timer !== undefined) clearTimeout(this._timer)
    this._timer = undefined
  }
}
