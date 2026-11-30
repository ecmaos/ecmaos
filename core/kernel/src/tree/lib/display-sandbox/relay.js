// Runs in the display page. Mounts an app window's sandboxed frame and carries calls between the frame and the machine.
// `send(call, op, args)` forwards a call to the machine; the machine's answer comes back through `result`.
// What the frame may load. It may run scripts and use blob:/data: URLs it makes itself, and reach no network but the origins
// the machine put in `launch.network`; anything that is not a plain origin is dropped here as well.
const origin = /^https?:\/\/(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i
const policy = network => {
  const hosts = (Array.isArray(network) ? network : []).filter(host => typeof host === 'string' && origin.test(host))
  const own = "blob: data:"
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:",
    "style-src 'unsafe-inline' blob:",
    'img-src ' + own + ' ' + hosts.join(' '),
    'media-src ' + own + ' ' + hosts.join(' '),
    'font-src ' + own + ' ' + hosts.join(' '),
    'worker-src blob:',
    'connect-src ' + own + ' ' + hosts.join(' ')
  ].join('; ')
}

// What a frame may ask of the machine at once, and how far one drag report may move a window: it is not trusted to keep
// either small
const MaxPending = 64
const MaxOp = 64
const MaxMove = 4096

globalThis.ecmaosMountApp = (parent, launch, frameDocument, send, onDirty, onMove) => {
  const frame = document.createElement('iframe')
  frame.id = 'content'
  frame.style.cssText = 'width:100%;height:100%;border:0;display:block'
  // an app draws its own background; the page's white default for a frame would show around it
  frame.style.background = 'transparent'
  // No `allow-same-origin`: the app gets an opaque origin, and so no access to this page or anything stored for it
  frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-forms allow-modals allow-downloads')
  frame.setAttribute('allow', 'autoplay')
  frame.srcdoc = frameDocument.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy(launch.network) + '">')
  const pending = new Set()
  const onMessage = event => {
    if (event.source !== frame.contentWindow) return
    const message = event.data
    if (!message || typeof message !== 'object') return
    if (message.type === 'ready') frame.contentWindow.postMessage({ type: 'boot', launch }, '*')
    else if (message.type === 'dirty') { if (onDirty) onDirty(!!message.value) }
    else if (message.type === 'move') { if (onMove && Number.isFinite(message.dx) && Number.isFinite(message.dy)) onMove(Math.max(-MaxMove, Math.min(MaxMove, message.dx)), Math.max(-MaxMove, Math.min(MaxMove, message.dy))) }
    else if (message.type === 'call' && Number.isSafeInteger(message.n) && typeof message.op === 'string' && message.op.length <= MaxOp && Array.isArray(message.args)) {
      if (pending.has(message.n)) return
      if (pending.size >= MaxPending) return frame.contentWindow.postMessage({ type: 'result', n: message.n, error: 'too many calls at once' }, '*')
      pending.add(message.n)
      send(message.n, message.op, message.args)
    }
  }
  window.addEventListener('message', onMessage)
  parent.append(frame)
  return {
    result(n, result, error) { pending.delete(n); if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'result', n, result, error }, '*') },
    dispose() {
      try { if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'dispose' }, '*') } catch (error) { void error }
      window.removeEventListener('message', onMessage)
      if (onDirty) onDirty(false)
      frame.remove()
    }
  }
}
