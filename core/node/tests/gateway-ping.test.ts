import { describe, expect, it } from 'vitest'

import { parseNetPing } from '@ecmaos/peer'
import type { Channel, Connection } from '@ecmaos/peer'

import { Gateway, parseRule } from '../src/gateway.ts'
import { parsePing, pingCommand } from '../src/ping.ts'

const linux = `PING 93.184.216.34 (93.184.216.34) 56(84) bytes of data.
64 bytes from 93.184.216.34: icmp_seq=1 ttl=57 time=12.3 ms

--- 93.184.216.34 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
`

describe('reading ping output', () => {
  it('takes the time and TTL from a reply', () => {
    expect(parsePing('93.184.216.34', linux, 0)).toEqual({ ok: true, address: '93.184.216.34', ms: 12.3, ttl: 57 })
    expect(parsePing('1.1.1.1', 'Reply from 1.1.1.1: bytes=32 time<1ms TTL=58', 0)).toMatchObject({ ok: true, ttl: 58, ms: 0.5 })
    expect(parsePing('1.1.1.1', 'Reply from 1.1.1.1: bytes=32 time=14ms TTL=58', 0)).toMatchObject({ ok: true, ms: 14 })
  })

  it('tells a lost echo from an unreachable host and from a host that cannot ping', () => {
    expect(parsePing('192.0.2.1', '1 packets transmitted, 0 received, 100% packet loss', 1)).toMatchObject({ ok: false, error: 'timeout' })
    expect(parsePing('192.0.2.1', 'From 192.0.2.254 icmp_seq=1 Destination Host Unreachable', 1)).toMatchObject({ ok: false, error: 'unreachable', message: 'Destination Host Unreachable' })
    // Windows prints a reply line for an unreachable host and still exits 0
    expect(parsePing('192.0.2.1', 'Reply from 192.0.2.254: Destination host unreachable.', 0)).toMatchObject({ ok: false, error: 'unreachable' })
    expect(parsePing('192.0.2.1', '', 'ENOENT')).toMatchObject({ error: 'unsupported' })
    expect(parsePing('192.0.2.1', '', 2, 'ping: socket: Operation not permitted')).toMatchObject({ error: 'unsupported' })
  })

  it('asks the platform\'s ping for one echo of one address, with no shell', () => {
    expect(pingCommand('linux', '1.2.3.4', 4, 1500)).toEqual({ file: 'ping', args: ['-c', '1', '-n', '-W', '2', '1.2.3.4'] })
    expect(pingCommand('darwin', '1.2.3.4', 4, 1500).args).toContain('1500')
    expect(pingCommand('win32', '::1', 6, 1500)).toEqual({ file: 'ping', args: ['-6', '-n', '1', '-w', '1500', '::1'] })
  })
})

describe('a ping request', () => {
  it('is checked as it comes over the wire', () => {
    expect(parseNetPing({ proto: 'icmp', host: 'example.com' })).toEqual({ proto: 'icmp', host: 'example.com', family: 4, timeout: 2000 })
    expect(parseNetPing({ proto: 'icmp', host: 'a', timeout: 999999 }).timeout).toBe(10_000)
    expect(() => parseNetPing({ proto: 'icmp', host: '-f' })).toThrow(/bad host/)
    expect(() => parseNetPing({ proto: 'icmp', host: 'a b' })).toThrow(/bad host/)
    expect(() => parseNetPing({ proto: 'icmp', host: 'a', family: 5 })).toThrow(/family/)
  })
})

const resolve = async (host: string) => host === 'example.test' ? ['93.184.216.34'] : host === 'inside.test' ? ['10.0.0.5'] : []

