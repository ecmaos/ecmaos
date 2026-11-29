/**
 * Ping a host: `ping -c 3 example.com`. A browser cannot send ICMP itself, so the echoes are sent by the gateway's host; with no
 * gateway able to (or with `-p PORT`, or `-T`) this times a TCP connection instead.
 */

import { getopt } from './lib/getopt.mjs'
import { echo, isIPv4, isIPv6, lookup, probe } from './lib/lookup.mjs'

const { argv, exit, writeAll } = globalThis.ecmaosSyscalls
const encoder = new TextEncoder()
const out = text => writeAll(1, encoder.encode(text))
const err = text => writeAll(2, encoder.encode(text + '\n'))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const usage = `Usage: ping [-c COUNT] [-i SECONDS] [-W SECONDS] [-T] [-p PORT] HOST
Send ICMP echo requests to HOST through the gateway, or time TCP connections to it.

  -c COUNT    stop after COUNT requests (default 4)
  -i SECONDS  wait SECONDS between requests (default 1)
  -W SECONDS  wait SECONDS for each reply (default 2)
  -T, --tcp   time a TCP connection instead of sending an echo
  -p PORT     the TCP port to connect to (default 443); implies -T
  --help      display this help and exit

A browser cannot send an ICMP echo, so the host the gateway runs on sends it (gateway up). If that gateway cannot (it is
older, was started with --gateway-no-icmp, or its host may not send ICMP), ping connects to a TCP port and times how long
the connection takes to open. A host that does not listen on the port is not reachable by that, though it may be up.`

async function main() {
  const parsed = getopt(argv.slice(1), { flags: 'T', values: 'cipW', long: { count: 'c', interval: 'i', port: 'p', timeout: 'W', tcp: 'T' } })
  if (parsed.error) { err(`ping: ${parsed.error}`); return 2 }
  if (parsed.opts.help) { out(usage + '\n'); return 0 }
  const [host] = parsed.rest
  if (!host) { err(usage.split('\n')[0]); return 2 }
  const count = parsed.opts.c === undefined ? 4 : Number(parsed.opts.c)
  const interval = parsed.opts.i === undefined ? 1 : Number(parsed.opts.i)
  const wait = parsed.opts.W === undefined ? 2 : Number(parsed.opts.W)
  const port = parsed.opts.p === undefined ? 443 : Number(parsed.opts.p)
  if (!(count >= 1) || !(interval >= 0) || !(wait >= 0.1 && wait <= 10) || !(port >= 1 && port <= 65535)) { err('ping: bad count, interval, timeout or port'); return 2 }
  let tcp = Boolean(parsed.opts.T || parsed.opts.p !== undefined)

  let address = host
  let family = isIPv6(host) ? 6 : 4
  if (!isIPv4(host) && !isIPv6(host)) {
    let answer = await lookup(host, 4)
    if (!answer.addresses?.length && answer.error !== 'AGAIN') { answer = await lookup(host, 6); family = 6 }
    if (!answer.addresses?.length) { err(`ping: ${host}: ${answer.error === 'AGAIN' ? answer.message : 'Name or service not known'}`); return 2 }
    address = answer.addresses[0]
  }
  if (address.startsWith('127.') || address === '::1') {
    out(`PING ${host} (${address}): that is this machine; there is no network between to time\n`)
    return 0
  }

  const times = []
  let announced = false
  for (let seq = 1; seq <= count; seq++) {
    if (!tcp) {
      const result = await echo(address, family, Math.round(wait * 1000))
      if (result.failed === 'UNSUPPORTED' && seq === 1) {
        tcp = true
        err(`ping: the gateway cannot send ICMP echoes (${result.message}); timing a TCP connection to port ${port} instead`)
      } else if (result.failed) {
        err(`ping: ${host}: ${result.message}`)
        return result.failed === 'UNSUPPORTED' ? 1 : result.failed === 'EACCES' ? 2 : 1
      } else {
        if (!announced) { out(`PING ${host} (${result.address}): ICMP echo, sent by the gateway's host\n`); announced = true }
        if (result.ok) {
          times.push(result.ms)
          out(`reply from ${result.address}: icmp_seq=${seq}${result.ttl === undefined ? '' : ` ttl=${result.ttl}`} time=${result.ms.toFixed(1)} ms\n`)
        } else out(`icmp_seq=${seq} ${result.message ?? 'no reply'}\n`)
        if (seq < count) await sleep(interval * 1000)
        continue
      }
    }
    if (!announced) { out(`PING ${host} (${address}): timing a TCP connection to port ${port}; a browser cannot send ICMP\n`); announced = true }
    const started = performance.now()
    const result = await probe(address, port)
    const ms = performance.now() - started
    if (result.ok) {
      times.push(ms)
      out(`connected to ${address}:${port} seq=${seq} time=${ms.toFixed(1)} ms\n`)
    } else {
      out(`${address}:${port} seq=${seq} ${result.message}\n`)
    }
    if (seq < count) await sleep(interval * 1000)
  }
  const what = tcp ? ['connections tried', 'opened', 'failed'] : ['packets transmitted', 'received', 'packet loss']
  out(`\n--- ${host} ping statistics ---\n${count} ${what[0]}, ${times.length} ${what[1]}, ${Math.round(100 - 100 * times.length / count)}% ${tcp ? what[2] : what[2]}\n`)
  if (times.length) {
    const average = times.reduce((sum, ms) => sum + ms, 0) / times.length
    out(`min/avg/max = ${Math.min(...times).toFixed(1)}/${average.toFixed(1)}/${Math.max(...times).toFixed(1)} ms\n`)
  }
  return times.length ? 0 : 1
}

try {
  exit(await main())
} catch (error) {
  err(`ping: ${error instanceof Error ? error.message : String(error)}`)
  exit(1)
}
