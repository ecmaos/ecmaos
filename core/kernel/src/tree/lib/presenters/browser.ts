import chalk from 'chalk'

import type { Kernel } from '#kernel.ts'

function normalizeUrl(url: string): string {
  const urlPattern = /^[a-zA-Z][a-zA-Z\d+\-.]*:/
  if (urlPattern.test(url)) return url

  return `https://${url}`
}

/**
 * `web`: a contained browser window - an iframe with back/forward/refresh and a URL bar (or no bar
 * with `hideNavbar`). Ported unchanged from the original in-process command; only where it reaches
 * the terminal (`kernel.terminal`) and how it gets its inputs (`params`) differ.
 */
export function presentBrowser(kernel: Kernel, _proc: unknown, params: Record<string, unknown>): void {
  const url = normalizeUrl(String(params['url'] ?? ''))
  const hideNavbar = params['hideNavbar'] === true
  try {
    new URL(url)
  } catch {
    throw new Error(`invalid URL: ${String(params['url'])}`)
  }

  const container = document.createElement('div')
  container.style.width = '100%'
  container.style.height = '100%'
  container.style.display = 'flex'
  container.style.flexDirection = 'column'
  container.style.background = '#fff'
  container.style.overflow = 'hidden'
  container.style.boxSizing = 'border-box'

  const navBar = document.createElement('div')
  navBar.style.display = 'flex'
  navBar.style.alignItems = 'center'
  navBar.style.gap = '4px'
  navBar.style.padding = '6px 8px'
  navBar.style.borderBottom = '1px solid #ccc'
  navBar.style.background = '#f5f5f5'
  navBar.style.flexShrink = '0'
  navBar.style.boxSizing = 'border-box'

  const backButton = document.createElement('button')
  backButton.innerHTML = '←'
  backButton.style.padding = '0'
  backButton.style.margin = '0'
  backButton.style.cursor = 'pointer'
  backButton.style.border = '1px solid #ccc'
  backButton.style.borderRadius = '4px'
  backButton.style.background = '#fff'
  backButton.style.color = '#000'
  backButton.style.fontSize = '16px'
  backButton.style.width = '32px'
  backButton.style.height = '28px'
  backButton.style.display = 'flex'
  backButton.style.alignItems = 'center'
  backButton.style.justifyContent = 'center'
  backButton.style.flexShrink = '0'
  backButton.style.boxSizing = 'border-box'
  backButton.style.lineHeight = '1'
  backButton.style.verticalAlign = 'middle'
  backButton.disabled = true
  backButton.style.opacity = backButton.disabled ? '0.5' : '1'

  const forwardButton = document.createElement('button')
  forwardButton.innerHTML = '→'
  forwardButton.style.padding = '0'
  forwardButton.style.margin = '0'
  forwardButton.style.cursor = 'pointer'
  forwardButton.style.border = '1px solid #ccc'
  forwardButton.style.borderRadius = '4px'
  forwardButton.style.background = '#fff'
  forwardButton.style.color = '#000'
  forwardButton.style.fontSize = '16px'
  forwardButton.style.width = '32px'
  forwardButton.style.height = '28px'
  forwardButton.style.display = 'flex'
  forwardButton.style.alignItems = 'center'
  forwardButton.style.justifyContent = 'center'
  forwardButton.style.flexShrink = '0'
  forwardButton.style.boxSizing = 'border-box'
  forwardButton.style.lineHeight = '1'
  forwardButton.style.verticalAlign = 'middle'
  forwardButton.disabled = true
  forwardButton.style.opacity = forwardButton.disabled ? '0.5' : '1'

  const urlInput = document.createElement('input')
  urlInput.type = 'text'
  urlInput.value = url
  urlInput.style.flex = '1'
  urlInput.style.minWidth = '0'
  urlInput.style.padding = '6px 12px'
  urlInput.style.border = '1px solid #ccc'
  urlInput.style.borderRadius = '4px'
  urlInput.style.fontSize = '14px'
  urlInput.style.height = '28px'
  urlInput.style.boxSizing = 'border-box'
  urlInput.style.margin = '0'
  urlInput.style.verticalAlign = 'middle'

  const refreshButton = document.createElement('button')
  refreshButton.innerHTML = '↻'
  refreshButton.style.padding = '0'
  refreshButton.style.margin = '0'
  refreshButton.style.cursor = 'pointer'
  refreshButton.style.border = '1px solid #ccc'
  refreshButton.style.borderRadius = '4px'
  refreshButton.style.background = '#fff'
  refreshButton.style.color = '#000'
  refreshButton.style.fontSize = '16px'
  refreshButton.style.width = '32px'
  refreshButton.style.height = '28px'
  refreshButton.style.display = 'flex'
  refreshButton.style.alignItems = 'center'
  refreshButton.style.justifyContent = 'center'
  refreshButton.style.flexShrink = '0'
  refreshButton.style.boxSizing = 'border-box'
  refreshButton.style.lineHeight = '1'
  refreshButton.style.verticalAlign = 'middle'

  navBar.appendChild(backButton)
  navBar.appendChild(forwardButton)
  navBar.appendChild(urlInput)
  navBar.appendChild(refreshButton)

  const iframeContainer = document.createElement('div')
  iframeContainer.style.flex = '1'
  iframeContainer.style.position = 'relative'
  iframeContainer.style.overflow = 'hidden'

  const iframe = document.createElement('iframe')
  iframe.style.width = '100%'
  iframe.style.height = '100%'
  iframe.style.border = 'none'
  iframe.setAttribute('credentialless', '')
  iframe.src = url

  iframeContainer.appendChild(iframe)
  
  if (!hideNavbar) container.appendChild(navBar)
  container.appendChild(iframeContainer)

  const history: string[] = [url]
  let historyIndex = 0

  const updateNavButtons = () => {
    if (!hideNavbar) {
      backButton.disabled = historyIndex <= 0
      backButton.style.opacity = backButton.disabled ? '0.5' : '1'
      forwardButton.disabled = historyIndex >= history.length - 1
      forwardButton.style.opacity = forwardButton.disabled ? '0.5' : '1'
    }
  }

  const navigateTo = (targetUrl: string, addToHistory = true) => {
    try {
      const normalizedUrl = normalizeUrl(targetUrl)
      // Validate the URL, and never let the address bar run script (javascript:, vbscript:) or load a document (data:) in the page's origin
      if (/^(javascript|vbscript|data):$/i.test(new URL(normalizedUrl).protocol)) throw new Error('Unsupported URL scheme')

      if (addToHistory) {
        // Remove forward history if we're navigating to a new URL
        if (historyIndex < history.length - 1) history.splice(historyIndex + 1)

        history.push(normalizedUrl)
        historyIndex = history.length - 1
      }

      iframe.src = new URL(normalizedUrl).href
      if (!hideNavbar) {
        urlInput.value = normalizedUrl
      }
      updateNavButtons()
    } catch (error) {
      kernel.terminal.writeln(chalk.red(`Invalid URL: ${targetUrl}`))
    }
  }

  if (!hideNavbar) {
    const addHoverEffect = (button: HTMLButtonElement) => {
      button.addEventListener('mouseenter', () => {
        if (!button.disabled) {
          button.style.background = '#f0f0f0'
        }
      })
      button.addEventListener('mouseleave', () => {
        button.style.background = '#fff'
      })
    }
    addHoverEffect(backButton)
    addHoverEffect(forwardButton)
    addHoverEffect(refreshButton)

    backButton.addEventListener('click', () => {
      if (historyIndex > 0) {
        historyIndex--
        const targetUrl = history[historyIndex]
        if (targetUrl) {
          iframe.src = targetUrl
          urlInput.value = targetUrl
          updateNavButtons()
        }
      }
    })

    forwardButton.addEventListener('click', () => {
      if (historyIndex < history.length - 1) {
        historyIndex++
        const targetUrl = history[historyIndex]
        if (targetUrl) {
          iframe.src = targetUrl
          urlInput.value = targetUrl
          updateNavButtons()
        }
      }
    })
  }

  if (!hideNavbar) {
    // URL input handler (Enter key or blur)
    const handleUrlSubmit = () => {
      const inputValue = urlInput.value.trim()
      if (inputValue) {
        navigateTo(inputValue)
      }
    }

    urlInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        handleUrlSubmit()
      }
    })

    urlInput.addEventListener('blur', handleUrlSubmit)

    refreshButton.addEventListener('click', () => {
      // Load the page again: its own reload when the frame lets us, otherwise the address it was last sent to
      try { iframe.contentWindow?.location.reload() } catch { navigateTo(history[historyIndex] ?? url, false) }
    })

    // Update URL bar when iframe navigates (for same-origin or when possible)
    iframe.addEventListener('load', () => {
      try {
        // Try to get the current URL from iframe (may fail due to CORS)
        const iframeUrl = iframe.contentWindow?.location.href
        if (iframeUrl && iframeUrl !== urlInput.value) {
          urlInput.value = iframeUrl
          // Only add to history if it's a different URL
          if (iframeUrl !== history[historyIndex]) navigateTo(iframeUrl)
        }
      } catch (e) {
        // CORS: Can't access iframe location, that's okay
        // The URL bar will show what we set it to
      }
      updateNavButtons()
    })
  } else {
    // Still track history even without navbar
    iframe.addEventListener('load', () => {
      try {
        const iframeUrl = iframe.contentWindow?.location.href
        if (iframeUrl && iframeUrl !== history[historyIndex]) {
          navigateTo(iframeUrl, true)
        }
      } catch (e) {
        // CORS: Can't access iframe location
      }
    })
  }

  const win = kernel.windows.create({
    title: url,
    width: Math.floor(window.innerWidth * 0.75),
    height: Math.floor(window.innerHeight * 0.75),
    x: 'center',
    y: 'center',
    onclose: () => false
  })

  win.mount(container)

  // Update window title when URL changes (only if navbar is visible)
  if (!hideNavbar) {
    const updateTitle = () => win.setTitle(urlInput.value)
    urlInput.addEventListener('input', updateTitle)
  }
}
