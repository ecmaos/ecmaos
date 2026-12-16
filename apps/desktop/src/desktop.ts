import type { Kernel, WindowId, WindowInfo } from '@ecmaos/types'

import { parseDesktopEntry } from './desktop-entry.js'
import type { DesktopEntry } from './desktop-entry.js'
import { HotZoneWatcher } from './hotzones.js'
import type { HotAction } from './hotzones.js'
import { matchesChord, parseChord } from './keys.js'
import { groupEntries, matchesQuery } from './menu.js'
import { overviewGroups } from './overview.js'
import { WindowSnapper } from './snap.js'
import { DefaultSettings, imageFileName, parseSettings, Presets, serializeSettings, settingsPaths, wallpaperCss } from './settings.js'
import type { DesktopSettings, Wallpaper } from './settings.js'

const TaskbarHeight = 40

const TerminalEntry: DesktopEntry = {
  id: 'terminal', name: 'Terminal', comment: 'A shell in a window', exec: '', terminal: true, categories: ['System', 'TerminalEmulator']
}

const LoginEntry: DesktopEntry = {
  id: 'login', name: 'Login', comment: 'A login prompt in a window, for any user', exec: '', terminal: true, categories: ['System']
}

const ManualEntry: DesktopEntry = {
  id: 'manual', name: 'Manual', comment: 'The manual pages', exec: 'man man', terminal: true, categories: ['System', 'Documentation']
}

const WindowListEntry: DesktopEntry = {
  id: 'windows', name: 'Window list', comment: 'The open windows, by id (wmctrl -l)', exec: 'watch wmctrl -l', terminal: true, categories: ['System', 'Monitor']
}

/** Where a program named in an entry's `Exec` is looked for */
const BinDirectories = ['/bin', '/usr/bin', '/usr/local/bin']

