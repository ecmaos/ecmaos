import { describe, expect, it } from 'vitest'

import { groupEntries, groupOf, matchesQuery } from '../src/menu.ts'

const entry = (name: string, ...categories: string[]) => ({ id: name.toLowerCase(), name, categories })

describe('groupOf', () => {
  it('maps freedesktop categories to the menu groups', () => {
    expect(groupOf(entry('Vim', 'Utility', 'TextEditor', 'Development'))).toBe('Development')
    expect(groupOf(entry('Nano', 'Utility', 'TextEditor'))).toBe('Accessories')
    expect(groupOf(entry('Doom', 'Game', 'Shooter'))).toBe('Games')
    expect(groupOf(entry('Webamp', 'AudioVideo', 'Player'))).toBe('Multimedia')
    expect(groupOf(entry('htop', 'System', 'Monitor'))).toBe('System')
  })

  it('prefers Games and Graphics to the broad Utility', () => {
    expect(groupOf(entry('Gamepad tester', 'Game', 'Settings'))).toBe('Games')
    expect(groupOf(entry('Paint', 'Graphics', 'Utility'))).toBe('Graphics')
  })

  it('puts what it does not know in Other', () => {
    expect(groupOf(entry('Thing'))).toBe('Other')
    expect(groupOf(entry('Thing', 'Weird'))).toBe('Other')
  })
})

describe('groupEntries', () => {
  it('orders the groups, leaves out the empty ones and sorts each by name', () => {
    const groups = groupEntries([entry('Zed', 'System'), entry('Doom', 'Game'), entry('Mystery'), entry('Nano', 'Utility'), entry('Ack', 'Utility')])
    expect(groups.map(group => group.name)).toEqual(['Accessories', 'Games', 'System', 'Other'])
    expect(groups[0]!.entries.map(item => item.name)).toEqual(['Ack', 'Nano'])
  })
})

describe('matchesQuery', () => {
  const doom = { id: 'doom', name: 'Doom', comment: 'bring your own WAD' }
  it('needs every word, in the name, the comment or the id', () => {
    expect(matchesQuery(doom, 'doom')).toBe(true)
    expect(matchesQuery(doom, 'own wad')).toBe(true)
    expect(matchesQuery(doom, 'doom quake')).toBe(false)
    expect(matchesQuery(doom, '  ')).toBe(true)
  })
  it('ignores case', () => expect(matchesQuery(doom, 'DOOM')).toBe(true))
})
