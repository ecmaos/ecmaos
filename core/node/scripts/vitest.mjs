#!/usr/bin/env node
// Runs `vitest run`, once more if vitest starts and finds no test files. On a hosted runner that happens now and then
// (vitest says "No test files found" for a `tests/` directory that is there, then crashes printing the error), and nothing
// has run when it does, so running it again costs nothing and hides no failure: a run that ran tests is never repeated.
import { spawn } from 'node:child_process'

const run = () => new Promise(resolve => {
  let output = ''
  const child = spawn('vitest', ['run', ...process.argv.slice(2)], { stdio: ['inherit', 'pipe', 'pipe'], shell: process.platform === 'win32' })
  for (const [stream, sink] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    stream.on('data', chunk => { output += chunk; sink.write(chunk) })
  }
  child.on('close', code => resolve({ code: code ?? 1, ran: !/No test files found/.test(output) }))
})

let result = await run()
if (result.code !== 0 && !result.ran) {
  console.error('\nvitest found no test files; trying once more\n')
  result = await run()
}
process.exit(result.code)
