// A command-line program is a plain Node program: arguments, environment and stdio come from `process`, and files from `node:fs`.
// It has no ecmaOS-specific header. For something that opens a window, see `@ecmaos-apps/code`.
import process from 'node:process'

const args = process.argv.slice(2)
process.stdout.write(`Hello, ${args[0] ?? 'world'}, from ${process.env['KERNEL_NAME'] ?? 'ecmaOS'} ${process.env['KERNEL_VERSION'] ?? ''}!\n`)
process.stdout.write(`CWD: ${process.cwd()}\n`)
process.stdout.write(`ARGS: ${args.join(' ')}\n`)
