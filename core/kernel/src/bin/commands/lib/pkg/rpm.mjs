/**
 * `rpm` over `pkg`'s engine: what is installed (`-q`), its files and owners, installing a local package, erasing,
 * verifying. Names are Fedora's and Red Hat's (the index maps them to npm packages); an `.rpm` is not a thing here, a
 * package is an npm `.tgz`. A package has no release or architecture of its own, so it is shown as release `1` and
 * architecture `noarch` (`wasm32` for a program that is WebAssembly).
 */

import { resolve } from '../path-utils.mjs'
import { exists } from './io.mjs'
import {
  Failure, descriptionOf, displayName, err, installed, manifestOf, openSession, out, ownedPaths, ownerOf, sizeOf, directoryOf
} from './frontend.mjs'

const { getcwd, stat, write } = globalThis.ecmaosSyscalls

const encoder = new TextEncoder()

const MANAGER = 'rpm'

/** The release every package is shown with */
export const RELEASE = '1'

const usage = `Usage: rpm [OPTION...] [PACKAGE_NAME...]

Query:      rpm -q [-a | -f FILE | PACKAGE...] [-l | -i | -R | --whatrequires]
              -a, --all                 every installed package
              -f, --file FILE           the package that owns FILE
              -l, --list                the files of a package
              -i, --info                a package's details
              -R, --requires            what a package depends on
                  --whatrequires NAME   the packages that depend on NAME
                  --queryformat FORMAT  print FORMAT, with %{NAME} %{VERSION} %{RELEASE} %{ARCH} %{SUMMARY}
                                        %{SIZE} %{LICENSE} %{URL} %{INSTALLTIME}
Install:    rpm -i | -U | -F FILE.tgz...      install a package from a local npm tarball
Erase:      rpm -e PACKAGE...                 remove packages
Verify:     rpm -V PACKAGE... | -Va           check that the files of a package are there
            rpm --version

Options:
  -v, -h, --nodeps, --force, --test   accepted
      --registry=URL   npm registry to use for dependencies
      --user           work on your own packages (~/.local), even as root`

/** The architecture a package is shown with: `wasm32` for a WebAssembly program, `noarch` for the rest */
export const archOf = manifest => (manifest.ecmaos?.requires?.features?.includes('wasm') ? 'wasm32' : 'noarch')

/** `name-version-1.noarch`, as `rpm -q` names a package */
export function nevra(session, row, manager = MANAGER) {
  return `${displayName(session, manager, row.entry)}-${row.entry.version}-${RELEASE}.${archOf(manifestOf(row.scope, row.entry))}`
}

/** A shell-style `*` pattern (as rpm takes for `-qa`) as a test on a name; plain text matches exactly */
export function matcher(pattern) {
  const expression = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
  return name => expression.test(name)
}

