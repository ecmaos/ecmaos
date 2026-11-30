/**
 * Where a window goes when it is snapped to an edge or tiled with the keyboard. All of it is arithmetic on rectangles
 * and a table of moves; the desktop applies the result with `windows.update`.
 */

export interface Rect { x: number, y: number, width: number, height: number }

/** The places a window snaps to; `maximize` is the whole work area */
export type Zone = 'maximize' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export type Direction = 'left' | 'right' | 'up' | 'down'

/** How close to the edge of the work area the pointer is for a snap, and how far along an edge the corners reach */
export const SnapEdge = 6
export const SnapCorner = 48

/** The zone the pointer is in, if any: the top edge maximizes, the sides are halves and the corners are quarters */
export function zoneAt(x: number, y: number, area: Rect, edge = SnapEdge, corner = SnapCorner): Zone | undefined {
  const left = x <= area.x + edge
  const right = x >= area.x + area.width - 1 - edge
  const top = y <= area.y + edge
  const bottom = y >= area.y + area.height - 1 - edge
  if (!left && !right && !top && !bottom) return undefined
  const nearTop = y <= area.y + corner
  const nearBottom = y >= area.y + area.height - 1 - corner
  const nearLeft = x <= area.x + corner
  const nearRight = x >= area.x + area.width - 1 - corner
  if ((left && nearTop) || (top && nearLeft)) return 'top-left'
  if ((right && nearTop) || (top && nearRight)) return 'top-right'
  if ((left && nearBottom) || (bottom && nearLeft)) return 'bottom-left'
  if ((right && nearBottom) || (bottom && nearRight)) return 'bottom-right'
  if (top) return 'maximize'
  if (left) return 'left'
  if (right) return 'right'
  // the bottom edge, between its corners, is not a zone
  return undefined
}

/** The rectangle of a zone within the work area; the halves and quarters tile it with no gaps */
export function zoneRect(zone: Zone, area: Rect): Rect {
  const half = (size: number) => Math.floor(size / 2)
  const width = half(area.width)
  const height = half(area.height)
  const rightX = area.x + width
  const bottomY = area.y + height
  switch (zone) {
    case 'maximize': return { ...area }
    case 'left': return { x: area.x, y: area.y, width, height: area.height }
    case 'right': return { x: rightX, y: area.y, width: area.width - width, height: area.height }
    case 'top-left': return { x: area.x, y: area.y, width, height }
    case 'top-right': return { x: rightX, y: area.y, width: area.width - width, height }
    case 'bottom-left': return { x: area.x, y: bottomY, width, height: area.height - height }
    case 'bottom-right': return { x: rightX, y: bottomY, width: area.width - width, height: area.height - height }
  }
}

const Zones: Zone[] = ['left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right']

/** The zone a rectangle is in, within `tolerance` pixels on each side; a rectangle that fills the work area is `maximize` */
export function zoneOf(rect: Rect, area: Rect, tolerance = 3): Zone | undefined {
  const near = (a: Rect, b: Rect) => Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance && Math.abs(a.width - b.width) <= tolerance && Math.abs(a.height - b.height) <= tolerance
  if (near(rect, area)) return 'maximize'
  return Zones.find(zone => near(rect, zoneRect(zone, area)))
}

/**
 * What the arrow keys do to a window that is in `zone` (or in none): the zone it goes to, or `restore` for the size and
 * place it had before it was snapped. `undefined` means the key does nothing there.
 *
 *   Left and Right: a half on that side; from the other half, back to where it was; from a quarter, the quarter at the
 *   same height on that side.
 *   Up: maximize; from a half, its top quarter; from a bottom quarter, the half.
 *   Down: from a maximized window, back to where it was; from a half, its bottom quarter; from a top quarter, the half.
 */
export function tile(direction: Direction, zone: Zone | undefined): Zone | 'restore' | undefined {
  switch (direction) {
    case 'left':
      if (zone === 'right') return 'restore'
      if (zone === 'top-right') return 'top-left'
      if (zone === 'bottom-right') return 'bottom-left'
      return zone === 'left' || zone === 'top-left' || zone === 'bottom-left' ? undefined : 'left'
    case 'right':
      if (zone === 'left') return 'restore'
      if (zone === 'top-left') return 'top-right'
      if (zone === 'bottom-left') return 'bottom-right'
      return zone === 'right' || zone === 'top-right' || zone === 'bottom-right' ? undefined : 'right'
    case 'up':
      if (zone === undefined) return 'maximize'
      if (zone === 'left') return 'top-left'
      if (zone === 'right') return 'top-right'
      if (zone === 'bottom-left') return 'left'
      if (zone === 'bottom-right') return 'right'
      return undefined
    case 'down':
      if (zone === 'maximize') return 'restore'
      if (zone === 'left') return 'bottom-left'
      if (zone === 'right') return 'bottom-right'
      if (zone === 'top-left') return 'left'
      if (zone === 'top-right') return 'right'
      return undefined
  }
}

/**
 * Where a snapped window goes when it is pulled off by the pointer: its old size, with the pointer keeping the same
 * fraction of the width across the title bar and the same offset down it, kept inside the work area
 */
export function pullOff(restore: Rect, snapped: Rect, pointer: { x: number, y: number }, area: Rect): Rect {
  const fraction = snapped.width > 0 ? (pointer.x - snapped.x) / snapped.width : 0.5
  const x = Math.round(pointer.x - fraction * restore.width)
  const y = Math.round(pointer.y - Math.min(pointer.y - snapped.y, 16))
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - restore.width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - restore.height)),
    width: restore.width,
    height: restore.height
  }
}
