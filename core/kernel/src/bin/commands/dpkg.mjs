/** `dpkg`: Debian's package tool, over `pkg`'s engine (see lib/pkg/dpkg.mjs) */

import { run } from './lib/pkg/dpkg.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run(argv.slice(1)))
