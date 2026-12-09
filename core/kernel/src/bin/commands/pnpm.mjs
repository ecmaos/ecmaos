/** `pnpm`: over `pkg`'s engine (see lib/pkg/npm.mjs) */

import { run } from './lib/pkg/npm.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run('pnpm', argv.slice(1)))