describe('the gateway and ICMP', () => {
  it('holds an echo to the same rules as a connection, except that it has no port', async () => {
    const open = new Gateway({ resolve })
    expect(await open.checkPing('example.test', 4)).toBe('93.184.216.34')
    expect(await open.checkPing('93.184.216.34', 4)).toBe('93.184.216.34')
    await expect(open.checkPing('inside.test', 4)).rejects.toThrow(/does not reach/)
    await expect(open.checkPing('127.0.0.1', 4)).rejects.toThrow(/does not reach/)
    await expect(open.checkPing('nowhere.test', 4)).rejects.toThrow(/could not resolve/)

    // a rule with ports does not speak for an echo; an address rule without ports opens a private range
    const ported = new Gateway({ resolve, allow: [parseRule('example.test:443')] })
    await expect(ported.checkPing('example.test', 4)).rejects.toThrow(/not allowed/)
    const wide = new Gateway({ resolve, allow: [parseRule('example.test'), parseRule('10.0.0.0/8')] })
    expect(await wide.checkPing('example.test', 4)).toBe('93.184.216.34')
    expect(await wide.checkPing('inside.test', 4)).toBe('10.0.0.5')
    const denied = new Gateway({ resolve, deny: [parseRule('example.test')] })
    await expect(denied.checkPing('example.test', 4)).rejects.toThrow(/denied/)
    const deniedPort = new Gateway({ resolve, deny: [parseRule('example.test:443')] })
    expect(await deniedPort.checkPing('example.test', 4)).toBe('93.184.216.34')
  })

  function fake(params: Record<string, unknown>) {
    const sent: unknown[] = []
    let closed = false
    const channel = { params, send: (message: unknown) => { sent.push(message) }, close: () => { closed = true } } as unknown as Channel
    return { channel, sent, closed: () => closed, connection: {} as Connection }
  }

  it('sends one echo for the guest and says what came of it', async () => {
    const calls: string[] = []
    const gateway = new Gateway({ resolve, ping: async (address, family, timeout) => { calls.push(`${address} ${family} ${timeout}`); return { ok: true, address, ms: 9.5, ttl: 55 } } })
    const one = fake({ proto: 'icmp', host: 'example.test', timeout: 1500 })
    await gateway.serve(one.connection, one.channel, 'root')
    expect(calls).toEqual(['93.184.216.34 4 1500'])
    expect(one.sent).toEqual([{ op: 'echo', ok: true, address: '93.184.216.34', ms: 9.5, ttl: 55 }])
    expect(one.closed()).toBe(true)
  })

  it('refuses when ICMP is off, when the host may not ping, and when the policy says no', async () => {
    const off = new Gateway({ resolve, icmp: false, ping: async address => ({ ok: true, address, ms: 1 }) })
    await expect(off.serve({} as Connection, fake({ proto: 'icmp', host: 'example.test' }).channel, 'root')).rejects.toMatchObject({ code: 'unsupported' })
    const cannot = new Gateway({ resolve, ping: async address => ({ ok: false, address, error: 'unsupported', message: 'this host has no ping program' }) })
    await expect(cannot.serve({} as Connection, fake({ proto: 'icmp', host: 'example.test' }).channel, 'root')).rejects.toMatchObject({ code: 'unsupported' })
    const open = new Gateway({ resolve, ping: async address => ({ ok: true, address, ms: 1 }) })
    await expect(open.serve({} as Connection, fake({ proto: 'icmp', host: 'inside.test' }).channel, 'root')).rejects.toMatchObject({ code: 'refused' })
    await expect(open.serve({} as Connection, fake({ proto: 'icmp', host: 'example.test' }).channel, 'somebody')).rejects.toThrow(/may not use/)
  })

  it('limits the echoes in flight for one login', async () => {
    let release!: () => void
    const held = new Promise<void>(done => { release = done })
    const gateway = new Gateway({ resolve, ping: async address => { await held; return { ok: true, address, ms: 1 } } })
    const connection = {} as Connection
    const running = Array.from({ length: 4 }, () => gateway.serve(connection, fake({ proto: 'icmp', host: 'example.test' }).channel, 'root'))
    await new Promise(done => setTimeout(done, 20))
    await expect(gateway.serve(connection, fake({ proto: 'icmp', host: 'example.test' }).channel, 'root')).rejects.toMatchObject({ code: 'limit' })
    release()
    await Promise.all(running)
  })
})