const css = `
#ecmaos-desktop { position: fixed; inset: 0; z-index: 2; overflow: hidden; font-family: system-ui, sans-serif; color: #e8e8e8;
  background: radial-gradient(circle at 30% 20%, #2a3b55 0%, #141a26 60%, #0b0e14 100%); }
/* The taskbar and the menus are not in the wallpaper's layer: the root is a stacking context under the windows (WinBox puts each at
   z-index 10 and up on the body), so what is inside it can never be over a window. This layer is above every window and below the
   machine overlay and the screensaver, and passes the pointer through wherever it holds nothing. */
#ecmaos-desktop-shell { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: system-ui, sans-serif; color: #e8e8e8; }
#ecmaos-desktop-shell > * { pointer-events: auto; }
#ecmaos-desktop-shell .taskbar { position: fixed; left: 0; right: 0; bottom: 0; height: ${TaskbarHeight}px; display: flex; align-items: center; gap: 6px;
  padding: 0 6px; background: rgba(16, 18, 24, 0.96); border-top: 1px solid #2c3140; z-index: 100000; box-sizing: border-box; }
#ecmaos-desktop-shell button { width: auto; min-width: 0; margin: 0; flex: none; font: inherit; color: inherit; background: #232838; border: 1px solid #343b50; border-radius: 4px; padding: 4px 10px; cursor: pointer; }
#ecmaos-desktop-shell button:hover { background: #2d3449; }
#ecmaos-desktop-shell .workspaces { display: flex; gap: 2px; }
#ecmaos-desktop-shell .workspaces button { padding: 4px 8px; min-width: 26px; }
#ecmaos-desktop-shell .workspaces button.current { background: #3a4668; border-color: #5b6aa0; }
#ecmaos-desktop-shell .tasks { flex: 1; display: flex; gap: 4px; overflow: hidden; }
#ecmaos-desktop-shell .tasks button { flex: 0 1 180px; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#ecmaos-desktop-shell .tasks button.focused { background: #3a4668; border-color: #5b6aa0; }
#ecmaos-desktop-shell .tasks button.minimized { opacity: 0.6; }
#ecmaos-desktop-shell .clock { padding: 0 8px; font-variant-numeric: tabular-nums; }
#ecmaos-desktop-shell .menu { position: fixed; left: 6px; bottom: ${TaskbarHeight + 4}px; min-width: 240px; max-height: 60vh; overflow: auto; z-index: 100001;
  background: rgba(20, 23, 32, 0.98); border: 1px solid #343b50; border-radius: 6px; padding: 4px; }
#ecmaos-desktop-shell .menu button { display: block; width: 100%; flex: none; text-align: left; border: 0; background: transparent; padding: 6px 10px; }
#ecmaos-desktop-shell .menu small { display: block; opacity: 0.6; }
#ecmaos-desktop-shell .menu input { display: block; box-sizing: border-box; width: 100%; margin: 0 0 4px; padding: 6px 10px; font: inherit; color: inherit;
  background: #12151d; border: 1px solid #343b50; border-radius: 4px; outline: none; }
#ecmaos-desktop-shell .menu input:focus { border-color: #5b6aa0; }
#ecmaos-desktop-shell .menu button.group { font-weight: 600; }
#ecmaos-desktop-shell .menu button.group::after { content: '\\25B8'; float: right; opacity: 0.6; }
#ecmaos-desktop-shell .menu button.group.open::after { content: '\\25BE'; }
#ecmaos-desktop-shell .menu .members { padding-left: 12px; }
#ecmaos-desktop-shell .menu .empty { padding: 6px 10px; opacity: 0.6; }
#ecmaos-desktop-shell .menu:not(.context) { width: 300px; box-sizing: border-box; }
#ecmaos-desktop-shell .menu.context { left: auto; bottom: auto; min-width: 200px; }
#ecmaos-desktop-shell .snap-preview { position: fixed; z-index: 99999; box-sizing: border-box; pointer-events: none; border: 2px solid #5b6aa0;
  border-radius: 6px; background: rgba(91, 106, 160, 0.25); transition: left 80ms, top 80ms, width 80ms, height 80ms; }
#ecmaos-desktop-shell .snap-preview[hidden] { display: none; }
#ecmaos-desktop-shell .overview { position: fixed; inset: 0 0 ${TaskbarHeight}px 0; z-index: 99998; overflow: auto; padding: 24px; box-sizing: border-box; background: rgba(8, 10, 16, 0.82); }
#ecmaos-desktop-shell .overview h2 { margin: 16px 0 8px; font-size: 14px; font-weight: 600; opacity: 0.7; }
#ecmaos-desktop-shell .overview .cards { display: flex; flex-wrap: wrap; gap: 12px; }
#ecmaos-desktop-shell .overview .cards button { width: 200px; height: 110px; padding: 10px; text-align: left; white-space: normal; overflow: hidden; }
#ecmaos-desktop-shell .overview .cards button.current { border-color: #5b6aa0; background: #3a4668; }
#ecmaos-desktop-shell .overview .cards button small { display: block; opacity: 0.6; margin-top: 4px; }
#ecmaos-desktop-shell .overview .none { opacity: 0.6; }
#ecmaos-desktop-shell .menu hr { border: 0; border-top: 1px solid #343b50; margin: 4px 0; }
`

export interface DesktopOptions {
  kernel: Kernel
  username: string
  /** Called once when the desktop has been taken down */
  onExit: () => void
}

/**
 * The desktop shell: a wallpaper, a taskbar with a launcher, one button per window and a clock. It takes over the page
 * like a virtual console; Alt+Shift+F1 to F8 (or Exit; the keys are `keys.console` in the settings) takes it down and shows the terminal that is underneath.
 */
