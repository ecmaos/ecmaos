import { writeSync } from 'node:fs'

const nap = new Int32Array(new SharedArrayBuffer(4))

/**
 * Writes all of `bytes` to a descriptor, in order, before returning. A pipe that is not drained as fast as the machine
 * writes (a parent process that is busy) is full now and then, and then `writeSync` throws EAGAIN, or takes only some of
 * the bytes: waiting for room and going on keeps every byte, where letting the error out lost the keystroke being echoed
 * (a line's Enter among them, which the terminal's key queue dropped without a word).
 */
export function writeAll(fd: number, bytes: Uint8Array) {
  let done = 0
  let wait = 1
  while (done < bytes.length) {
    try {
      done += writeSync(fd, bytes, done, bytes.length - done)
      wait = 1
    } catch (error) {
      if ((error as { code?: string }).code !== 'EAGAIN') throw error
      Atomics.wait(nap, 0, 0, wait)
      wait = Math.min(wait * 2, 20)
    }
  }
}
