/**
 * The two halves of a display-side app window, as text a display page can use: `frameScript` runs in the app's sandboxed
 * frame and builds the `AppSdk`; `relayScript` runs in the display page, mounts the frame and forwards its calls to the
 * machine. Every display (the loopback page of a Node host, a screen logged in over the peer link) uses the same two.
 */

import type { AppLaunch } from '@ecmaos/types'

import frameScript from './display-sandbox/frame.js?raw'
import relayScript from './display-sandbox/relay.js?raw'

export { frameScript, relayScript }

/** The document the app's frame is loaded with */
export const frameDocument = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}</style><body><script>${frameScript}</script></body>`

/** What `relay.js` hands back when it mounts an app's frame */
export interface AppMount {
  result(call: number, result: unknown, error?: string): void
  dispose(): void
}

declare global {
  // set by `display-sandbox/relay.js`
  var ecmaosMountApp: ((parent: HTMLElement, launch: AppLaunch, frameDocument: string, send: (call: number, op: string, args: unknown[]) => void, onDirty?: (dirty: boolean) => void, onMove?: (dx: number, dy: number) => void) => AppMount) | undefined
}
