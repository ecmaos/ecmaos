/** `pacman`: Arch's package tool, over `pkg`'s engine (see lib/pkg/pacman.mjs) */

import { run } from './lib/pkg/pacman.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run(argv.slice(1)))
