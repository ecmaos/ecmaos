import dgram from 'node:dgram'
import dns from 'node:dns'
import net, { BlockList, isIP } from 'node:net'
import type { Socket } from 'node:net'

import { MaxDatagram, datagram, datagramOf, formatEndpoint, NetChannel, parseEndpoint, parseNetListen, parseNetLookup, parseNetPing, parseNetTarget, peerDatagram, peerDatagramOf, PeerError } from '@ecmaos/peer'
import type { NetTarget, PingResult } from '@ecmaos/peer'
import type { Channel, Connection } from '@ecmaos/peer'

import { systemPing } from './ping.ts'
import type { SystemPing } from './ping.ts'

/**
 * The network gateway: lets a machine that logs in to this host reach the network through it, one outbound flow per `net`
 * channel. A gateway is an open proxy for everyone who can log in, so it is off unless asked for, closed by default
 * (nothing on this host's own surroundings can be reached), and says in its log who went where.
 */

/** Where nothing may be reached unless a rule names the address: this host, its neighbours, metadata services, multicast */
const Blocked = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) Blocked.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) Blocked.addSubnet(address, prefix, 'ipv6')

export interface Rule {
  /** The rule as written, for messages */
  text: string
  /** A host name pattern (`*` matches anything), matched against the name asked for */
  name?: RegExp
  /** An address or network, matched against what the name resolved to */
  addresses?: BlockList
  ports?: Array<[number, number]>
}

const portsOf = (text: string): Array<[number, number]> => {
  const ranges: Array<[number, number]> = []
  for (const part of text.split(',')) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part)
    const low = match ? Number(match[1]) : NaN
    const high = match ? Number(match[2] ?? match[1]) : NaN
    if (!match || low < 1 || high > 65535 || low > high) throw new Error(`bad port list '${text}'`)
    ranges.push([low, high])
  }
  return ranges
}