export class Desktop {
  private readonly _kernel: Kernel
  private readonly _username: string
  private readonly _onExit: () => void
  private readonly _root = document.createElement('div')
  /** The taskbar and the menus, in a layer above every window (the root, with the wallpaper, is under them) */
  private readonly _shell = document.createElement('div')
  private readonly _style = document.createElement('style')
  private readonly _tasks = document.createElement('div')
  private readonly _clock = document.createElement('span')
  private readonly _workspaceButtons = document.createElement('div')
  private _settings: DesktopSettings = { ...DefaultSettings }
  private _imageUrl?: string
  private _menu?: HTMLElement
  private _entries: DesktopEntry[] = []
  private _disposers: Array<() => void> = []
  private _running = false
  private _snapper?: WindowSnapper
  private _overview?: HTMLElement
  /** The windows that Show desktop minimized, to bring back */
  private _minimizedByShowDesktop: WindowId[] = []

  constructor(options: DesktopOptions) {
    this._kernel = options.kernel
    this._username = options.username
    this._onExit = options.onExit
  }

  async start() {
    if (this._running) return
    this._running = true
    this._style.textContent = css
    document.head.appendChild(this._style)
    this._root.id = 'ecmaos-desktop'
    this._shell.id = 'ecmaos-desktop-shell'

    const taskbar = document.createElement('div')
    taskbar.className = 'taskbar'
    const start = document.createElement('button')
    start.textContent = '👽'
    start.title = 'Applications'
    start.setAttribute('aria-label', 'Applications')
    start.onclick = event => { event.stopPropagation(); void this._toggleMenu() }
    this._workspaceButtons.className = 'workspaces'
    this._tasks.className = 'tasks'
    this._clock.className = 'clock'
    const exit = document.createElement('button')
    exit.textContent = 'Exit'
    exit.title = `Return to the terminal (${this._settings.keys.console}+F1)`
    exit.onclick = () => this.stop()
    taskbar.append(start, this._workspaceButtons, this._tasks, this._clock, exit)
    this._shell.append(taskbar)
    document.body.append(this._root, this._shell)

    this._kernel.windows.setWorkarea({ bottom: TaskbarHeight })
    this._kernel.windows.setMinimizeMode('hidden')

    await this._loadSettings()
    exit.title = `Return to the terminal (${this._settings.keys.console}+F1)`
    // With no desktop there is one workspace, so no window is ever left hidden on one nobody can reach
    this._kernel.windows.setWorkspaceCount(this._settings.workspaces)
    this._disposers.push(() => this._kernel.windows.setWorkspaceCount(1))
    await this._applyWallpaper()

    const refresh = () => this._renderTasks()
    for (const event of ['create', 'update', 'focus', 'close'] as const) this._disposers.push(this._kernel.windows.on(event, refresh))
    this._disposers.push(this._kernel.windows.onWorkspace(() => { this._renderWorkspaces(); this._renderTasks() }))
    this._root.addEventListener('contextmenu', event => {
      if (event.target !== this._root) return
      event.preventDefault()
      event.stopPropagation()
      this._wallpaperMenu(event.clientX, event.clientY)
    })
    this._disposers.push(() => this._kernel.windows.setWorkarea({ bottom: 0 }))
    this._disposers.push(() => this._kernel.windows.setMinimizeMode('dock'))

    const closeMenu = () => this._closeMenu()
    this._root.addEventListener('click', closeMenu)
    this._shell.addEventListener('click', closeMenu)
    this._snapper = new WindowSnapper({ windows: this._kernel.windows, root: this._shell })
    this._snapper.start()
    this._disposers.push(() => { this._snapper?.stop(); this._snapper = undefined })

    // Hot corners and edges: none are mapped until the user maps one. A zone is quiet during a drag, while a button is held,
    // and when a window is fullscreen or has taken the pointer (a game)
    const hot = new HotZoneWatcher({
      zones: this._settings.hotZones,
      delay: this._settings.hotDelay,
      run: action => void this._hotAction(action),
      suppressed: () => !!this._snapper?.dragging || !!this._snapper?.pressed || !!document.pointerLockElement
        || this._kernel.windows.list().some(info => info.focused && !info.hidden && info.state === 'fullscreen')
    })
    hot.start()
    this._disposers.push(() => hot.stop())

    // The bindings are the user's to change (`keys` in desktop.json): the browser and the system keep some combinations
    const bindings = this._settings.keys
    const tiles = ([['tileLeft', 'left'], ['tileRight', 'right'], ['tileUp', 'up'], ['tileDown', 'down']] as const)
      .map(([name, direction]) => ({ chord: parseChord(bindings[name])!, direction }))
    const workspace = parseChord(bindings.workspace, { modifiersOnly: true })!
    const workspaceMove = parseChord(bindings.workspaceMove, { modifiersOnly: true })!
    const consoles = parseChord(bindings.console, { modifiersOnly: true })!
    const keys = (event: KeyboardEvent) => {
      const tiling = tiles.find(({ chord }) => matchesChord(event, chord))
      if (tiling) {
        if (this._snapper?.tile(tiling.direction)) { event.preventDefault(); event.stopPropagation() }
        return
      }
      const digit = /^Digit([1-9])$/.exec(event.code)
      const moving = digit && matchesChord(event, workspaceMove)
      if (digit && (moving || matchesChord(event, workspace))) {
        // a workspace is shown; with the second binding the focused window goes there too
        const target = Number(digit[1]) - 1
        if (target >= this._kernel.windows.workspaces) return
        event.preventDefault()
        const focused = moving ? this._kernel.windows.list().find(info => info.focused && !info.hidden) : undefined
        if (focused) this._kernel.windows.moveToWorkspace(focused.id, target)
        this._kernel.windows.switchWorkspace(target)
        if (focused) this._kernel.windows.focus(focused.id)
        return
      }
      const match = /^F([1-8])$/.exec(event.key)
      if (!match || !matchesChord(event, consoles)) return
      event.preventDefault()
      const tty = Number(match[1]) - 1
      this.stop()
      void this._kernel.switchTty(tty).catch(() => {})
    }
    window.addEventListener('keydown', keys, true)
    this._disposers.push(() => window.removeEventListener('keydown', keys, true))

    this._renderWorkspaces()
    this._tickClock()
    const clock = setInterval(() => this._tickClock(), 15000)
    this._disposers.push(() => clearInterval(clock))
    this._renderTasks()
  }

