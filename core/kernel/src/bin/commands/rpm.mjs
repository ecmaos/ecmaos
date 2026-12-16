/** `rpm`: Red Hat's package tool, over `pkg`'s engine (see lib/pkg/rpm.mjs) */

import { run } from './lib/pkg/rpm.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run(argv.slice(1)))