/** The installed packages (`{ entry, scope, db, name }`) named by `patterns`, or every one for none; sorted by name */
export function rows(session, patterns, manager = MANAGER) {
  const tests = patterns.map(matcher)
  return installed(session)
    .map(row => ({ ...row, name: displayName(session, manager, row.entry) }))
    .filter(row => !tests.length || tests.some(test => test(row.name) || test(row.entry.name)))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The installed package a command line names: by its Fedora name, else by the npm name it has underneath */
export const find = (session, name, manager = MANAGER) => rows(session, [], manager).find(row => row.name === name || row.entry.name === name)

const WITH_VALUE = new Set(['--root', '--dbpath', '--prefix', '--relocate', '--define', '-D', '--eval', '-E', '--rcfile', '--macros', '--hdlist'])
const IGNORED = new Set(['--nodeps', '--force', '--test', '--replacepkgs', '--replacefiles', '--oldpackage', '--nosignature', '--nodigest', '--nopgp', '--noscripts', '--notriggers', '--justdb', '--excludedocs', '--allfiles', '--noverify', '--nofiledigest', '--verbose', '--hash', '--quiet', '--nomanifest', '--noorder', '--nosuggest', '--allmatches', '--nolegacy', '--fileid', '--noconfig'])
const LONG = {
  '--query': 'q', '--all': 'a', '--file': 'f', '--list': 'l', '--info': 'i', '--requires': 'R', '--package': 'p', '--install': 'i', '--upgrade': 'U', '--freshen': 'F', '--erase': 'e', '--verify': 'V', '--configfiles': 'c', '--docfiles': 'd', '--state': 's'
}

function parse(args) {
  const o = { operands: [], letters: new Set() }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') { o.operands.push(...args.slice(i + 1)); break }
    if (arg === '--version') { o.version = true; continue }
    if (arg === '-?' || arg === '--help' || arg === '--usage') { o.help = true; continue }
    if (arg === '--registry') { o.registry = args[++i]; continue }
    if (arg.startsWith('--registry=')) { o.registry = arg.slice(11); continue }
    if (arg === '--user') { o.user = true; continue }
    if (arg === '--offline') { o.offline = true; continue }
    if (arg === '--queryformat' || arg === '--qf') { o.format = args[++i] ?? ''; continue }
    if (arg.startsWith('--queryformat=')) { o.format = arg.slice(14); continue }
    if (arg.startsWith('--qf=')) { o.format = arg.slice(5); continue }
    if (arg === '--whatrequires') { o.whatrequires = args[++i]; continue }
    if (arg.startsWith('--whatrequires=')) { o.whatrequires = arg.slice(15); continue }
    if (IGNORED.has(arg) || arg.startsWith('--ignore') || arg.startsWith('--no')) continue
    if (WITH_VALUE.has(arg)) { i++; continue }
    if (arg.startsWith('--') && arg.includes('=') && WITH_VALUE.has(arg.slice(0, arg.indexOf('=')))) continue
    if (LONG[arg]) { o.letters.add(LONG[arg]); continue }
    if (arg.startsWith('--')) throw new Failure(`rpm: unrecognized option ${arg}`, 1)
    if (arg.startsWith('-') && arg.length > 1) {
      for (const letter of arg.slice(1)) {
        if (!'qailfRpUFeVcdsvh'.includes(letter)) throw new Failure(`rpm: invalid option -- '${letter}'`, 1)
        o.letters.add(letter)
      }
      continue
    }
    o.operands.push(arg)
  }
  const has = letter => o.letters.has(letter)
  o.has = has
  o.mode = has('q') ? 'query' : has('e') ? 'erase' : has('V') ? 'verify' : has('U') || has('F') ? 'upgrade' : has('i') ? 'install' : undefined
  return o
}