/** `TARGET[:PORTS]`: TARGET is a host name pattern, an address, or an address/prefix (in brackets for IPv6 with ports) */
export function parseRule(text: string): Rule {
  let target = text.trim()
  let ports: Array<[number, number]> | undefined
  if (target.startsWith('[')) {
    const end = target.indexOf(']')
    if (end === -1) throw new Error(`bad rule '${text}'`)
    const rest = target.slice(end + 1)
    if (rest) {
      if (!rest.startsWith(':')) throw new Error(`bad rule '${text}'`)
      ports = portsOf(rest.slice(1))
    }
    target = target.slice(1, end)
  } else {
    const colon = target.lastIndexOf(':')
    if (colon !== -1 && target.indexOf(':') === colon && /^[\d,-]+$/.test(target.slice(colon + 1))) {
      ports = portsOf(target.slice(colon + 1))
      target = target.slice(0, colon)
    }
  }
  if (!target) throw new Error(`bad rule '${text}'`)

  const [base, prefix] = target.split('/') as [string, string | undefined]
  const family = isIP(base)
  if (family) {
    const bits = prefix === undefined ? (family === 4 ? 32 : 128) : Number(prefix)
    if (!Number.isInteger(bits) || bits < 0 || bits > (family === 4 ? 32 : 128)) throw new Error(`bad prefix in '${text}'`)
    const addresses = new BlockList()
    addresses.addSubnet(base, bits, family === 4 ? 'ipv4' : 'ipv6')
    return { text, addresses, ports }
  }
  if (prefix !== undefined || !/^[A-Za-z0-9*._-]+$/.test(target)) throw new Error(`bad rule '${text}'`)
  const pattern = target.toLowerCase().replace(/\.$/, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return { text, name: new RegExp(`^${pattern}$`), ports }
}

const inPorts = (rule: Rule, port: number) => !rule.ports || rule.ports.some(([low, high]) => port >= low && port <= high)
const family = (address: string) => isIP(address) === 6 ? 'ipv6' : 'ipv4'

/** `::ffff:10.0.0.1` is the IPv4 address inside it: blocking one must block the other */
const plain = (address: string) => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address

function ruleMatches(rule: Rule, host: string, addresses: string[], port: number): boolean {
  if (!inPorts(rule, port)) return false
  if (rule.name) return rule.name.test(host)
  return addresses.some(address => rule.addresses!.check(plain(address), family(plain(address))))
}

/** Echoes in flight at once, per login */
const MaxPings = 4

/** Datagrams a UDP listener passes to the guest per second; the rest are dropped, as UDP allows */
const MaxDatagramsPerSecond = 500
/** Peers a UDP listener remembers to answer, and how long after hearing from one it will still send to it (ms) */
const MaxUdpPeers = 256
const UdpReplyWindow = 120_000

/** What a guest may ask this host to listen on for it. Absent means no guest can open a port. */
export interface ListenOptions {
  /** The ports a guest may open (the port on this host, not the guest's own) */
  ports: Array<[number, number]>
  /** Where they are opened (default 127.0.0.1, so only this host can reach them; anything wider is the operator's say) */
  address?: string
  /** Most listeners at once, per connection (default 4) */
  maxListeners?: number
  /** Most incoming connections at once, per listener (default 16) */
  maxInbound?: number
  /** Who may connect, as addresses or networks (`10.0.0.0/8`); anyone else is dropped. Absent means anyone who can reach the bind address. */
  allow?: Rule[]
}

/** `PORTS` as `--gateway-listen` takes them: `8000-8099,9000` */
export const parsePorts = portsOf

export interface GatewayOptions {
  /** Let guests open ports on this host (see {@link ListenOptions}) */
  listen?: ListenOptions
  /** How a listening socket is made; replaced in tests */
  server?: () => net.Server
  /** Guest users who may use it (default: root) */
  users?: string[]
  /** If any are given, only destinations one of them matches are reachable; they are also what lets a blocked address through */
  allow?: Rule[]
  /** Never reachable, whatever else says so */
  deny?: Rule[]
  /** Most flows at once, per connection (default 32) */
  maxFlows?: number
  /** Close a flow that has carried nothing in either direction for this long, ms (default 5 minutes) */
  idleMs?: number
  /** Where a name resolves; replaced in tests */
  resolve?: (host: string) => Promise<string[]>
  /** Where a name resolves for a given family (lookups for the guest); replaced in tests. Defaults to `resolve` for IPv4. */
  resolveFamily?: (host: string, family: 4 | 6) => Promise<string[]>
  /** How a flow is connected; replaced in tests */
  connect?: (address: string, port: number) => Socket
  /** How a UDP flow's socket is made; replaced in tests */
  udp?: (type: 'udp4' | 'udp6') => dgram.Socket
  /** Let guests send ICMP echoes (`ping`) through this host (default true). Subject to the same rules as everything else. */
  icmp?: boolean
  /** How an echo is sent; replaced in tests. Defaults to this host's own `ping` program. */
  ping?: SystemPing
  log?: (text: string) => void
}

const defaultResolveFamily = async (host: string, family: 4 | 6) => (await dns.promises.lookup(host, { all: true, family })).map(entry => entry.address)

const defaultResolve = async (host: string) => (await dns.promises.lookup(host, { all: true })).map(entry => entry.address)

export class Gateway {
  readonly users: string[]
  private readonly _allow: Rule[]
  private readonly _deny: Rule[]
  private readonly _maxFlows: number
  private readonly _idleMs: number
  private readonly _resolve: (host: string) => Promise<string[]>
  private readonly _resolveFamily: (host: string, family: 4 | 6) => Promise<string[]>
  private readonly _connect: (address: string, port: number) => Socket
  private readonly _udp: (type: 'udp4' | 'udp6') => dgram.Socket
  private readonly _icmp: boolean
  private readonly _ping: SystemPing
  private readonly _pings = new WeakMap<Connection, number>()
  private readonly _log: (text: string) => void
  private readonly _listen?: ListenOptions
  private readonly _server: () => net.Server
  private readonly _listeners = new WeakMap<Connection, number>()
  private _nextListener = 1
  private readonly _flows = new WeakMap<Connection, number>()

  constructor(options: GatewayOptions = {}) {
    this.users = options.users ?? ['root']
    this._allow = options.allow ?? []
    this._deny = options.deny ?? []
    this._maxFlows = options.maxFlows ?? 32
    this._idleMs = options.idleMs ?? 5 * 60_000
    this._resolve = options.resolve ?? defaultResolve
    this._resolveFamily = options.resolveFamily ?? (options.resolve ? async (host, family) => (await options.resolve!(host)).filter(address => isIP(address) === family) : defaultResolveFamily)
    this._connect = options.connect ?? ((address, port) => net.connect({ host: address, port, allowHalfOpen: true }))
    this._udp = options.udp ?? (type => dgram.createSocket(type))
    this._icmp = options.icmp ?? true
    this._ping = options.ping ?? systemPing
    this._log = options.log ?? (() => {})
    this._listen = options.listen
    this._server = options.server ?? (() => net.createServer({ allowHalfOpen: true }))
  }

  /**
   * The address to connect to for `host:port`, or why not. Every address the name resolves to is checked, and the
   * connection goes to a checked address itself, so a name that answers differently the second time cannot get past it.
   */
  async check(host: string, port: number): Promise<string> {
    const name = host.toLowerCase().replace(/\.$/, '')
    let addresses: string[]
    if (isIP(name)) addresses = [name]
    else {
      try { addresses = await this._resolve(name) } catch { throw new PeerError('refused', `could not resolve ${host}`) }
      if (addresses.length === 0) throw new PeerError('refused', `could not resolve ${host}`)
    }

    const denied = this._deny.find(rule => ruleMatches(rule, name, addresses, port))
    if (denied) throw new PeerError('refused', `${host}:${port} is denied by the gateway (${denied.text})`)

    // A blocked address is reachable only when a rule names an address range that holds it, not by a name that points there
    for (const address of addresses) {
      if (!Blocked.check(plain(address), family(plain(address)))) continue
      const named = this._allow.some(rule => !rule.name && inPorts(rule, port) && rule.addresses!.check(plain(address), family(plain(address))))
      if (!named) throw new PeerError('refused', `${host} is ${address}, which this gateway does not reach`)
    }

    if (this._allow.length > 0 && !this._allow.some(rule => ruleMatches(rule, name, addresses, port))) {
      throw new PeerError('refused', `${host}:${port} is not allowed by the gateway`)
    }
    return addresses[0]!
  }

  /**
   * The addresses of `host` this gateway is willing to hand to a guest. The guest then connects by address, and that is
   * checked again, so this is about not exposing this host's surroundings through names: an address in a blocked range is
   * left out unless a rule names an address range that holds it (a name rule never opens one), as is anything a deny rule
   * without ports covers. With allow rules, the name or one of its addresses must match one of them (ports are not known yet).
   */
  async lookup(host: string, family: 4 | 6): Promise<string[]> {
    const name = host.toLowerCase().replace(/\.$/, '')
    let addresses: string[]
    if (isIP(name)) addresses = isIP(name) === family ? [name] : []
    else {
      try { addresses = await this._resolveFamily(name, family) } catch { throw new PeerError('refused', `could not resolve ${host}`) }
    }
    if (addresses.length === 0) throw new PeerError('refused', `could not resolve ${host}`)

    const everywhere = (rule: Rule) => !rule.ports
    if (this._deny.some(rule => everywhere(rule) && ruleMatches(rule, name, addresses, 0))) throw new PeerError('refused', `${host} is denied by the gateway`)
    if (this._allow.length > 0 && !this._allow.some(rule => ruleMatches({ ...rule, ports: undefined }, name, addresses, 0))) throw new PeerError('refused', `${host} is not allowed by the gateway`)

    const reachable = addresses.filter(address => {
      const bare = plain(address)
      if (this._deny.some(rule => everywhere(rule) && !rule.name && rule.addresses!.check(bare, family === 4 ? 'ipv4' : 'ipv6'))) return false
      if (!Blocked.check(bare, family === 4 ? 'ipv4' : 'ipv6')) return true
      return this._allow.some(rule => !rule.name && rule.addresses!.check(bare, family === 4 ? 'ipv4' : 'ipv6'))
    })
    if (reachable.length === 0) throw new PeerError('refused', `${host} is ${addresses[0]}, which this gateway does not reach`)
    return reachable
  }

  /**
   * The address an echo to `host` may go to, or why not. An echo has no port, so only rules without ports speak for it:
   * a deny rule without ports covers it, and with allow rules one without ports must match (`example.com:443` lets a
   * guest connect to port 443, not ping the host). Blocked ranges stay blocked unless an address rule without ports names them.
   */
  async checkPing(host: string, family: 4 | 6): Promise<string> {
    const name = host.toLowerCase().replace(/\.$/, '')
    let addresses: string[]
    if (isIP(name)) addresses = isIP(name) === family ? [name] : []
    else {
      try { addresses = await this._resolveFamily(name, family) } catch { throw new PeerError('refused', `could not resolve ${host}`) }
    }
    if (addresses.length === 0) throw new PeerError('refused', `could not resolve ${host}`)

    const portless = (rule: Rule) => !rule.ports
    const denied = this._deny.find(rule => portless(rule) && ruleMatches(rule, name, addresses, 0))
    if (denied) throw new PeerError('refused', `${host} is denied by the gateway (${denied.text})`)
    if (this._allow.length > 0 && !this._allow.some(rule => portless(rule) && ruleMatches(rule, name, addresses, 0))) throw new PeerError('refused', `${host} is not allowed by the gateway`)

    const kind = family === 4 ? 'ipv4' : 'ipv6'
    const reachable = addresses.find(address => {
      const bare = plain(address)
      if (this._deny.some(rule => portless(rule) && !rule.name && rule.addresses!.check(bare, kind))) return false
      if (!Blocked.check(bare, kind)) return true
      return this._allow.some(rule => portless(rule) && !rule.name && rule.addresses!.check(bare, kind))
    })
    if (!reachable) throw new PeerError('refused', `${host} is ${addresses[0]}, which this gateway does not reach`)
    return reachable
  }

  /** Answers one ping channel: one echo, then the answer in one message and the channel closes */
  private async echo(connection: Connection, channel: Channel, user: string): Promise<void> {
    if (!this._icmp) throw new PeerError('unsupported', 'this gateway does not send ICMP echoes')
    const request = parseNetPing(channel.params)
    const open = this._pings.get(connection) ?? 0
    if (open >= MaxPings) throw new PeerError('limit', `too many echoes at once (${MaxPings})`)
    // the slot is taken before anything is awaited, so echoes asked for together cannot all see it free
    this._pings.set(connection, open + 1)
    let result: PingResult
    let address: string
    try {
      try { address = await this.checkPing(request.host, request.family) } catch (error) {
        this._log(`${user} ping ${request.host} refused: ${error instanceof Error ? error.message : String(error)}`)
        throw error
      }
      result = await this._ping(address, request.family, request.timeout)
    } finally { this._pings.set(connection, (this._pings.get(connection) ?? 1) - 1) }
    if (result.error === 'unsupported') {
      this._log(`${user} ping ${request.host} (${address}): ${result.message ?? 'not supported on this host'}`)
      throw new PeerError('unsupported', result.message ?? 'this host cannot send ICMP echoes')
    }
    this._log(`${user} ping ${request.host} (${address}) ${result.ok ? `${result.ms?.toFixed(1)} ms` : result.error ?? 'lost'}`)
    channel.send({ op: 'echo', ...result, address })
    channel.close()
  }

  /** Answers one lookup channel: the addresses in one message, then the channel closes */
  private async answer(channel: Channel, user: string): Promise<void> {
    const request = parseNetLookup(channel.params)
    try {
      const addresses = await this.lookup(request.name, request.family)
      this._log(`${user} lookup ${request.name} -> ${addresses.join(', ')}`)
      channel.send({ op: 'resolved', addresses })
      channel.close()
    } catch (error) {
      this._log(`${user} lookup ${request.name} refused: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  }

  /** Serves one `net` channel for `user`. Throwing refuses it. */
  async serve(connection: Connection, channel: Channel, user: string): Promise<void> {
    if (!this.users.includes(user)) throw new PeerError('refused', `${user} may not use this gateway`)
    if (channel.params && typeof channel.params === 'object' && !Array.isArray(channel.params) && !(channel.params instanceof Uint8Array) && channel.params['proto'] === 'dns') return this.answer(channel, user)
    if (channel.params && typeof channel.params === 'object' && !Array.isArray(channel.params) && !(channel.params instanceof Uint8Array) && channel.params['proto'] === 'icmp') return this.echo(connection, channel, user)
    if (channel.params && typeof channel.params === 'object' && !Array.isArray(channel.params) && !(channel.params instanceof Uint8Array) && channel.params['proto'] === 'listen') return this.listenFor(connection, channel, user)
    const target = parseNetTarget(channel.params)
    const open = this._flows.get(connection) ?? 0
    if (open >= this._maxFlows) throw new PeerError('limit', `too many flows (${this._maxFlows})`)

    let address: string
    try { address = await this.check(target.host, target.port) } catch (error) {
      this._log(`${user} -> ${target.host}:${target.port} refused: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }

    if (target.proto === 'udp') return this.serveDatagrams(connection, channel, user, target, address, open)

    this._flows.set(connection, open + 1)
    channel.manualCredit = true
    const socket = this._connect(address, target.port)
    let sent = 0
    let received = 0
    let finished = false
    const finish = (error?: PeerError) => {
      if (finished) return
      finished = true
      this._flows.set(connection, (this._flows.get(connection) ?? 1) - 1)
      this._log(`${user} -> ${target.host}:${target.port} closed (${received} bytes out, ${sent} in)`)
      clearTimeout(timer)
      socket.destroy()
      channel.close(error)
    }
    let timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs)
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs) }

    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve())
      socket.once('error', error => reject(new PeerError('refused', `${target.host}:${target.port}: ${(error as NodeJS.ErrnoException).code ?? error.message}`)))
    }).catch(error => {
      this._log(`${user} -> ${target.host}:${target.port} failed: ${error.message}`)
      this._flows.set(connection, (this._flows.get(connection) ?? 1) - 1)
      finished = true
      clearTimeout(timer)
      socket.destroy()
      throw error
    })
    this._log(`${user} -> ${target.host}:${target.port} (${address}) opened`)
    socket.on('error', () => finish())

    channel.send({ op: 'connected', address, port: target.port })
    channel.onMessage = message => {
      if (message && typeof message === 'object' && !(message instanceof Uint8Array) && !Array.isArray(message) && message['op'] === 'eof') socket.end()
    }
    channel.onData = data => {
      received += data.length
      alive()
      socket.write(data, () => channel.grant(data.length))
    }
    // 'end' follows the last chunk at once even while paused, so the end is sent only after the chunk before it has gone
    let written: Promise<void> = Promise.resolve()
    socket.on('data', chunk => {
      sent += chunk.length
      alive()
      socket.pause()
      written = channel.write(chunk)
      written.then(() => socket.resume(), () => finish())
    })
    socket.on('end', () => { written.then(() => { try { channel.send({ op: 'eof' }) } catch { /* already closed */ } }, () => {}) })
    socket.on('close', () => finish())
    void channel.done.then(() => finish())
  }

  /**
   * Opens a port on this host for the guest and forwards each connection to it back over the link, one channel the host
   * opens per connection. The channel the guest asked on is the listener's lifetime: closing it (or the link) closes the port.
   */
  private async listenFor(connection: Connection, channel: Channel, user: string): Promise<void> {
    const request = parseNetListen(channel.params)
    const listen = this._listen
    const refuse = (message: string): never => {
      this._log(`${user} listen ${request.as} refused: ${message}`)
      throw new PeerError('refused', message)
    }
    if (!listen) return refuse('this gateway does not open ports')
    if (!listen.ports.some(([low, high]) => request.as >= low && request.as <= high)) return refuse(`port ${request.as} is not one this gateway opens`)
    const held = this._listeners.get(connection) ?? 0
    if (held >= (listen.maxListeners ?? 4)) throw new PeerError('limit', `too many listeners (${listen.maxListeners ?? 4})`)

    const address = listen.address ?? '127.0.0.1'
    const id = this._nextListener++
    if (request.udp) return this.listenDatagrams(connection, channel, user, { id, address, as: request.as, port: request.port, allow: listen.allow, held })
    const maxInbound = listen.maxInbound ?? 16
    const server = this._server()
    let inbound = 0
    let closed = false
    const stop = () => {
      if (closed) return
      closed = true
      this._listeners.set(connection, (this._listeners.get(connection) ?? 1) - 1)
      this._log(`${user} listen ${address}:${request.as} closed`)
      try { server.close() } catch { /* never listening */ }
      channel.close()
    }

    server.on('connection', socket => {
      const remote = plain(socket.remoteAddress ?? 'unknown')
      const peer = formatEndpoint(remote, socket.remotePort ?? 0)
      if (listen.allow && !listen.allow.some(rule => rule.addresses && isIP(remote) && rule.addresses.check(remote, family(remote)))) {
        this._log(`${user} listen ${address}:${request.as} dropped ${peer} (not in the allowed list)`)
        socket.destroy()
        return
      }
      if (inbound >= maxInbound) { this._log(`${user} listen ${address}:${request.as} dropped ${peer} (${maxInbound} connections open)`); socket.destroy(); return }
      inbound++
      void this.forwardInbound(connection, socket, { id, peer, port: request.as, user }, () => { inbound-- })
    })

    this._listeners.set(connection, held + 1)
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(request.as, address, () => resolve())
      })
    } catch (error) {
      this._listeners.set(connection, (this._listeners.get(connection) ?? 1) - 1)
      closed = true
      try { server.close() } catch { /* never listening */ }
      return refuse(`${address}:${request.as}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`)
    }
    server.on('error', () => stop())
    const bound = server.address()
    const port = bound && typeof bound === 'object' ? bound.port : request.as
    this._log(`${user} listening on ${address}:${port} for guest port ${request.port}`)
    channel.send({ op: 'listening', id, address, port })
    void channel.done.then(() => stop())
  }

  /**
   * The datagram form of {@link listenFor}: one UDP socket on this host. Whatever arrives goes to the guest as a `{ op: 'd', data, peer }`
   * message on the listener's channel; the guest's replies come back the same way. A reply goes only to a peer that sent something
   * lately (so the guest cannot use this to reach arbitrary addresses, which the outbound rules decide), and the rate in is capped.
   */
  private listenDatagrams(connection: Connection, channel: Channel, user: string, info: { id: number, address: string, as: number, port: number, allow?: Rule[], held: number }): Promise<void> {
    const { address, allow } = info
    const label = `${user} listen udp ${address}:${info.as}`
    const heard = new Map<string, number>()
    const socket = this._udp(isIP(address) === 6 ? 'udp6' : 'udp4')
    let closed = false
    let windowStart = Date.now()
    let inWindow = 0
    const stop = () => {
      if (closed) return
      closed = true
      this._listeners.set(connection, (this._listeners.get(connection) ?? 1) - 1)
      this._log(`${label} closed`)
      try { socket.close() } catch { /* never bound */ }
      channel.close()
    }

    socket.on('message', (data, remote) => {
      const from = plain(remote.address)
      const peer = formatEndpoint(from, remote.port)
      if (!isIP(from)) return
      if (allow && !allow.some(rule => rule.addresses?.check(from, family(from)))) { this._log(`${label} dropped ${peer} (not in the allowed list)`); return }
      const now = Date.now()
      if (now - windowStart >= 1000) { windowStart = now; inWindow = 0 }
      if (++inWindow > MaxDatagramsPerSecond) return
      if (!heard.has(peer) && heard.size >= MaxUdpPeers) heard.delete(heard.keys().next().value as string)
      heard.delete(peer)
      heard.set(peer, now)
      if (data.length > MaxDatagram) return
      try { channel.send(peerDatagram(new Uint8Array(data), peer)) } catch { /* the link is going away */ }
    })
    channel.onMessage = message => {
      const reply = peerDatagramOf(message)
      if (!reply) return
      const seen = heard.get(reply.peer)
      if (seen === undefined || Date.now() - seen > UdpReplyWindow) { this._log(`${label} reply to ${reply.peer} refused (it has not sent lately)`); return }
      const to = parseEndpoint(reply.peer)
      if (!to) return
      // a socket bound to an IPv6 address answers an IPv4 peer by its mapped address
      const target = isIP(address) === 6 && isIP(to.address) === 4 ? `::ffff:${to.address}` : to.address
      socket.send(reply.data, to.port, target, error => { if (error) this._log(`${label} reply failed: ${(error as NodeJS.ErrnoException).code ?? error.message}`) })
    }

    this._listeners.set(connection, info.held + 1)
    return new Promise<void>((resolve, reject) => {
      const fail = (error: Error) => {
        closed = true
        this._listeners.set(connection, (this._listeners.get(connection) ?? 1) - 1)
        try { socket.close() } catch { /* never bound */ }
        this._log(`${label} refused: ${(error as NodeJS.ErrnoException).code ?? error.message}`)
        reject(new PeerError('refused', `${address}:${info.as}: ${(error as NodeJS.ErrnoException).code ?? error.message}`))
      }
      socket.once('error', fail)
      socket.bind(info.as, address, () => {
        socket.removeListener('error', fail)
        socket.on('error', () => stop())
        const bound = socket.address()
        const port = bound.port
        this._log(`${user} listening on udp ${address}:${port} for guest port ${info.port}`)
        channel.send({ op: 'listening', id: info.id, address, port })
        void channel.done.then(() => stop())
        resolve()
      })
    })
  }

  /** One accepted connection: announce it to the guest on a channel of its own and carry bytes both ways until either side ends */
  private async forwardInbound(connection: Connection, socket: Socket, info: { id: number, peer: string, port: number, user: string }, release: () => void): Promise<void> {
    const label = `${info.user} listen ${info.port} <- ${info.peer}`
    let channel: Channel | undefined
    let finished = false
    let sent = 0
    let received = 0
    const finish = (error?: PeerError) => {
      if (finished) return
      finished = true
      release()
      clearTimeout(timer)
      this._log(`${label} closed (${received} bytes in, ${sent} out)`)
      socket.destroy()
      channel?.close(error)
    }
    let timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs)
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs) }
    socket.pause()
    socket.on('error', () => finish())
    socket.on('close', () => finish())
    try {
      channel = await connection.open(NetChannel, { params: { proto: 'accept', id: info.id, peer: info.peer }, timeout: 20_000 })
    } catch (error) {
      this._log(`${label} refused by the guest: ${error instanceof Error ? error.message : String(error)}`)
      finish()
      return
    }
    if (finished) { channel.close(); return }
    this._log(`${label} opened`)
    channel.manualCredit = true
    channel.onMessage = message => {
      if (message && typeof message === 'object' && !(message instanceof Uint8Array) && !Array.isArray(message) && message['op'] === 'eof') socket.end()
    }
    channel.onData = data => {
      sent += data.length
      alive()
      socket.write(data, () => channel!.grant(data.length))
    }
    // 'end' follows the last chunk at once even while paused, so the end is sent only after the chunk before it has gone
    let written: Promise<void> = Promise.resolve()
    socket.on('data', chunk => {
      received += chunk.length
      alive()
      socket.pause()
      written = channel!.write(chunk)
      written.then(() => socket.resume(), () => finish())
    })
    socket.on('end', () => { written.then(() => { try { channel!.send({ op: 'eof' }) } catch { /* already closed */ } }, () => {}) })
    void channel.done.then(() => finish())
    socket.resume()
  }

  /**
   * A UDP flow: a socket connected to one checked address, so it sends only there and hears only from there. Datagrams travel
   * as control messages (not flow controlled): when the link is slower than the sender, they are lost, as UDP allows.
   */
  private serveDatagrams(connection: Connection, channel: Channel, user: string, target: NetTarget, address: string, open: number): void {
    this._flows.set(connection, open + 1)
    const socket = this._udp(isIP(address) === 6 ? 'udp6' : 'udp4')
    let sent = 0
    let received = 0
    let finished = false
    const finish = (error?: PeerError) => {
      if (finished) return
      finished = true
      this._flows.set(connection, (this._flows.get(connection) ?? 1) - 1)
      this._log(`${user} -> udp ${target.host}:${target.port} closed (${received} bytes out, ${sent} in)`)
      clearTimeout(timer)
      try { socket.close() } catch { /* never opened */ }
      channel.close(error)
    }
    let timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs)
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => finish(new PeerError('timeout', 'idle')), this._idleMs) }

    socket.on('error', error => {
      this._log(`${user} -> udp ${target.host}:${target.port} failed: ${(error as NodeJS.ErrnoException).code ?? error.message}`)
      finish(new PeerError('refused', `${target.host}:${target.port}: ${(error as NodeJS.ErrnoException).code ?? error.message}`))
    })
    socket.on('message', message => {
      sent += message.length
      alive()
      try { channel.send(datagram(new Uint8Array(message))) } catch { finish() }
    })
    channel.onMessage = message => {
      const data = datagramOf(message)
      if (!data) return
      received += data.length
      alive()
      socket.send(data, error => { if (error) this._log(`${user} -> udp ${target.host}:${target.port} send failed: ${(error as NodeJS.ErrnoException).code ?? error.message}`) })
    }
    void channel.done.then(() => finish())
    socket.connect(target.port, address, () => {
      if (finished) return
      this._log(`${user} -> udp ${target.host}:${target.port} (${address}) opened`)
      channel.send({ op: 'connected', address, port: target.port })
    })
  }

  /** Registers this gateway's `net` channel on a connection whose login has been checked */
  attach(connection: Connection, user: string): void {
    connection.accept(NetChannel, channel => this.serve(connection, channel, user))
  }
}
