/** `yum`: Fedora's and Red Hat's package tool, over `pkg`'s engine (see lib/pkg/dnf.mjs) */

import { run } from './lib/pkg/dnf.mjs'

const { argv, exit } = globalThis.ecmaosSyscalls

exit(await run('yum', argv.slice(1)))