  /** What a hot zone does */
  private async _hotAction(action: HotAction) {
    const { windows } = this._kernel
    switch (action.kind) {
      case 'menu': return void this._toggleMenu()
      case 'overview': return this._toggleOverview()
      case 'show-desktop': return this._showDesktop()
      case 'next-workspace': return windows.switchWorkspace((windows.workspace + 1) % windows.workspaces)
      case 'previous-workspace': return windows.switchWorkspace((windows.workspace - 1 + windows.workspaces) % windows.workspaces)
      case 'launch': {
        const entry = (await this.entries()).find(candidate => candidate.id === action.id)
        if (entry) await this.launch(entry)
        else this._kernel.dom.toast.error(`Hot zone: there is no application ${action.id}`)
      }
    }
  }

  /** Minimizes the windows on the workspace; called again, brings back the ones it minimized that are still minimized */
  private _showDesktop() {
    const { windows } = this._kernel
    const open = windows.list().filter(info => !info.modal && !info.hidden && info.state !== 'minimized')
    if (open.length) {
      this._minimizedByShowDesktop = open.map(info => info.id)
      for (const info of open) windows.update(info.id, { state: 'minimized' })
      return
    }
    const back = new Set(this._minimizedByShowDesktop)
    this._minimizedByShowDesktop = []
    const minimized = windows.list().filter(info => back.has(info.id) && info.state === 'minimized')
    for (const info of minimized) windows.focus(info.id)
  }

