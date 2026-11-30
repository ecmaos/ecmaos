import { describe, expect, it } from 'vitest'

import { formatChord, matchesChord, parseChord } from '../src/keys.ts'

const event = (code: string, modifiers: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers })

describe('parseChord', () => {
  it('reads modifiers and a key, in any case and order', () => {
    expect(formatChord(parseChord('shift+ALT+ArrowLeft')!)).toBe('Alt+Shift+ArrowLeft')
    expect(formatChord(parseChord('Meta+Ctrl+KeyT')!)).toBe('Ctrl+Meta+KeyT')
  })

  it('needs Ctrl, Alt or Meta: a plain or Shift-only key is what a program types', () => {
    expect(parseChord('ArrowLeft')).toBeUndefined()
    expect(parseChord('Shift+KeyA')).toBeUndefined()
  })

  it('refuses what is not a binding', () => {
    for (const bad of ['', 'Alt+', 'Alt+Alt+KeyA', 'Alt+Nope', 'KeyA+Alt', 'Alt+KeyA+KeyB', 42, undefined, null]) expect(parseChord(bad), String(bad)).toBeUndefined()
  })

  it('reads a modifiers-only binding for a family of keys, and then no key', () => {
    expect(formatChord(parseChord('Ctrl+Alt', { modifiersOnly: true })!)).toBe('Ctrl+Alt')
    expect(parseChord('Ctrl+Alt+Digit1', { modifiersOnly: true })).toBeUndefined()
    expect(parseChord('Ctrl+Alt')).toBeUndefined()
  })
})

describe('matchesChord', () => {
  it('needs exactly the modifiers named', () => {
    const chord = parseChord('Alt+Shift+ArrowLeft')!
    expect(matchesChord(event('ArrowLeft', { altKey: true, shiftKey: true }), chord)).toBe(true)
    expect(matchesChord(event('ArrowLeft', { altKey: true }), chord)).toBe(false)
    expect(matchesChord(event('ArrowLeft', { altKey: true, shiftKey: true, ctrlKey: true }), chord)).toBe(false)
    expect(matchesChord(event('ArrowRight', { altKey: true, shiftKey: true }), chord)).toBe(false)
  })

  it('takes any key for a modifiers-only binding', () => {
    const chord = parseChord('Ctrl+Alt', { modifiersOnly: true })!
    expect(matchesChord(event('Digit3', { ctrlKey: true, altKey: true }), chord)).toBe(true)
    expect(matchesChord(event('Digit3', { ctrlKey: true, altKey: true, shiftKey: true }), chord)).toBe(false)
  })
})