/** Turns `\n`, `\t` and `\\` in a `--queryformat` into what they stand for */
const unescape = text => text.replace(/\\(n|t|r|\\|")/g, (_, letter) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"' })[letter])

/** The value of each `--queryformat` tag for a package */
function tagsOf(session, row) {
  const manifest = manifestOf(row.scope, row.entry)
  const arch = archOf(manifest)
  const name = row.name
  const description = descriptionOf(row.scope, row.entry) || '(none)'
  return {
    NAME: name,
    VERSION: row.entry.version,
    RELEASE: RELEASE,
    EPOCH: '(none)',
    ARCH: arch,
    NEVRA: `${name}-${row.entry.version}-${RELEASE}.${arch}`,
    SUMMARY: description,
    DESCRIPTION: description,
    SIZE: String(sizeOf(directoryOf(row.scope, row.entry))),
    LICENSE: typeof manifest.license === 'string' ? manifest.license : '(none)',
    URL: manifest.homepage ?? '(none)',
    INSTALLTIME: String(Math.floor((Date.parse(row.entry.installed ?? '') || 0) / 1000)),
    GROUP: 'Unspecified',
    VENDOR: '(none)',
    PACKAGER: '(none)'
  }
}

/** `format` filled in for a package: `%{NAME}`, with rpm's `%{NAME:...}` and `%-10{NAME}` widths left plain */
function formatted(session, row, format) {
  const tags = tagsOf(session, row)
  return unescape(format).replace(/%(-?\d+)?\{([A-Za-z]+)(?::[a-z]+)?\}/g, (_, width, tag) => {
    const value = tags[tag.toUpperCase()] ?? '(none)'
    if (!width) return value
    return Number(width) < 0 ? value.padEnd(-width) : value.padStart(width)
  })
}

/** `name >= 1.0.0` for a dependency on `name` at an npm range; the bare name for any version */
function requirement(name, range) {
  const text = String(range ?? '*')
  if (text === '*' || text === 'latest' || text === '') return name
  const bound = text.match(/^([<>]=?|=)\s*(\d[^\s]*)$/)
  if (bound) return `${name} ${bound[1] === '=' ? '=' : bound[1]} ${bound[2]}`
  const plain = text.match(/^[\^~]?(\d[^\s]*)$/)
  return plain ? `${name} >= ${plain[1]}` : name
}

const pad = text => String(text).padEnd(12)

function info(session, row) {
  const manifest = manifestOf(row.scope, row.entry)
  const description = descriptionOf(row.scope, row.entry)
  const author = manifest.author ? (typeof manifest.author === 'string' ? manifest.author : manifest.author.name) : undefined
  const date = row.entry.installed ? new Date(row.entry.installed).toUTCString() : '(none)'
  return [
    `${pad('Name')}: ${row.name}`,
    `${pad('Version')}: ${row.entry.version}`,
    `${pad('Release')}: ${RELEASE}`,
    `${pad('Architecture')}: ${archOf(manifest)}`,
    `${pad('Install Date')}: ${date}`,
    `${pad('Group')}: Unspecified`,
    `${pad('Size')}: ${sizeOf(directoryOf(row.scope, row.entry))}`,
    `${pad('License')}: ${typeof manifest.license === 'string' ? manifest.license : '(none)'}`,
    `${pad('Signature')}: (none)`,
    `${pad('Source RPM')}: (none)`,
    `${pad('Build Date')}: (none)`,
    `${pad('Build Host')}: (none)`,
    `${pad('Packager')}: ${author ?? '(none)'}`,
    `${pad('URL')}: ${manifest.homepage ?? '(none)'}`,
    `${pad('Summary')}: ${description || '(none)'}`,
    `${pad('Description')} :`,
    description || '(none)',
    `${pad('Npm-Package')}: ${row.entry.name}`
  ].join('\n')
}

function query(session, o) {
  const manager = MANAGER
  let found
  let code = 0
  if (o.has('p')) throw new Failure('error: rpm: -p is not supported: ecmaOS packages are npm tarballs (.tgz), and an .rpm has nothing to read here', 1)
  if (o.whatrequires !== undefined) {
    const target = find(session, o.whatrequires)
    if (!target) { err(`no package requires ${o.whatrequires}`); return 1 }
    found = session.db.dependentsOf(target.entry.name, target.entry.version)
      .map(entry => rows(session, [], manager).find(row => row.entry.name === entry.name && row.entry.version === entry.version))
      .filter(Boolean)
    if (!found.length) { err(`no package requires ${o.whatrequires}`); return 1 }
  } else if (o.has('a')) {
    found = rows(session, o.operands)
  } else if (o.has('f')) {
    if (!o.operands.length) throw new Failure('error: no arguments given for query', 1)
    found = []
    for (const operand of o.operands) {
      const path = resolve(getcwd(), operand)
      const owner = ownerOf(session, path)
      const row = owner && rows(session, [], manager).find(row => row.entry.name === owner.entry.name && row.scope === owner.scope)
      if (!row) {
        let there = true
        try { stat(path) } catch { there = false }
        err(there ? `file ${path} is not owned by any package` : `file ${path}: No such file or directory`)
        code = 1
        continue
      }
      found.push(row)
    }
  } else {
    if (!o.operands.length) throw new Failure('error: no arguments given for query', 1)
    found = []
    for (const operand of o.operands) {
      const row = find(session, operand)
      if (!row) { out(`package ${operand} is not installed`); code = 1; continue }
      found.push(row)
    }
  }
  for (const row of found) {
    if (o.has('l')) {
      const files = ownedPaths(row.scope, row.entry)
      if (!files.length) out('(contains no files)')
      for (const path of files) out(path)
    } else if (o.has('i') && !o.format) {
      out(info(session, row))
    } else if (o.has('R')) {
      for (const [name, range] of Object.entries(manifestOf(row.scope, row.entry).dependencies ?? {})) out(requirement(displayName(session, manager, { name }), range))
    } else if (o.has('c') || o.has('d')) {
      // an npm package has no files marked as configuration or documentation
    } else if (o.has('s')) {
      for (const path of ownedPaths(row.scope, row.entry)) out(`normal        ${path}`)
    } else if (o.format !== undefined) {
      write(1, encoder.encode(formatted(session, row, o.format)))
    } else {
      out(nevra(session, row))
    }
  }
  return code
}

async function install(session, o) {
  if (!o.operands.length) throw new Failure('error: no packages given for install', 1)
  const requests = []
  for (const operand of o.operands) {
    const path = resolve(getcwd(), operand)
    if (/\.rpm$/.test(operand)) throw new Failure(`error: ${operand}: ecmaOS packages are npm tarballs (.tgz); an .rpm cannot be installed here. Install by name with: pkg install NAME`, 1)
    if (!exists(path)) throw new Failure(`error: open of ${operand} failed: No such file or directory`, 1)
    requests.push({ name: path, local: await session.engine.local(path) })
  }
  const plan = await session.engine.resolve(requests)
  let index = 0
  session.engine.options.placed = node => {
    index++
    out(`Updating / installing...`)
    out(`${String(index).padStart(4)}:${displayName(session, MANAGER, node)}-${node.version}-${RELEASE} ${'#'.repeat(20)} [100%]`)
  }
  return await session.engine.apply(plan) ? 1 : 0
}

async function erase(session, o) {
  if (!o.operands.length) throw new Failure('error: no packages given for erase', 1)
  const names = []
  let code = 0
  for (const operand of o.operands) {
    const row = find(session, operand)
    if (!row) { err(`error: package ${operand} is not installed`); code = 1; continue }
    names.push(row.entry.name)
  }
  if (code) return code
  return await session.engine.remove(names) ? 1 : 0
}

/** `rpm -V`: the files a package owns that are gone. Prints `missing   FILE`, as rpm does, and nothing when all is well */
function verify(session, o) {
  const targets = o.has('a') ? rows(session, []) : o.operands.map(operand => ({ operand, row: find(session, operand) }))
  let code = 0
  const list = o.has('a') ? targets.map(row => ({ row })) : targets
  if (!list.length && !o.has('a')) throw new Failure('error: no arguments given for verify', 1)
  for (const { operand, row } of list) {
    if (!row) { err(`package ${operand} is not installed`); code = 1; continue }
    for (const path of ownedPaths(row.scope, row.entry)) {
      try { stat(path) } catch { out(`missing     ${path}`); code = 1 }
    }
  }
  return code
}

export async function run(args) {
  try {
    const o = parse(args)
    if (o.version) { out('RPM version 4.19.1 (ecmaOS, on npm\'s registry)'); return 0 }
    if (o.help) { out(usage); return 0 }
    if (!o.mode) { out(usage); return 1 }
    const session = openSession(o)
    switch (o.mode) {
      case 'query': return query(session, o)
      case 'install': case 'upgrade': return await install(session, o)
      case 'erase': return await erase(session, o)
      case 'verify': return verify(session, o)
    }
    return 0
  } catch (error) {
    if (error instanceof Failure) { if (error.message) err(error.message); return error.code }
    err(`error: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
