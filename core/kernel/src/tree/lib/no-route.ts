/**
 * A browser page cannot open a TCP or UDP connection to another machine, so a connection beyond this one needs a gateway
 * (`gateway up USER@HOST`). Without one the program is refused with `ENETUNREACH`, and what it prints for that is "Network is
 * unreachable", which says nothing about what to do. When such a program then fails, the terminal it is on is told.
 */

/** The programs already looked after, so that one that tries again and again says it once */
const watched = new WeakSet<object>()

export interface NoRouteProcess {
  /** Resolves to the exit code */
  readonly exited: Promise<number>
  readonly argv?: readonly string[]
}

/** The words to a person at the terminal. `command` is what they ran, when known. */
export function noRouteNotice(command?: string): string {
  const who = command ? `${command}: ` : ''
  return `\x1b[33mecmaos: ${who}this page cannot open network connections itself, so it had nowhere to send them. Link a gateway first, as root: \`gateway up USER@HOST[:PORT]\`, to an ecmaOS machine started with \`ecmaos --listen --gateway\` (\`man gateway\`).\x1b[0m`
}

/**
 * Called when `proc` was refused for want of a gateway. If it then exits with a failure, `print` says what to do, once.
 * A program that carries on and exits 0 (it tried a second route, or only probed) is not told anything.
 */
export function watchNoRoute(proc: NoRouteProcess, print: (text: string) => void): void {
  if (watched.has(proc)) return
  watched.add(proc)
  void proc.exited.then(code => {
    if (code === 0) return
    const name = proc.argv?.[0]?.split('/').pop()
    print(noRouteNotice(name))
  }, () => {})
}
