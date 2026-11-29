/** The browser an end-to-end run drives: `E2E_BROWSER=chromium|firefox|webkit`, Chromium by default */
export type BrowserName = 'chromium' | 'firefox' | 'webkit'

const asked = process.env['E2E_BROWSER'] ?? 'chromium'
if (asked !== 'chromium' && asked !== 'firefox' && asked !== 'webkit') throw new Error(`E2E_BROWSER must be chromium, firefox or webkit, not ${asked}`)

export const browserName: BrowserName = asked
