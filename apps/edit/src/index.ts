import process from 'node:process'

import { Editor } from './editor.js'
import { createShell, createTerminal } from './host.js'

const filePath = process.argv[2]
if (!filePath) {
  process.stderr.write('Usage: edit <file>\n')
  process.exit(1)
}

process.exit(await new Editor(createTerminal(), createShell(), filePath).start())