  /** Every window by workspace, to pick one; Escape or a click outside closes it */
  private _toggleOverview() {
    if (this._overview) return this._closeOverview()
    this._closeMenu()
    const overview = document.createElement('div')
    overview.className = 'overview'
    overview.onclick = event => { if (event.target === overview || (event.target as HTMLElement).tagName === 'H2') this._closeOverview() }
    const { windows } = this._kernel
    const groups = overviewGroups(windows.list())
    if (!groups.length) overview.append(Object.assign(document.createElement('div'), { className: 'none', textContent: 'No windows are open' }))
    for (const group of groups) {
      const heading = document.createElement('h2')
      heading.textContent = `Workspace ${group.workspace + 1}`
      const cards = document.createElement('div')
      cards.className = 'cards'
      for (const info of [...group.windows].reverse()) {
        const card = document.createElement('button')
        card.textContent = info.title
        if (info.focused && group.workspace === windows.workspace) card.classList.add('current')
        const state = document.createElement('small')
        state.textContent = info.state === 'minimized' ? 'minimized' : ''
        card.appendChild(state)
        card.onclick = () => {
          this._closeOverview()
          if (info.workspace !== windows.workspace) windows.switchWorkspace(info.workspace)
          windows.focus(info.id)
        }
        cards.appendChild(card)
      }
      overview.append(heading, cards)
    }
    this._overview = overview
    this._shell.appendChild(overview)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); this._closeOverview() } }
    window.addEventListener('keydown', escape, true)
    this._overviewEscape = () => window.removeEventListener('keydown', escape, true)
  }

  private _overviewEscape?: () => void

  private _closeOverview() {
    this._overviewEscape?.()
    this._overviewEscape = undefined
    this._overview?.remove()
    this._overview = undefined
  }

  /** Takes the desktop down. Windows that are open stay open, over the terminal */
  stop() {
    if (!this._running) return
    this._running = false
    this._closeMenu()
    this._closeOverview()
    for (const dispose of this._disposers.splice(0)) dispose()
    this._root.remove()
    this._shell.remove()
    this._style.remove()
    if (this._imageUrl) URL.revokeObjectURL(this._imageUrl)
    this._imageUrl = undefined
    this._onExit()
  }

  /**
   * The applications in the menu: Terminal and Login, then every entry under the XDG application directories whose
   * program is here (a program taken out leaves its entry behind), then the system's own
   */
  async entries(): Promise<DesktopEntry[]> {
    const { fs } = this._kernel.filesystem
    const directories = ['/usr/share/applications', '/usr/local/share/applications', `${this._home()}/.local/share/applications`]
    const found = new Map<string, DesktopEntry>()
    for (const directory of directories) {
      let names: string[]
      try { names = await fs.readdir(directory) } catch { continue }
      for (const name of names) {
        if (!name.endsWith('.desktop')) continue
        try {
          const entry = parseDesktopEntry(name.slice(0, -'.desktop'.length), await fs.readFile(`${directory}/${name}`, 'utf-8'))
          // A later directory (the user's) overrides an earlier one
          if (entry) found.set(entry.id, entry)
        } catch { /* unreadable entry */ }
      }
    }
    const here: DesktopEntry[] = []
    for (const entry of found.values()) if (await this._installed(entry)) here.push(entry)
    const builtIn = new Set([ManualEntry.id, WindowListEntry.id])
    return [TerminalEntry, LoginEntry, ...[ManualEntry, WindowListEntry, ...here.filter(entry => !builtIn.has(entry.id))].sort((a, b) => a.name.localeCompare(b.name))]
  }

  /** Whether the program an entry runs exists; one with a shell construct in it is taken to */
  private async _installed(entry: DesktopEntry) {
    const program = entry.exec.split(' ')[0] ?? ''
    if (!program || /[$`"'|&;<>(){}]/.test(program)) return true
    const { fs } = this._kernel.filesystem
    for (const candidate of program.includes('/') ? [program] : BinDirectories.map(directory => `${directory}/${program}`)) {
      if (await fs.exists(candidate)) return true
    }
    return false
  }

  /** Runs an entry: a terminal window for terminal programs, otherwise a program that opens its own windows */
  async launch(entry: DesktopEntry) {
    const options = { username: this._username }
    try {
      if (entry.id === LoginEntry.id) {
        // the prompt runs as root, which is what lets it start a session for whoever logs in
        await this._kernel.openTerminalWindow({ username: 'root', login: true })
      } else if (entry.id === TerminalEntry.id) {
        await this._kernel.openTerminalWindow({ ...options, title: `Terminal - ${this._username}` })
      } else if (entry.terminal) {
        await this._kernel.openTerminalWindow({ ...options, title: entry.name, command: '/bin/ecmash', args: ['-c', entry.exec] })
      } else {
        if (entry.wayland) await this._ensureCompositor()
        void this._kernel.runDetached({ ...options, command: entry.exec, ...(entry.wayland ? { env: this._waylandEnv() } : {}) }).then(code => {
          if (code !== 0) this._kernel.dom.toast.error(`${entry.name} exited with status ${code}`)
        })
      }
    } catch (error) {
      this._kernel.dom.toast.error(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Where `wlcomp` listens for the user, and the environment a Wayland client finds it by */
  private _waylandEnv() {
    const user = [...this._kernel.users.all.values()].find(candidate => candidate.username === this._username)
    return { XDG_RUNTIME_DIR: `/run/user/${user?.uid ?? 0}`, WAYLAND_DISPLAY: 'wayland-0' }
  }

  private _waylandSocket() {
    const { XDG_RUNTIME_DIR, WAYLAND_DISPLAY } = this._waylandEnv()
    return `${XDG_RUNTIME_DIR}/${WAYLAND_DISPLAY}`
  }

  /** Starts the compositor if it is not running, and waits (for up to 5 seconds) until it is listening */
  private async _ensureCompositor() {
    const { fs } = this._kernel.filesystem
    const socket = this._waylandSocket()
    if (await fs.exists(socket)) return
    void this._kernel.runDetached({ username: this._username, command: 'wlcomp', env: this._waylandEnv() }).then(code => {
      if (code !== 0) this._kernel.dom.toast.error(`wlcomp exited with status ${code}`)
    })
    for (let waited = 0; waited < 5000 && !await fs.exists(socket); waited += 100) await new Promise(resolve => setTimeout(resolve, 100))
  }

  private _home() {
    const user = [...this._kernel.users.all.values()].find(candidate => candidate.username === this._username)
    return user?.home || '/root'
  }

  private async _toggleMenu() {
    if (this._menu) return this._closeMenu()
    const menu = document.createElement('div')
    menu.className = 'menu'
    menu.onclick = event => event.stopPropagation()
    this._menu = menu
    this._shell.appendChild(menu)
    const entries = await this.entries()
    if (this._menu !== menu) return

    const search = document.createElement('input')
    search.type = 'search'
    search.placeholder = 'Search applications'
    search.setAttribute('aria-label', 'Search applications')
    const list = document.createElement('div')
    menu.append(search, list)

    const item = (entry: DesktopEntry) => {
      const button = document.createElement('button')
      button.textContent = entry.name
      if (entry.comment) {
        const small = document.createElement('small')
        small.textContent = entry.comment
        button.appendChild(small)
      }
      button.onclick = () => { this._closeMenu(); void this.launch(entry) }
      return button
    }
    const pinned = entries.filter(entry => entry.id === TerminalEntry.id || entry.id === LoginEntry.id)
    const rest = entries.filter(entry => !pinned.includes(entry))
    // one group is open at a time
    const render = () => {
      const query = search.value.trim()
      if (query) {
        const matches = entries.filter(entry => matchesQuery(entry, query))
        list.replaceChildren(...(matches.length ? matches.map(item) : [Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No applications match' })]))
        return
      }
      const children: HTMLElement[] = pinned.map(item)
      const groups = groupEntries(rest)
      if (groups.length) children.push(document.createElement('hr'))
      for (const group of groups) {
        const header = document.createElement('button')
        header.className = group.name === open ? 'group open' : 'group'
        header.textContent = group.name
        header.onclick = () => { open = open === group.name ? undefined : group.name; render() }
        children.push(header)
        if (group.name === open) {
          const members = document.createElement('div')
          members.className = 'members'
          members.append(...group.entries.map(item))
          children.push(members)
        }
      }
      list.replaceChildren(...children)
    }
    let open: string | undefined
    search.oninput = render
    search.onkeydown = event => {
      if (event.key === 'Escape') { event.stopPropagation(); this._closeMenu() }
      else if (event.key === 'Enter') list.querySelector<HTMLButtonElement>('button:not(.group)')?.click()
    }
    render()
    search.focus()
  }

  private _closeMenu() {
    this._menu?.remove()
    this._menu = undefined
  }

  /** The settings file, as the user's; a missing or bad one is the defaults */
  private async _loadSettings() {
    const { fs } = this._kernel.filesystem
    try { this._settings = parseSettings(await fs.readFile(settingsPaths(this._home()).file, 'utf-8')) } catch { this._settings = parseSettings(undefined) }
  }

  private async _saveSettings() {
    const { fs } = this._kernel.filesystem
    const { directory, file } = settingsPaths(this._home())
    try {
      await this._makeDirectories(directory)
      await fs.writeFile(file, serializeSettings(this._settings))
      await this._ownedByUser(file)
    } catch (error) {
      this._kernel.dom.toast.error(`Settings were not saved: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Creates the directories of a path under the user's home, each one the user's */
  private async _makeDirectories(directory: string) {
    const { fs } = this._kernel.filesystem
    const home = this._home()
    let current = home
    for (const part of directory.slice(home.length).split('/').filter(Boolean)) {
      current = `${current}/${part}`
      try { await fs.stat(current) } catch {
        await fs.mkdir(current)
        await this._ownedByUser(current)
      }
    }
  }

  private async _ownedByUser(path: string) {
    const user = [...this._kernel.users.all.values()].find(candidate => candidate.username === this._username)
    if (user) await this._kernel.filesystem.fs.chown(path, user.uid, user.gid)
  }

  private async _applyWallpaper() {
    const wallpaper = this._settings.wallpaper
    if (this._imageUrl) { URL.revokeObjectURL(this._imageUrl); this._imageUrl = undefined }
    if (wallpaper.kind === 'image') {
      try {
        const { fs } = this._kernel.filesystem
        const bytes = await fs.readFile(`${settingsPaths(this._home()).directory}/${wallpaper.file}`)
        this._imageUrl = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: imageType(wallpaper.file) }))
      } catch { /* the file is gone: the default shows */ }
    }
    this._root.style.background = wallpaperCss(wallpaper, this._imageUrl)
  }

  private async _setWallpaper(wallpaper: Wallpaper) {
    this._settings = { ...this._settings, wallpaper }
    await this._applyWallpaper()
    await this._saveSettings()
  }

  /** The menu for the wallpaper: presets, a color and a picture from a file */
  private _wallpaperMenu(x: number, y: number) {
    const items: Array<{ label: string, run?: () => void } | 'separator'> = [
      ...Presets.map(preset => ({ label: preset.name, run: () => void this._setWallpaper({ kind: 'preset', id: preset.id }) })),
      'separator',
      { label: 'Color...', run: () => this._chooseColor() },
      { label: 'Picture...', run: () => this._choosePicture() }
    ]
    this._contextMenu(x, y, items)
  }

  private _chooseColor() {
    const input = document.createElement('input')
    input.type = 'color'
    input.onchange = () => void this._setWallpaper({ kind: 'color', value: input.value })
    input.click()
  }

  private _choosePicture() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async () => {
      const chosen = input.files?.[0]
      if (!chosen) return
      const name = imageFileName(chosen.name)
      if (!name) return this._kernel.dom.toast.error('Pick a picture (png, jpg, gif, webp, avif, bmp or svg)')
      try {
        const { fs } = this._kernel.filesystem
        const { directory } = settingsPaths(this._home())
        await this._makeDirectories(directory)
        for (const old of await fs.readdir(directory)) if (/^wallpaper\./.test(old)) await fs.unlink(`${directory}/${old}`)
        await fs.writeFile(`${directory}/${name}`, new Uint8Array(await chosen.arrayBuffer()))
        await this._ownedByUser(`${directory}/${name}`)
        await this._setWallpaper({ kind: 'image', file: name })
      } catch (error) {
        this._kernel.dom.toast.error(`Wallpaper: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    input.click()
  }

  /** A menu at the pointer; it closes when anything else is clicked */
  private _contextMenu(x: number, y: number, items: Array<{ label: string, run?: () => void } | 'separator'>) {
    this._closeMenu()
    const menu = document.createElement('div')
    menu.className = 'menu context'
    menu.onclick = event => event.stopPropagation()
    menu.oncontextmenu = event => event.preventDefault()
    for (const item of items) {
      if (item === 'separator') { menu.appendChild(document.createElement('hr')); continue }
      const button = document.createElement('button')
      button.textContent = item.label
      button.onclick = () => { this._closeMenu(); item.run?.() }
      menu.appendChild(button)
    }
    this._menu = menu
    this._shell.appendChild(menu)
    const box = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - box.width))}px`
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - TaskbarHeight - box.height))}px`
  }

  private _renderWorkspaces() {
    const { workspaces, workspace } = this._kernel.windows
    const buttons: HTMLButtonElement[] = []
    for (let i = 0; i < workspaces; i++) {
      const button = document.createElement('button')
      button.textContent = String(i + 1)
      button.title = `Workspace ${i + 1} (${this._settings.keys.workspace}+${i + 1})`
      if (i === workspace) button.classList.add('current')
      button.onclick = () => this._kernel.windows.switchWorkspace(i)
      buttons.push(button)
    }
    this._workspaceButtons.replaceChildren(...buttons)
  }

  private _renderTasks() {
    const windows = this._kernel.windows.list().filter(info => !info.modal && !info.hidden)
    this._tasks.replaceChildren(...windows.map(info => this._taskButton(info)))
  }

  private _taskButton(info: WindowInfo) {
    const button = document.createElement('button')
    button.textContent = info.title
    button.title = info.title
    if (info.focused) button.classList.add('focused')
    if (info.state === 'minimized') button.classList.add('minimized')
    button.onclick = () => {
      const current = this._kernel.windows.get(info.id)?.info
      if (current?.focused && current.state !== 'minimized') this._kernel.windows.update(info.id, { state: 'minimized' })
      else this._kernel.windows.focus(info.id)
    }
    button.oncontextmenu = event => {
      event.preventDefault()
      event.stopPropagation()
      const moves = Array.from({ length: this._kernel.windows.workspaces }, (_, i) => ({ label: `Move to workspace ${i + 1}`, run: () => this._kernel.windows.moveToWorkspace(info.id, i) }))
        .filter((_, i) => i !== info.workspace)
      this._contextMenu(event.clientX, event.clientY - 8, [...moves, 'separator', { label: 'Close', run: () => { this._kernel.windows.close(info.id) } }])
    }
    return button
  }

  private _tickClock() {
    this._clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
}

const imageType = (file: string) => ({ svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg' } as Record<string, string>)[file.split('.').pop()?.toLowerCase() ?? ''] ?? `image/${file.split('.').pop()?.toLowerCase() ?? 'png'}`
