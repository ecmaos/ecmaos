/**
 * `test EXPRESSION` and `[ EXPRESSION ]`: the evaluator the shells' builtins use (`lib/shell-core/test-eval.ts`),
 * for the times `test` is run as a program (`find -exec test`, `env test`, `xargs`). Exits 0 for true, 1 for false and
 * 2 for a malformed expression. Run as `[`, the last argument must be `]`.
 */

import { evaluateTest } from '../lib/shell-core/test-eval.ts'
import { isTty } from './lib/tty.mjs'
import { resolve } from './lib/path-utils.mjs'

const { argv, exit, writeAll, getcwd, stat, lstat, geteuid, getegid } = globalThis.ecmaosSyscalls
const encoder = new TextEncoder()

const name = argv[0]?.split('/').pop() === '[' ? '[' : 'test'
const words = argv.slice(1)

if (name === '[') {
  if (words[words.length - 1] !== ']') { writeAll(2, encoder.encode("[: missing `]'\n")); exit(2) }
  words.pop()
}

if (words.length === 1 && words[0] === '--help' && name === 'test') {
  writeAll(1, encoder.encode('Usage: test EXPRESSION\n   or: [ EXPRESSION ]\nExit with the status of EXPRESSION: 0 for true, 1 for false, 2 for an error.\n'))
  exit(0)
}

try {
  const result = await evaluateTest({
    resolvePath: path => resolve(getcwd(), path),
    fileInfo: async (path, follow) => {
      try {
        const info = follow ? stat(path) : lstat(path)
        return {
          mode: Number(info.mode), uid: Number(info.uid ?? 0), gid: Number(info.gid ?? 0), dev: Number(info.dev ?? 0), ino: Number(info.ino ?? 0),
          size: Number(info.size ?? 0), atimeMs: Number(info.atimeMs ?? 0), mtimeMs: Number(info.mtimeMs ?? 0)
        }
      } catch { return undefined }
    },
    identity: () => ({ uid: geteuid(), gid: getegid(), groups: [] }),
    isTerminal: fd => isTty(fd)
  }, words)
  exit(result ? 0 : 1)
} catch (error) {
  writeAll(2, encoder.encode(`${name}: ${error instanceof Error ? error.message : String(error)}\n`))
  exit(2)
}
