/**
 * Key bindings as text (`Alt+Shift+ArrowLeft`): modifiers, then a `KeyboardEvent.code`. The desktop's bindings are the
 * user's to change in `desktop.json`, because the browser and the operating system keep some combinations (Ctrl+Alt+arrows
 * rotate a display or switch a workspace on some systems; Ctrl+Alt+F1 to F8 switch a console on Linux).
 */

export interface Chord {
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  /** A `KeyboardEvent.code`; empty for a bare modifier set (a binding for a family of keys, such as the digits) */
  code: string
}

const Modifiers = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const
const CodePattern = /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown|Enter|Space|Tab|Backquote|Minus|Equal|Bracket(?:Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash)$/

/** Reads `Ctrl+Alt+ArrowLeft`; modifier names are case-insensitive. Returns nothing for a binding that is not one */
export function parseChord(text: unknown, options: { modifiersOnly?: boolean } = {}): Chord | undefined {
  if (typeof text !== 'string') return undefined
  const parts = text.split('+').map(part => part.trim())
  const chord: Chord = { ctrl: false, alt: false, shift: false, meta: false, code: '' }
  for (const [index, part] of parts.entries()) {
    const modifier = Modifiers.find(name => name.toLowerCase() === part.toLowerCase())
    if (modifier) {
      const key = modifier.toLowerCase() as 'ctrl' | 'alt' | 'shift' | 'meta'
      if (chord[key]) return undefined
      chord[key] = true
    } else if (index === parts.length - 1 && !options.modifiersOnly && CodePattern.test(part)) {
      chord.code = part
    } else {
      return undefined
    }
  }
  // A binding without Ctrl, Alt or Meta would take what a program types (Shift alone makes capitals)
  if (!chord.ctrl && !chord.alt && !chord.meta) return undefined
  if (options.modifiersOnly ? false : !chord.code) return undefined
  return chord
}

/** The canonical text of a chord: modifiers in the order Ctrl, Alt, Shift, Meta, then the key */
export const formatChord = (chord: Chord) => [chord.ctrl && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift', chord.meta && 'Meta', chord.code].filter(Boolean).join('+')

/** Whether a key event is exactly this chord: the same modifiers (no more, no fewer) and, when it names one, the same key */
export function matchesChord(event: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>, chord: Chord): boolean {
  return event.ctrlKey === chord.ctrl && event.altKey === chord.alt && event.shiftKey === chord.shift && event.metaKey === chord.meta
    && (!chord.code || event.code === chord.code)
}
