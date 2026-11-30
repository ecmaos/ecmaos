import { describe, expect, it } from 'vitest'

import { noRouteNotice, watchNoRoute } from '#lib/no-route.ts'

const exiting = (code: number, argv?: string[]) => {
  const done = Promise.withResolvers<number>()
  return { proc: { exited: done.promise, argv }, exit: () => done.resolve(code) }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** A program refused for want of a gateway is told, on its terminal, how to get one: but only when it then fails. */
describe('no route to another machine', () => {
  it('names the gateway command and says how to start one', () => {
    const text = noRouteNotice('ssh')
    expect(text).toContain('ssh:')
    expect(text).toContain('gateway up USER@HOST')
    expect(text).toContain('--listen --gateway')
    expect(text).toContain('man gateway')
    expect(noRouteNotice()).not.toContain('undefined')
  })

  it('says it when the program fails, with its name', async () => {
    const lines: string[] = []
    const { proc, exit } = exiting(1, ['/usr/bin/dbclient', 'host'])
    watchNoRoute(proc, text => lines.push(text))
    expect(lines).toEqual([])
    exit()
    await settle()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('dbclient:')
  })

  it('says nothing when the program carries on and succeeds', async () => {
    const lines: string[] = []
    const { proc, exit } = exiting(0)
    watchNoRoute(proc, text => lines.push(text))
    exit()
    await settle()
    expect(lines).toEqual([])
  })

  it('says it once, however often the program was refused', async () => {
    const lines: string[] = []
    const { proc, exit } = exiting(2)
    for (let i = 0; i < 5; i++) watchNoRoute(proc, text => lines.push(text))
    exit()
    await settle()
    expect(lines).toHaveLength(1)
  })
})
