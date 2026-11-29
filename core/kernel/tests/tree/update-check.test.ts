import { describe, expect, it } from 'vitest'

import { checkForUpdate, updateNotice } from '#lib/update-check.ts'
import { buildId, buildInfo } from '../../vite-plugin-build-info.ts'

const current = { version: '1.0.0', build: 'aaa111' }
const answering = (response: Response | Error) => async () => { if (response instanceof Error) throw response; return response }
const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init)

/** A page that is open when the site is deployed again finds out, and is never wrong about it. */
describe('update check', () => {
  it('finds nothing when the site is the build that is running', async () => {
    expect(await checkForUpdate(current, '/version.json', answering(json({ version: '1.0.0', build: 'aaa111' })))).toEqual({ available: false })
  })

  it('finds a different build, with its version', async () => {
    expect(await checkForUpdate(current, '/version.json', answering(json({ version: '1.0.1', build: 'bbb222' })))).toEqual({ available: true, version: '1.0.1', build: 'bbb222' })
  })

  it('finds a new build of the same version', async () => {
    const found = await checkForUpdate(current, '/version.json', answering(json({ version: '1.0.0', build: 'ccc333' })))
    expect(found).toEqual({ available: true, version: '1.0.0', build: 'ccc333' })
  })

  it('asks the network, not a cache', async () => {
    let init: RequestInit | undefined
    await checkForUpdate(current, '/version.json', async (_url, options) => { init = options; return json({ build: 'x' }) })
    expect(init?.cache).toBe('no-store')
  })

  it('finds nothing, whatever goes wrong', async () => {
    const none = { available: false }
    expect(await checkForUpdate(current, '/version.json', answering(new Response('missing', { status: 404 })))).toEqual(none)
    // a host that answers every address with its home page
    expect(await checkForUpdate(current, '/version.json', answering(new Response('<!doctype html><title>ecmaOS</title>', { status: 200 })))).toEqual(none)
    expect(await checkForUpdate(current, '/version.json', answering(new Error('offline')))).toEqual(none)
    expect(await checkForUpdate(current, '/version.json', answering(json({ version: '2.0.0' })))).toEqual(none)
    expect(await checkForUpdate(current, '/version.json', answering(json({ build: '' })))).toEqual(none)
    expect(await checkForUpdate(current, '/version.json', answering(json(null)))).toEqual(none)
  })

  it('says what to do, and what a reload costs', () => {
    const message = updateNotice(current, { version: '1.0.1', build: 'bbb222' })
    expect(message).toContain('ecmaOS 1.0.1 is available')
    expect(message).toContain('Reload the page')
    expect(message).toContain('files are kept')
    expect(updateNotice(current, { version: '1.0.0', build: 'ccc333' })).toContain('An updated ecmaOS is available')
  })
})

describe('the build that names itself', () => {
  it('writes version.json beside the site', () => {
    const emitted: unknown[] = []
    const plugin = buildInfo('1.0.0', 'aaa111')
    ;(plugin.generateBundle as (this: { emitFile: (file: unknown) => void }) => void).call({ emitFile: file => emitted.push(file) })
    expect(emitted).toEqual([{ type: 'asset', fileName: 'version.json', source: '{"version":"1.0.0","build":"aaa111"}\n' }])
  })

  it('takes the build id from the environment when it is set, and is never empty', () => {
    const before = process.env['ECMAOS_BUILD_ID']
    process.env['ECMAOS_BUILD_ID'] = 'from-env'
    try { expect(buildId()).toBe('from-env') } finally { if (before === undefined) delete process.env['ECMAOS_BUILD_ID']; else process.env['ECMAOS_BUILD_ID'] = before }
    delete process.env['ECMAOS_BUILD_ID']
    expect(buildId().length).toBeGreaterThan(0)
    if (before !== undefined) process.env['ECMAOS_BUILD_ID'] = before
  })
})
