import { execFile } from 'node:child_process'

import type { PingResult } from '@ecmaos/peer'

/**
 * One ICMP echo, sent by this host's own `ping` program. Node cannot make a raw ICMP socket, and a process that could
 * would need `CAP_NET_RAW`; the system's `ping` already has what it needs (setuid, a capability, or the kernel's
 * `ping_group_range`). The address is always a literal the gateway has checked, never a name, and is passed as one
 * argument with no shell (an address cannot start with `-`).
 */
export type SystemPing = (address: string, family: 4 | 6, timeoutMs: number) => Promise<PingResult>

/** The arguments for one echo on this platform, or why there is no way to ask */
export function pingCommand(platform: NodeJS.Platform, address: string, family: 4 | 6, timeoutMs: number): { file: string, args: string[] } {
  const seconds = Math.max(1, Math.ceil(timeoutMs / 1000))
  if (platform === 'win32') return { file: 'ping', args: [family === 6 ? '-6' : '-4', '-n', '1', '-w', String(timeoutMs), address] }
  if (platform === 'darwin') return { file: family === 6 ? 'ping6' : 'ping', args: ['-c', '1', '-n', ...(family === 6 ? [] : ['-W', String(timeoutMs)]), address] }
  return { file: 'ping', args: ['-c', '1', '-n', '-W', String(seconds), address] }
}

/** What `ping`'s output and exit say about one echo */
export function parsePing(address: string, output: string, code: number | string | null | undefined, stderr = ''): PingResult {
  const text = `${output}\n${stderr}`
  const time = /time\s*([=<])\s*([\d.]+)\s*ms/i.exec(text)
  const ttl = /ttl\s*=\s*(\d+)/i.exec(text)
  if (code === 0 && time && !/unreachable/i.test(text)) {
    return { ok: true, address, ms: time[1] === '<' ? 0.5 : Number(time[2]), ...(ttl ? { ttl: Number(ttl[1]) } : {}) }
  }
  if (code === 'ENOENT') return { ok: false, address, error: 'unsupported', message: 'this host has no ping program' }
  if (/operation not permitted|permission denied|socket: |lacking privilege/i.test(text)) return { ok: false, address, error: 'unsupported', message: 'this host may not send ICMP echoes' }
  if (/unreachable|no route|network is down|general failure/i.test(text)) return { ok: false, address, error: 'unreachable', message: /host unreachable|no route/i.test(text) ? 'Destination Host Unreachable' : 'Destination unreachable' }
  return { ok: false, address, error: 'timeout', message: 'no reply' }
}

export const systemPing: SystemPing = (address, family, timeoutMs) => new Promise(resolve => {
  const { file, args } = pingCommand(process.platform, address, family, timeoutMs)
  execFile(file, args, { timeout: timeoutMs + 2000, windowsHide: true, maxBuffer: 64 * 1024, env: { ...process.env, LC_ALL: 'C', LANG: 'C' } }, (error, stdout, stderr) => {
    const code = error ? (error as NodeJS.ErrnoException).code ?? (error as { code?: number }).code ?? 1 : 0
    resolve(parsePing(address, stdout, code, stderr))
  })
})
