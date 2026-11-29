import { access, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import process from 'node:process'

import type { Host } from './types.js'

/** The process's own arguments, environment, files and terminal, in the shape the commands take */
export function createHost(args: string[]): Host {
  return {
    args,
    shell: {
      cwd: process.cwd(),
      envObject: process.env,
      context: { fs: { promises: {
        exists: path => access(path).then(() => true, () => false),
        readFile: (path, encoding) => readFile(path, encoding),
        writeFile: (path, data, options) => writeFile(path, data, options),
        mkdir: (path, options) => mkdir(path, options),
        unlink: path => unlink(path)
      } } }
    },
    terminal: { writeln: (text = '') => { process.stdout.write(text + '\n') } }
  }
}
