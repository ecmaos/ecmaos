import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const supported = Number(process.versions.node.split('.')[0]) >= 24

describe.skipIf(!supported)('writing to a pipe that is not read as fast as it is written', () => {
  it('keeps every byte, where a plain writeSync throws EAGAIN once the pipe is full', async () => {
    const module = new URL('../src/write-all.ts', import.meta.url).href
    // the child's stdout is a pipe set non-blocking, as the machine's is, and 4 MB is far more than a pipe holds
    const script = `
      import { writeAll } from ${JSON.stringify(module)}
      process.stdout._handle?.setBlocking?.(false)
      const chunk = Buffer.alloc(64 * 1024, 120)
      for (let i = 0; i < 64; i++) writeAll(1, chunk)
    `
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
    let received = 0
    // the reader starts late and then goes slowly
    await new Promise(resolve => setTimeout(resolve, 300))
    child.stdout.on('data', chunk => {
      received += chunk.length
      child.stdout.pause()
      setTimeout(() => child.stdout.resume(), 2)
    })
    const code = await new Promise(resolve => child.on('close', resolve))
    expect(code).toBe(0)
    expect(received).toBe(64 * 64 * 1024)
  }, 60_000)
})
