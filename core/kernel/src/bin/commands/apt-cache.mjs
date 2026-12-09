/** `apt-cache`: Debian's package tool, over `pkg`'s engine (see lib/pkg/apt.mjs) */

import { run } from './lib/pkg/apt.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run('apt-cache', argv.slice(1)))
