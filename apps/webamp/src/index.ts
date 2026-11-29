import Webamp from 'webamp'

import type { AppSdk } from '@ecmaos/types'

const audio: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac' }

/**
 * Webamp in a frameless window of its own: only the player's skin shows, in a sandbox that reaches the machine through
 * the SDK. The files named on the command line are the tracks. The window has no title bar, so the player's own title
 * bar moves the window.
 */
export const display = async (sdk: AppSdk) => {
  if (!(Webamp as any).browserIsSupported()) throw new Error('Browser does not support necessary features for webamp')

  const tracks: Array<{ url: string, metaData: { title: string } }> = []
  for (const arg of sdk.args) {
    const type = audio[arg.split('.').pop()?.toLowerCase() ?? '']
    tracks.push({ url: await sdk.fs.objectUrl(arg, type), metaData: { title: arg.split('/').pop() ?? arg } })
  }

  document.documentElement.style.background = 'transparent'
  document.body.style.cssText = 'margin:0;overflow:hidden;background:transparent'
  const mount = document.createElement('div')
  document.body.appendChild(mount)

  // Webamp moves its own windows inside the frame; its main window's title bar should move the frame's window instead
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !(event.target as Element | null)?.closest?.('#main-window #title-bar')) return
    if ((event.target as Element).closest('#close, #minimize, #shade, #option')) return
    event.stopPropagation()
    sdk.window.startMove(event)
  }, true)

  const player = new (Webamp as any)(tracks.length ? { initialTracks: tracks } : {})
  await player.renderWhenReady(mount)
  player.onClose(() => { void sdk.exit(0) })
  sdk.onDispose(() => {
    player.dispose()
    for (const track of tracks) URL.revokeObjectURL(track.url)
  })
  await sdk.window.setTitle('Webamp')

  // The frame is transparent around the panels, and would catch clicks meant for what is under it: keep the window as
  // big as the panels that are showing (the player, and the equalizer and playlist when they are open)
  let width = 0, height = 0
  const fit = () => {
    let left = Infinity, top = Infinity, right = 0, bottom = 0
    for (const panel of document.querySelectorAll('#main-window, #equalizer-window, #playlist-window, #milkdrop-window')) {
      const box = panel.getBoundingClientRect()
      if (!box.width || !box.height) continue
      left = Math.min(left, box.left); top = Math.min(top, box.top); right = Math.max(right, box.right); bottom = Math.max(bottom, box.bottom)
    }
    if (right <= left) return
    const w = Math.ceil(right - left), h = Math.ceil(bottom - top)
    if (w === width && h === height) return
    width = w; height = h
    void sdk.window.resize(w, h)
  }
  const watch = new MutationObserver(() => requestAnimationFrame(fit))
  watch.observe(mount, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  sdk.onDispose(() => watch.disconnect())
  fit()
}
