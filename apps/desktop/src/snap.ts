import type { WindowId, WindowInfo, Windows } from '@ecmaos/types'

import { pullOff, tile, zoneAt, zoneOf, zoneRect } from './tiling.js'
import type { Direction, Rect, Zone } from './tiling.js'

type Server = Pick<Windows, 'list' | 'update' | 'on' | 'workarea'>

export interface SnapperOptions {
  windows: Server
  /** Where the snap preview is drawn */
  root: HTMLElement
}

const moved = (a: Rect, b: Rect) => a.x !== b.x || a.y !== b.y
const resized = (a: Rect, b: Rect) => a.width !== b.width || a.height !== b.height
const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height })

/**
 * Snapping and tiling for the desktop's windows. A window dragged to an edge of the work area is snapped there when the
 * pointer is let go (the top edge maximizes, a side is a half, a corner a quarter), with an outline of where it will go;
 * dragged off a snapped place, it takes the size it had before. `tile` does the same from the keyboard.
 *
 * It needs nothing from the window server but `update`: a drag is a primary-button press with a window that moves
 * without changing size, seen through the server's `update` events.
 */
export class WindowSnapper {
  private readonly _windows: Server
  private readonly _root: HTMLElement
  private readonly _preview = document.createElement('div')
  private readonly _disposers: Array<() => void> = []
  /** What each window was before it was snapped, to go back to */
  private readonly _restore = new Map<WindowId, Rect>()
  /** Where the snapper put each snapped window, to know when the user pulls it off */
  private readonly _snapped = new Map<WindowId, Rect>()
  private _pointer = { x: 0, y: 0 }
  private _down = false
  /** The windows as they were when the button went down */
  private _before = new Map<WindowId, WindowInfo>()
  private _dragging?: WindowId
  private _zone?: Zone

  constructor(options: SnapperOptions) {
    this._windows = options.windows
    this._root = options.root
    this._preview.className = 'snap-preview'
    this._preview.hidden = true
  }

  start() {
    this._root.appendChild(this._preview)
    const down = (event: PointerEvent) => {
      this._pointer = { x: event.clientX, y: event.clientY }
      if (event.button !== 0) return
      this._down = true
      this._before = new Map(this._windows.list().map(info => [info.id, { ...info, geometry: { ...info.geometry } }]))
    }
    const move = (event: PointerEvent) => {
      this._pointer = { x: event.clientX, y: event.clientY }
      if (this._dragging !== undefined) this._follow()
    }
    const up = () => this._release()
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    this._disposers.push(
      () => window.removeEventListener('pointerdown', down, true),
      () => window.removeEventListener('pointermove', move, true),
      () => window.removeEventListener('pointerup', up, true),
      () => window.removeEventListener('pointercancel', up, true),
      () => window.removeEventListener('blur', up),
      this._windows.on('update', info => this._updated(info)),
      this._windows.on('close', info => { this._restore.delete(info.id); this._snapped.delete(info.id) })
    )
  }

  stop() {
    for (const dispose of this._disposers.splice(0)) dispose()
    this._hidePreview()
    this._preview.remove()
    this._down = false
    this._dragging = undefined
  }

  /** Whether the pointer is held on a window being dragged to a snap zone, for the things that must wait until it is let go (the hot zones) */
  get dragging() { return this._dragging !== undefined }

  /** Whether the primary button is down anywhere */
  get pressed() { return this._down }

  /** The work area the windows keep to */
  area(): Rect {
    const { top, right, bottom, left } = this._windows.workarea
    return { x: left, y: top, width: window.innerWidth - left - right, height: window.innerHeight - top - bottom }
  }

  /** Tiles the focused window with an arrow key; returns whether it did anything */
  tile(direction: Direction): boolean {
    const info = this._windows.list().find(candidate => candidate.focused && !candidate.hidden && !candidate.modal)
    if (!info || info.state === 'minimized' || info.state === 'fullscreen') return false
    const area = this.area()
    const current = info.state === 'maximized' ? 'maximize' : zoneOf(info.geometry, area)
    const next = tile(direction, current)
    if (next === undefined) return false
    if (next === 'restore') {
      const back = this._restore.get(info.id) ?? info.geometry
      this._restore.delete(info.id)
      this._snapped.delete(info.id)
      this._windows.update(info.id, { state: 'normal', ...back })
    } else {
      // where it was before the first snap is where it goes back to
      if (current === undefined) this._restore.set(info.id, rectOf(info.geometry))
      this._place(info.id, next, area, info.state)
    }
    return true
  }

  private _place(id: WindowId, zone: Zone, area: Rect, from: WindowInfo['state']) {
    if (zone === 'maximize') {
      this._snapped.delete(id)
      this._windows.update(id, { state: 'maximized' })
      return
    }
    const rect = zoneRect(zone, area)
    this._snapped.set(id, rect)
    this._windows.update(id, { ...(from === 'maximized' ? { state: 'normal' as const } : {}), ...rect })
  }

  /** A window changed: a snapped one pulled off by the pointer takes its old size, and one that moves under the pointer is being dragged */
  private _updated(info: WindowInfo) {
    if (!this._down || info.state !== 'normal') return
    const before = this._before.get(info.id)
    const snapped = this._snapped.get(info.id)
    if (snapped && moved(info.geometry, snapped)) {
      const restore = this._restore.get(info.id)
      this._snapped.delete(info.id)
      this._restore.delete(info.id)
      if (restore) this._windows.update(info.id, pullOff(restore, snapped, this._pointer, this.area()))
      this._dragging = info.id
      // snapping it again goes back to where it was before the first snap
      this._before.set(info.id, { ...info, geometry: restore ?? rectOf(info.geometry) })
      return
    }
    if (this._dragging === info.id) return this._follow()
    if (before && moved(info.geometry, before.geometry) && !resized(info.geometry, before.geometry)) {
      this._dragging = info.id
      this._follow()
    }
  }

  private _follow() {
    const zone = zoneAt(this._pointer.x, this._pointer.y, this.area())
    if (zone === this._zone) return
    this._zone = zone
    if (!zone) return this._hidePreview()
    const rect = zoneRect(zone, this.area())
    Object.assign(this._preview.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` })
    this._preview.hidden = false
  }

  private _hidePreview() {
    this._preview.hidden = true
    this._zone = undefined
  }

  /** The button went up: a window dragged into a zone is snapped */
  private _release() {
    const id = this._dragging
    const zone = this._zone
    const before = id === undefined ? undefined : this._before.get(id)
    this._down = false
    this._dragging = undefined
    this._hidePreview()
    this._before = new Map()
    if (id === undefined || !zone || !before) return
    // the window's own drag ends with this event; the snap is applied once it has
    setTimeout(() => {
      const info = this._windows.list().find(candidate => candidate.id === id)
      if (!info || info.state !== 'normal') return
      if (!this._restore.has(id)) this._restore.set(id, rectOf(before.geometry))
      this._place(id, zone, this.area(), info.state)
    }, 0)
  }
}
