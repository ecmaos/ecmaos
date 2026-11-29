// Publishes every public workspace package to a local Verdaccio, so `install @ecmaos-apps/...` works before a real release.
//   pnpm verdaccio            (in another terminal)
//   pnpm publish:local        [--registry URL] [--as-is] [--no-build] [--no-apps] [--apps-all]
// The `@ecmaos-apps` programs (jq, vim, python3 ...) are not workspace packages: `utils/apps-packages.mjs` generates them from
// `core/utils` and `core/utils-copyleft`. The ones the manifests mark as moved (what the index sends to a package), their
// `-src` packages, `pip`, and the groups and profiles are generated into a temporary directory and published too, at the
// version the generator gives them. `--no-apps` leaves them out; `--apps-all` generates every program, moved or not.
// Each package gets the version `X.Y.Z-local.<timestamp>` (so a re-run never collides) unless `--as-is`. Package.json
// files are put back afterwards. Workspace ranges are resolved by pnpm at publish time to those same versions.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const registry = args.includes('--registry') ? args[args.indexOf('--registry') + 1] : process.env.LOCAL_REGISTRY || 'http://localhost:4873'
const root = new URL('..', import.meta.url).pathname

const listed = JSON.parse(execFileSync('pnpm', ['-r', 'ls', '--depth', '-1', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }))
const packages = listed.filter(p => !p.private && p.name && p.version)

try {
  const res = await fetch(`${registry}/-/ping`)
  if (!res.ok) throw new Error(String(res.status))
} catch (error) {
  console.error(`No registry answering at ${registry} (${error.message}). Start one with: pnpm verdaccio`)
  process.exit(1)
}

const whoami = spawnSync('npm', ['whoami', '--registry', registry], { encoding: 'utf8' })
if (whoami.status !== 0) {
  console.error(`Not logged in to ${registry}. Run once: npm adduser --registry ${registry}`)
  process.exit(1)
}

if (!flag('--no-build')) execFileSync('pnpm', ['-r', 'build'], { cwd: root, stdio: 'inherit' })

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
const originals = new Map()
let failed = 0
try {
  if (!flag('--as-is')) {
    for (const p of packages) {
      const file = join(p.path, 'package.json')
      const text = readFileSync(file, 'utf8')
      originals.set(file, text)
      const json = JSON.parse(text)
      json.version = `${p.version.split('-')[0]}-local.${stamp}`
      writeFileSync(file, JSON.stringify(json, null, 2) + '\n')
    }
  }
  for (const p of packages) {
    const result = spawnSync('pnpm', ['publish', '--registry', registry, '--no-git-checks', '--access', 'public', '--tag', 'latest'], { cwd: p.path, stdio: 'inherit' })
    if (result.status !== 0) { failed++; console.error(`FAILED: ${p.name}`) } else console.log(`published ${p.name}`)
  }
} finally {
  for (const [file, text] of originals) writeFileSync(file, text)
}

let appsCount = 0
if (!flag('--no-apps')) {
  const generator = await import(new URL('../utils/apps-packages.mjs', import.meta.url).href)
  const wanted = flag('--apps-all') ? [] : [...generator.programs().filter(entry => entry.program.package).map(entry => entry.name), ...generator.scripts().map(entry => entry.name)]
  const out = mkdtempSync(join(tmpdir(), 'ecmaos-apps-'))
  execFileSync('node', [join(root, 'utils/apps-packages.mjs'), 'build', out, ...wanted], { cwd: root, stdio: 'ignore' })
  execFileSync('node', [join(root, 'utils/apps-packages.mjs'), 'groups', out], { cwd: root, stdio: 'ignore' })
  for (const name of readdirSync(out).sort()) {
    const directory = join(out, name)
    const { name: packageName, version } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
    appsCount++
    const known = await fetch(`${registry}/${packageName.replace('/', '%2f')}`).then(res => res.ok ? res.json() : undefined, () => undefined)
    if (known?.versions?.[version]) { console.log(`already there ${packageName}@${version}`); continue }
    const result = spawnSync('npm', ['publish', '--registry', registry, '--access', 'public', '--tag', 'latest'], { cwd: directory, stdio: 'inherit' })
    if (result.status !== 0) { failed++; console.error(`FAILED: ${packageName}`) } else console.log(`published ${packageName}@${version}`)
  }
  console.log(`generated in ${out}`)
}

console.log(`\n${packages.length + appsCount - failed}/${packages.length + appsCount} packages published to ${registry}`)
process.exit(failed ? 1 : 0)
