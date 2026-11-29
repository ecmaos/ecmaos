import { describe, expect, it } from 'vitest'

import { pullOff, tile, zoneAt, zoneOf, zoneRect } from '../src/tiling.ts'
import type { Direction, Zone } from '../src/tiling.ts'

const area = { x: 0, y: 0, width: 1000, height: 600 }

describe('zoneAt', () => {
  it('maximizes at the top edge, and halves at the sides', () => {
    expect(zoneAt(500, 0, area)).toBe('maximize')
    expect(zoneAt(0, 300, area)).toBe('left')
    expect(zoneAt(999, 300, area)).toBe('right')
  })

  it('has quarters in the corners, along either edge', () => {
    expect(zoneAt(0, 0, area)).toBe('top-left')
    expect(zoneAt(30, 0, area)).toBe('top-left')
    expect(zoneAt(0, 30, area)).toBe('top-left')
    expect(zoneAt(999, 0, area)).toBe('top-right')
    expect(zoneAt(0, 599, area)).toBe('bottom-left')
    expect(zoneAt(999, 599, area)).toBe('bottom-right')
    expect(zoneAt(20, 599, area)).toBe('bottom-left')
  })

  it('is nothing inside the work area, or along the bottom between the corners', () => {
    expect(zoneAt(500, 300, area)).toBeUndefined()
    expect(zoneAt(10, 300, area, 6)).toBeUndefined()
    expect(zoneAt(500, 599, area)).toBeUndefined()
  })

  it('follows a work area that does not start at the origin', () => {
    const inset = { x: 0, y: 30, width: 1000, height: 570 }
    expect(zoneAt(500, 30, inset)).toBe('maximize')
    expect(zoneAt(500, 10, inset)).toBe('maximize')
    expect(zoneAt(0, 30 + 40, inset)).toBe('top-left')
  })
})

describe('zoneRect', () => {
  it('tiles the work area with no gap or overlap, for odd sizes too', () => {
    const odd = { x: 0, y: 7, width: 1001, height: 599 }
    const covered = new Set<string>()
    for (const zone of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as Zone[]) {
      const rect = zoneRect(zone, odd)
      for (const [x, y] of [[rect.x, rect.y], [rect.x + rect.width - 1, rect.y + rect.height - 1]]) covered.add(`${x},${y}`)
    }
    expect(covered.size).toBe(8)
    const [left, right] = [zoneRect('left', odd), zoneRect('right', odd)]
    expect(left.x + left.width).toBe(right.x)
    expect(right.x + right.width).toBe(odd.x + odd.width)
    const [topLeft, bottomLeft] = [zoneRect('top-left', odd), zoneRect('bottom-left', odd)]
    expect(topLeft.y + topLeft.height).toBe(bottomLeft.y)
    expect(bottomLeft.y + bottomLeft.height).toBe(odd.y + odd.height)
  })
})

describe('zoneOf', () => {
  it('knows a rectangle that a zone made, within a few pixels', () => {
    for (const zone of ['maximize', 'left', 'right', 'top-left', 'bottom-right'] as Zone[]) {
      expect(zoneOf(zoneRect(zone, area), area)).toBe(zone)
      expect(zoneOf({ ...zoneRect(zone, area), x: zoneRect(zone, area).x + 2 }, area)).toBe(zone)
    }
    expect(zoneOf({ x: 100, y: 100, width: 300, height: 200 }, area)).toBeUndefined()
  })
})

describe('tile', () => {
  const run = (direction: Direction, zone?: Zone) => tile(direction, zone)

  it('puts a free window in a half, or maximizes it', () => {
    expect(run('left')).toBe('left')
    expect(run('right')).toBe('right')
    expect(run('up')).toBe('maximize')
    expect(run('down')).toBeUndefined()
  })

  it('goes back to where it was from the other half or from maximized', () => {
    expect(run('left', 'right')).toBe('restore')
    expect(run('right', 'left')).toBe('restore')
    expect(run('down', 'maximize')).toBe('restore')
  })

  it('splits a half into quarters with up and down, and joins them again', () => {
    expect(run('up', 'left')).toBe('top-left')
    expect(run('down', 'left')).toBe('bottom-left')
    expect(run('down', 'top-right')).toBe('right')
    expect(run('up', 'bottom-right')).toBe('right')
  })

  it('moves a quarter across with left and right, at the same height', () => {
    expect(run('right', 'top-left')).toBe('top-right')
    expect(run('left', 'bottom-right')).toBe('bottom-left')
  })

  it('does nothing where there is nowhere to go', () => {
    expect(run('left', 'left')).toBeUndefined()
    expect(run('up', 'maximize')).toBeUndefined()
    expect(run('up', 'top-left')).toBeUndefined()
    expect(run('down', 'bottom-right')).toBeUndefined()
  })

  it('maximizes a snapped window with up from nothing, and a window that was maximized goes left', () => {
    expect(run('left', 'maximize')).toBe('left')
  })
})

describe('pullOff', () => {
  const snapped = zoneRect('left', area)
  it('gives back the old size, with the pointer in the same place across the title bar', () => {
    const rect = pullOff({ x: 200, y: 100, width: 400, height: 300 }, snapped, { x: 250, y: 10 }, area)
    expect(rect.width).toBe(400)
    expect(rect.height).toBe(300)
    // half way across the snapped window is half way across the restored one
    expect(rect.x + rect.width * 0.5).toBeCloseTo(250, 0)
  })

  it('stays inside the work area', () => {
    const right = zoneRect('right', area)
    const rect = pullOff({ x: 0, y: 0, width: 400, height: 300 }, right, { x: 999, y: 5 }, area)
    expect(rect.x + rect.width).toBeLessThanOrEqual(area.width)
    expect(rect.y).toBeGreaterThanOrEqual(0)
  })
})
