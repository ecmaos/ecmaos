import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { formatHotAction, HotZoneWatcher, hotZoneAt, parseHotAction } from '../src/hotzones.ts'
import type { HotAction } from '../src/hotzones.ts'
import { overviewGroups } from '../src/overview.ts'
import { DefaultSettings, parseSettings, serializeSettings } from '../src/settings.ts'

describe('hotZoneAt', () => {
  const at = (x: number, y: number) => hotZoneAt(x, y, 1000, 600)

  it('has the four corners, and the four edges between them', () => {
    expect(at(0, 0)).toBe('top-left')
    expect(at(999, 0)).toBe('top-right')
    expect(at(0, 599)).toBe('bottom-left')
    expect(at(999, 599)).toBe('bottom-right')
    expect(at(500, 0)).toBe('top')
    expect(at(500, 599)).toBe('bottom')
    expect(at(0, 300)).toBe('left')
    expect(at(999, 300)).toBe('right')
  })

  it('reaches a corner a few pixels along either edge, and not further', () => {
    expect(at(7, 0)).toBe('top-left')
    expect(at(0, 7)).toBe('top-left')
    expect(at(30, 0)).toBe('top')
    expect(at(0, 30)).toBe('left')
  })

  it('is nothing inside the screen', () => {
    expect(at(500, 300)).toBeUndefined()
    expect(at(5, 300)).toBeUndefined()
    expect(at(-1000, -1000)).toBeUndefined()
  })
})

describe('parseHotAction', () => {
  it('reads the actions the settings spell', () => {
    for (const kind of ['menu', 'overview', 'show-desktop', 'next-workspace', 'previous-workspace']) expect(formatHotAction(parseHotAction(kind)!)).toBe(kind)
    expect(parseHotAction('launch:doom')).toEqual({ kind: 'launch', id: 'doom' })
  })

  it('refuses the rest, including an id that is not a file name', () => {
    for (const bad of ['', 'launch:', 'launch:../x', 'launch:a b', 'reboot', 'Menu', 3, undefined, {}]) expect(parseHotAction(bad), String(bad)).toBeUndefined()
  })
})

describe('HotZoneWatcher', () => {
  const run = vi.fn<(action: HotAction) => void>()
  let quiet = false
  const make = () => new HotZoneWatcher({
    zones: { 'top-left': { kind: 'menu' }, 'top-right': { kind: 'overview' } },
    delay: 300,
    run,
    suppressed: () => quiet,
    size: () => ({ width: 1000, height: 600 })
  })

  beforeEach(() => { vi.useFakeTimers(); run.mockClear(); quiet = false })
  afterEach(() => { vi.useRealTimers() })

  it('fires once the pointer has stayed in a zone for the delay', () => {
    const watcher = make()
    watcher.moved(0, 0)
    vi.advanceTimersByTime(299)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledWith({ kind: 'menu' })
  })

  it('does not fire when the pointer leaves first, or for a zone with nothing mapped', () => {
    const watcher = make()
    watcher.moved(0, 0)
    vi.advanceTimersByTime(200)
    watcher.moved(500, 300)
    vi.advanceTimersByTime(1000)
    watcher.moved(0, 599)
    vi.advanceTimersByTime(1000)
    expect(run).not.toHaveBeenCalled()
  })

  it('fires once per visit, not again while the pointer stays', () => {
    const watcher = make()
    watcher.moved(0, 0)
    vi.advanceTimersByTime(300)
    watcher.moved(1, 1)
    vi.advanceTimersByTime(2000)
    expect(run).toHaveBeenCalledTimes(1)
    watcher.moved(500, 300)
    watcher.moved(0, 0)
    vi.advanceTimersByTime(300)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('stays quiet while it is suppressed, and a zone entered then does not fire when it ends', () => {
    const watcher = make()
    quiet = true
    watcher.moved(999, 0)
    vi.advanceTimersByTime(1000)
    quiet = false
    vi.advanceTimersByTime(1000)
    expect(run).not.toHaveBeenCalled()
  })

  it('moves from one zone to another with the delay of the second zone', () => {
    const watcher = make()
    watcher.moved(0, 0)
    vi.advanceTimersByTime(200)
    watcher.moved(999, 0)
    vi.advanceTimersByTime(299)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledWith({ kind: 'overview' })
  })
})

describe('overviewGroups', () => {
  const info = (id: number, workspace: number, extra = {}) => ({ id, title: `w${id}`, workspace, modal: false, state: 'normal' as const, focused: false, ...extra })

  it('groups by workspace in order, leaves out dialogs and empty workspaces, and keeps the window order', () => {
    const groups = overviewGroups([info(1, 2), info(2, 0), info(3, 2), info(4, 0, { modal: true })])
    expect(groups.map(group => group.workspace)).toEqual([0, 2])
    expect(groups[1]!.windows.map(window => window.id)).toEqual([1, 3])
    expect(overviewGroups([])).toEqual([])
  })
})

describe('hot zone settings', () => {
  it('has none mapped by default, with a delay', () => {
    expect(DefaultSettings.hotZones).toEqual({})
    expect(parseSettings(undefined).hotDelay).toBe(400)
  })

  it('reads the zones, drops the ones that are not, and round-trips', () => {
    const settings = parseSettings('{"hotZones":{"top-left":"menu","bottom":"launch:doom","left":"nope","middle":"menu","top":7},"hotDelay":150}')
    expect(settings.hotZones).toEqual({ 'top-left': { kind: 'menu' }, bottom: { kind: 'launch', id: 'doom' } })
    expect(settings.hotDelay).toBe(150)
    expect(parseSettings(serializeSettings(settings))).toEqual(settings)
  })

  it('keeps the delay between 0 and 5 seconds', () => {
    expect(parseSettings('{"hotDelay":-5}').hotDelay).toBe(0)
    expect(parseSettings('{"hotDelay":99999}').hotDelay).toBe(5000)
    expect(parseSettings('{"hotDelay":"fast"}').hotDelay).toBe(400)
  })
})
