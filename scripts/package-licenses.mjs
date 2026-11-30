#!/usr/bin/env node
/**
 * Puts ecmaOS's license texts in every package it publishes, so a tarball from npm carries them: npm and the tools that read
 * a package's license look for a LICENSE file at its root.
 *
 * npm packs a file named `LICENSE` and no other (`LICENSE-MIT` would stay behind), so the one file carries everything: a
 * package under `MIT OR Apache-2.0` gets the repository's dual-license notice, then the MIT text, then the Apache text; one
 * under `MIT` alone gets the MIT text. A package under any other license (the copyleft one) keeps the license file it has
 * and must have one. The copies are committed, so `npm pack` and `pnpm publish` need no step before them; this script keeps
 * them equal to what the root's files say.
 *
 *   node scripts/package-licenses.mjs          write the copies
 *   node scripts/package-licenses.mjs --check  exit 1 when one is missing or differs (CI runs it)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const check = process.argv.includes('--check')
const text = name => readFileSync(path.join(root, name), 'utf8')

// the workspace's packages, less the ones it excludes
const workspace = readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8')
const excluded = new Set([...workspace.matchAll(/^\s*-\s*'!([^']+)'/gm)].map(match => match[1]))
const directories = []
for (const group of ['apps', 'core', 'devices', 'modules', 'utils']) {
  for (const entry of readdirSync(path.join(root, group), { withFileTypes: true })) {
    const relative = `${group}/${entry.name}`
    if (entry.isDirectory() && !excluded.has(relative) && existsSync(path.join(root, relative, 'package.json'))) directories.push(relative)
  }
}

const rule = '\n\n----------------------------------------------------------------------\n\n'
const wanted = {
  'MIT OR Apache-2.0': { LICENSE: [text('LICENSE').trimEnd(), text('LICENSE-MIT').trimEnd(), text('LICENSE-APACHE').trimEnd()].join(rule) + '\n' },
  MIT: { LICENSE: text('LICENSE-MIT') }
}

const problems = []
let written = 0
for (const relative of directories.sort()) {
  const manifest = JSON.parse(readFileSync(path.join(root, relative, 'package.json'), 'utf8'))
  if (manifest.private) continue
  const files = wanted[manifest.license]
  if (!files) {
    if (!existsSync(path.join(root, relative, 'LICENSE'))) problems.push(`${relative}: ${manifest.name} is under ${manifest.license ?? 'no license'} and has no LICENSE file`)
    continue
  }
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, relative, name)
    if (existsSync(file) && readFileSync(file, 'utf8') === content) continue
    if (check) { problems.push(`${relative}/${name}: ${existsSync(file) ? 'differs from the repository\'s' : 'missing'}`); continue }
    writeFileSync(file, content)
    written++
  }
}

if (problems.length) {
  console.error(`package-licenses: ${problems.length} problem(s); run \`pnpm sync:package-licenses\`:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(check ? `package-licenses: ${directories.length} package folders checked` : `package-licenses: wrote ${written} file(s)`)
