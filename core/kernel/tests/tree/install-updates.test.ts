import { beforeAll, describe, expect, it } from 'vitest'

// the command's modules read the syscalls they run on when they load; this one never calls them
let latestOf: (registry: unknown, entries: unknown[], warn: (message: string) => void) => Promise<Record<string, { latest: string }>>
beforeAll(async () => {
  (globalThis as { ecmaosSyscalls?: unknown }).ecmaosSyscalls = new Proxy({}, { get: () => () => undefined })
  // @ts-expect-error: a plain module of the command
  ;({ latestOf } = await import('../../src/bin/commands/lib/install/updates.mjs'))
})

const missing = (name: string) => Object.assign(new Error(`${name}: no such package in http://localhost:4873`), { missing: true })

/** `apt update` asks the registry about everything installed; a program a boot recorded is the catalog's own copy */
describe('latestOf', () => {
  const registry = {
    metadata: async (name: string) => {
      if (name === '@ecmaos-apps/jq') return { 'dist-tags': { latest: '1.8.0' } }
      throw missing(name)
    }
  }

  it('does not warn about a seeded program the registry does not have', async () => {
    const warnings: string[] = []
    const entries = [{ name: '@ecmaos-apps/bash', version: '5.3.0', seeded: true }, { name: '@ecmaos-apps/jq', version: '1.7.0', seeded: true }]
    const latest = await latestOf(registry, entries, (message: string) => warnings.push(message))
    expect(warnings).toEqual([])
    expect(latest['@ecmaos-apps/jq'].latest).toBe('1.8.0')
  })

  it('does not warn about a seeded program whose lookup failed as a network error, which is how a browser sees npm\'s 404', async () => {
    const warnings: string[] = []
    const blocked = { metadata: async () => { throw new TypeError('Failed to fetch') } }
    await latestOf(blocked, [{ name: '@ecmaos-apps/bash', version: '5.3.0', seeded: true }], (message: string) => warnings.push(message))
    expect(warnings).toEqual([])
    await latestOf(blocked, [{ name: 'left-pad', version: '1.0.0' }], (message: string) => warnings.push(message))
    expect(warnings).toEqual(['left-pad: Failed to fetch'])
  })

  it('still warns about an installed package the registry does not have', async () => {
    const warnings: string[] = []
    await latestOf(registry, [{ name: 'left-pad', version: '1.0.0' }], (message: string) => warnings.push(message))
    expect(warnings).toEqual(['left-pad: left-pad: no such package in http://localhost:4873'])
  })
})
