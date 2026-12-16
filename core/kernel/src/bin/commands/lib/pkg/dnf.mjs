/**
 * `dnf` (and `yum`, which is the same command) over `pkg`'s engine. The names a user types are Fedora's and Red Hat's;
 * the index (`@ecmaos/package-index`) maps them to npm packages, and everything else is the engine's: the same database,
 * cache and signature checks. Output is shaped like dnf's. As root, packages go to the whole system; as anyone else, to
 * `~/.local`. A package has release `1` and architecture `noarch` (`wasm32` for a WebAssembly program).
 */

import { pickVersion } from './engine.mjs'
import { entries, refreshIndex } from './names.mjs'
import { cachedUpgradable, latestOf, newer } from './updates.mjs'
import { RELEASE, archOf, find, matcher, nevra, rows } from './rpm.mjs'
import {
  Failure, confirm, descriptionOf, directoryOf, displayName, err, installed, manifestOf, openSession, out, ownerOf, sizeOf, suggest, tilde,
  translate
} from './frontend.mjs'

const { rmRecursive, getcwd } = globalThis.ecmaosSyscalls

const MANAGER = 'rpm'
const REPO = 'ecmaos'

const VERBS = [
  'install', 'reinstall', 'remove', 'erase', 'upgrade', 'update', 'autoremove', 'check-update', 'makecache', 'clean', 'list', 'info', 'search',
  'provides', 'whatprovides', 'repolist', 'group', 'groups', 'check'
]

const usage = command => `usage: ${command} [options] COMMAND

List of Main Commands:

install       Install a package
remove        Remove (erase) a package
reinstall     Reinstall a package
upgrade       Upgrade packages (update is the same)
autoremove    Remove packages that nothing needs any more
check-update  Check for available package upgrades
makecache     Fetch the latest package index
clean         Remove cached data
list          List packages (installed, available, updates)
info          Show a package's details
search        Search package names and summaries
provides      Find what provides a file
repolist      Show the repository
group         List, install and remove groups (group list, group install NAME)

Options:
  -y, --assumeyes      answer yes to the questions
      --assumeno       answer no to the questions
  -q, --quiet          less output
  -C, --cacheonly      use only the cache
      --registry=URL   npm registry to use (default: $REGISTRY, else https://registry.npmjs.org)
      --user           work on your own packages (~/.local), even as root
      --offline        use only the cache`

const VALUE = new Set(['-c', '--config', '--setopt', '-x', '--exclude', '--enablerepo', '--disablerepo', '--releasever', '--installroot', '--repo', '--repoid', '--enableplugin', '--disableplugin', '--color', '--forcearch', '-d', '--debuglevel', '-e', '--errorlevel', '--rpmverbosity', '--destdir', '--downloaddir'])
const IGNORED = new Set(['--nogpgcheck', '--nobest', '--best', '--allowerasing', '--skip-broken', '-v', '--verbose', '--refresh', '--noplugins', '--disableexcludes', '--obsoletes', '--noautoremove', '--downloadonly', '--nodocs', '--security', '--bugfix', '--enhancement', '--newpackage', '--available', '--installed', '--extras', '--updates', '--recent', '--upgrades', '--all', '--showduplicates', '--cacheonly', '-C', '-R', '--randomwait', '--advisory', '--cve'])

function parse(args) {
  const o = { targets: [], quiet: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') { o.targets.push(...args.slice(i + 1)); break }
    if (arg === '-h' || arg === '--help' || arg === '--help-cmd') { o.help = true; continue }
    if (arg === '--version') { o.version = true; continue }
    if (arg === '-y' || arg === '--assumeyes' || arg === '--yes') { o.yes = true; continue }
    if (arg === '--assumeno') { o.no = true; continue }
    if (arg === '-q' || arg === '--quiet') { o.quiet = true; continue }
    if (arg === '--registry') { o.registry = args[++i]; continue }
    if (arg.startsWith('--registry=')) { o.registry = arg.slice(11); continue }
    if (arg === '--user') { o.user = true; continue }
    if (arg === '--offline') { o.offline = true; continue }
    if (arg === '--allow-scripts') { o.allowScripts = true; continue }
    if (arg === '--ignore-signatures') { o.ignoreSignatures = true; continue }
    if (arg === '--installed') { o.listFilter = 'installed'; continue }
    if (arg === '--available') { o.listFilter = 'available'; continue }
    if (arg === '--updates' || arg === '--upgrades') { o.listFilter = 'updates'; continue }
    if (/^--(setopt|exclude|enablerepo|disablerepo|releasever|installroot|repo|repoid|color|forcearch|config|debuglevel|errorlevel|destdir|downloaddir)=/.test(arg)) continue
    if (IGNORED.has(arg) && !VALUE.has(arg)) continue
    if (VALUE.has(arg)) { i++; continue }
    if (/^-[yq]{2,}$/.test(arg)) { if (arg.includes('y')) o.yes = true; if (arg.includes('q')) o.quiet = true; continue }
    if (arg.startsWith('-') && arg.length > 1) throw new Failure(`Error: Unknown argument "${arg}" while parsing arguments`, 2)
    if (o.verb === undefined) o.verb = arg
    else o.targets.push(arg)
  }
  return o
}

const say = (o, text) => { if (!o.quiet) out(text) }

/** The session, with a note when a user without root installs for themselves */
function open(o, command) {
  const session = openSession(o)
  if (!session.scope.system && ['install', 'reinstall', 'remove', 'erase', 'upgrade', 'update', 'autoremove', 'group', 'groups'].includes(o.verb)) {
    say(o, `Warning: not running as root: ${command} works on ${tilde(session.scope.lib)} (use sudo for the whole system).`)
  }
  return session
}

/** `12 k`, `1.2 M`: dnf's sizes */
function size(bytes) {
  if (!bytes) return '0  '
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} G`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1)} M`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} k`
  return `${bytes}  `
}

const RULE = '='.repeat(80)

/** The table dnf prints before it asks: `sections` is `[title, [{ name, arch, version, repo, size }]]` */
function table(sections) {
  const all = sections.flatMap(([, list]) => list)
  const width = key => Math.max(...all.map(row => String(row[key]).length))
  const [nameWidth, archWidth, versionWidth, repoWidth, sizeWidth] = [Math.max(7, width('name')), Math.max(12, width('arch')), Math.max(7, width('version')), Math.max(10, width('repo')), Math.max(4, width('size'))]
  const line = (name, arch, version, repo, size) => ` ${name.padEnd(nameWidth)}  ${arch.padEnd(archWidth)}  ${version.padEnd(versionWidth)}  ${repo.padEnd(repoWidth)}  ${size.padStart(sizeWidth)}`
  const lines = [RULE, line('Package', 'Architecture', 'Version', 'Repository', 'Size'), RULE]
  for (const [title, list] of sections) {
    lines.push(`${title}:`)
    for (const row of list) lines.push(line(row.name, row.arch, row.version, row.repo, row.size))
    lines.push('')
  }
  return lines.join('\n')
}

const plural = count => `${count} Package${count === 1 ? '' : 's'}`

/** What `Transaction Summary` says for the groups of a transaction: `[verb, count]` */
function summary(counts) {
  return ['', 'Transaction Summary', RULE, ...counts.filter(([, count]) => count).map(([verb, count]) => `${verb.padEnd(9)}${plural(count)}`), ''].join('\n')
}

/** Resolves `requests`, reporting a failure the way dnf does */
async function resolve(session, requests) {
  try {
    return await session.engine.resolve(requests)
  } catch (error) {
    throw new Failure(`Error: ${error instanceof Error ? error.message : String(error)}`, 1)
  }
}

/** The transaction output dnf prints around the engine's own work: `Installing   : nevra  1/3` */
function progress(session, o, nodes, verb) {
  let index = 0
  session.engine.options.placed = node => {
    index++
    if (o.quiet) return
    out(`  ${verb.padEnd(16)}: ${displayName(session, MANAGER, node)}-${node.version}-${RELEASE}.${archOf(manifestOf(session.scope, node))}`.padEnd(70) + `${index}/${nodes.length}`)
  }
}

function transaction(o) {
  if (o.quiet) return
  out('Running transaction check\nTransaction check succeeded.\nRunning transaction test\nTransaction test succeeded.\nRunning transaction')
}

/** Asks the way dnf does (`Is this ok [y/N]:`, the default is no); `-y` answers yes, `--assumeno` no */
function approve(o) {
  if (o.no) { out('Operation aborted.'); return false }
  if (o.yes) { out('Is this ok [y/N]: y'); return true }
  if (!confirm('Is this ok', false)) { out('Operation aborted.'); return false }
  return true
}

/** `@compression` and `@Compression Tools` are group names; give the name the index knows */
const groupKey = text => text.replace(/^@/, '').trim().toLowerCase().replace(/\s+/g, '-')

/** The group names among `targets`, turned into the packages that stand for them */
const expand = targets => targets.map(target => (target.startsWith('@') ? groupKey(target) : target))

/** What `translate` found missing, said the way dnf says it; throws unless every name was found */
async function refuse(session, o, { provided, missing }, verb) {
  for (const { name, note } of provided) say(o, `Package ${name} is already installed (${note}).`)
  if (!missing.length) return
  for (const name of missing) err(`No match for argument: ${name}`)
  for (const name of missing) {
    const close = await suggest(session, name)
    if (!close.length) continue
    err(`Packages on npm that look close to '${name}':`)
    for (const found of close) err(`  ${found.name} ${found.version}${found.description ? ` - ${found.description.slice(0, 60)}` : ''}`)
    err(`Install one by its npm name, for example: ${verb === 'remove' ? 'pkg remove' : 'pkg install'} ${close[0].name}`)
  }
  throw new Failure(`Error: Unable to find a match: ${missing.join(' ')}`, 1)
}

const entryRow = (session, node, repo = REPO) => ({
  name: displayName(session, MANAGER, node),
  arch: archOf(manifestOf(session.scope, node)),
  version: `${node.version}-${RELEASE}`,
  repo,
  size: size(node.dist?.unpackedSize ?? 0)
})

async function install(session, o, command) {
  if (!o.targets.length) throw new Failure('Error: Need to pass a list of pkgs to install', 1)
  const found = translate(session, MANAGER, expand(o.targets))
  await refuse(session, o, found, 'install')
  if (!found.requests.length) { say(o, 'Nothing to do.'); return 0 }
  const { engine } = session
  if (o.verb === 'reinstall') engine.options.reinstall = true
  const plan = await resolve(session, found.requests)
  const changes = engine.changes(plan)
  for (const node of changes.already) say(o, `Package ${displayName(session, MANAGER, node)}-${node.version}-${RELEASE}.${archOf(manifestOf(session.scope, node))} is already installed.`)
  say(o, 'Dependencies resolved.')
  if (!changes.fresh.length) { say(o, 'Nothing to do.\nComplete!'); return 0 }

  const asked = new Set(found.requests.map(request => request.name))
  const sections = [
    [o.verb === 'reinstall' ? 'Reinstalling' : 'Installing', changes.added.filter(node => asked.has(node.name)).concat(changes.reinstalled).map(node => entryRow(session, node))],
    ['Upgrading', changes.upgraded.map(node => entryRow(session, node))],
    ['Installing dependencies', changes.added.filter(node => !asked.has(node.name)).map(node => entryRow(session, node))]
  ].filter(([, list]) => list.length)
  const bytes = changes.fresh.reduce((sum, node) => sum + (node.dist?.unpackedSize ?? 0), 0)
  if (!o.quiet) {
    out(table(sections))
    out(summary([['Install', changes.added.length], ['Reinstall', changes.reinstalled.length], ['Upgrade', changes.upgraded.length]]))
    out(`Total download size: ${size(bytes).trim()}\nInstalled size: ${size(bytes).trim()}`)
  }
  if (!approve(o)) return 1
  if (!o.quiet) out('Downloading Packages:')
  transaction(o)
  progress(session, o, changes.fresh, o.verb === 'reinstall' ? 'Reinstalling' : 'Installing')
  const code = await engine.apply(plan)
  if (code) throw new Failure(`Error: Transaction failed (${command} returned ${code})`, 1)
  if (!o.quiet) {
    out('')
    out(`Installed:\n${changes.fresh.map(node => `  ${nevra(session, { entry: node, scope: session.scope })}`).sort().join('\n')}\n`)
  }
  say(o, 'Complete!')
  return 0
}

async function remove(session, o) {
  if (!o.targets.length) throw new Failure('Error: Need to pass a list of pkgs to remove', 1)
  const found = translate(session, MANAGER, expand(o.targets))
  for (const { name } of found.provided) err(`Error: ${name} is part of ecmaOS and cannot be removed`)
  if (found.provided.length) throw new Failure('', 1)
  await refuse(session, o, { provided: [], missing: found.missing }, 'remove')
  const targets = []
  for (const request of found.requests) {
    const present = session.db.versionsOf(request.name)
    if (present.length) targets.push(...present)
    else err(`No match for argument: ${request.asked}`)
  }
  say(o, 'Dependencies resolved.')
  if (!targets.length) { say(o, 'Nothing to do.\nComplete!'); return 0 }
  const rowsOf = targets.map(entry => ({ ...entryRow(session, entry, '@System'), size: size(sizeOf(directoryOf(session.scope, entry))) }))
  if (!o.quiet) {
    out(table([['Removing', rowsOf]]))
    out(summary([['Remove', targets.length]]))
    out(`Freed space: ${size(targets.reduce((sum, entry) => sum + sizeOf(directoryOf(session.scope, entry)), 0)).trim()}`)
  }
  if (!approve(o)) return 1
  transaction(o)
  targets.forEach((entry, index) => { if (!o.quiet) out(`  ${'Erasing'.padEnd(16)}: ${displayName(session, MANAGER, entry)}-${entry.version}-${RELEASE}`.padEnd(70) + `${index + 1}/${targets.length}`) })
  const code = await session.engine.remove(found.requests.map(request => request.name), { autoremove: o.verb === 'autoremove' })
  if (code) throw new Failure('Error: Transaction failed', 1)
  if (!o.quiet) out(`\nRemoved:\n${targets.map(entry => `  ${displayName(session, MANAGER, entry)}-${entry.version}-${RELEASE}`).sort().join('\n')}\n`)
  say(o, 'Complete!')
  return 0
}

async function autoremove(session, o) {
  const orphans = session.db.orphans()
  say(o, 'Dependencies resolved.')
  if (!orphans.length) { say(o, 'Nothing to do.\nComplete!'); return 0 }
  if (!o.quiet) {
    out(table([['Removing unused dependencies', orphans.map(entry => ({ ...entryRow(session, entry, '@System'), size: size(sizeOf(directoryOf(session.scope, entry))) }))]]))
    out(summary([['Remove', orphans.length]]))
  }
  if (!approve(o)) return 1
  transaction(o)
  const ok = session.engine.autoremove(true)
  session.db.save()
  if (!ok) throw new Failure('Error: Transaction failed', 1)
  if (!o.quiet) out(`\nRemoved:\n${orphans.map(entry => `  ${displayName(session, MANAGER, entry)}-${entry.version}-${RELEASE}`).sort().join('\n')}\n`)
  say(o, 'Complete!')
  return 0
}

/** Refreshes the package index; says so the way `dnf makecache` does */
async function refresh(session, o) {
  try {
    const result = await refreshIndex(session.registry, session.scope, { ignoreSignatures: o.ignoreSignatures })
    say(o, `${REPO}  ${result.updated ? 'Fetched' : 'Up to date:'} @ecmaos/package-index ${result.version}`)
  } catch (error) {
    err(`Warning: failed to fetch the package index: ${error instanceof Error ? error.message : String(error)}`)
    err('Warning: using the package index built into ecmaOS.')
  }
}

async function upgrade(session, o, command) {
  if (!o.offline) await refresh(session, o)
  const latest = await latestOf(session.registry, session.db.upgradable(), message => err(`Warning: ${message}`))
  const due = newer(session.db.upgradable(), latest)
  say(o, 'Dependencies resolved.')
  if (o.targets.length) {
    const wanted = new Set(translate(session, MANAGER, expand(o.targets)).requests.map(request => request.name))
    due.splice(0, due.length, ...due.filter(entry => wanted.has(entry.name)))
  }
  if (!due.length) { say(o, 'Nothing to do.\nComplete!'); return 0 }
  const plan = await resolve(session, due.map(entry => ({ name: entry.name, range: latest[entry.name].latest, ...(entry.explicit ? {} : { auto: true }) })))
  const changes = session.engine.changes(plan)
  if (!o.quiet) {
    out(table([['Upgrading', changes.upgraded.map(node => entryRow(session, node))], ['Installing dependencies', changes.added.map(node => entryRow(session, node))]].filter(([, list]) => list.length)))
    out(summary([['Install', changes.added.length], ['Upgrade', changes.upgraded.length]]))
  }
  if (!approve(o)) return 1
  transaction(o)
  progress(session, o, changes.fresh, 'Upgrading')
  const code = await session.engine.apply(plan)
  if (code) throw new Failure(`Error: Transaction failed (${command} returned ${code})`, 1)
  if (!o.quiet) out(`\nUpgraded:\n${changes.upgraded.map(node => `  ${displayName(session, MANAGER, node)}-${node.version}-${RELEASE}`).sort().join('\n')}\n`)
  say(o, 'Complete!')
  return 0
}

/** `dnf check-update`: the packages that can be upgraded, and exit status 100 when there are some */
async function checkUpdate(session, o) {
  if (!o.offline) await refresh(session, o)
  const latest = await latestOf(session.registry, session.db.upgradable(), message => err(`Warning: ${message}`))
  const due = newer(session.db.upgradable(), latest)
  if (!due.length) return 0
  out('')
  for (const entry of due) out(`${`${displayName(session, MANAGER, entry)}.${archOf(manifestOf(session.scope, entry))}`.padEnd(40)} ${`${latest[entry.name].latest}-${RELEASE}`.padEnd(20)} ${REPO}`)
  return 100
}

async function makecache(session, o) {
  await refresh(session, o)
  say(o, 'Metadata cache created.')
  return 0
}

function clean(session, o) {
  for (const directory of ['tarballs', 'meta']) try { rmRecursive(`${session.scope.cache}/${directory}`) } catch { /* already empty */ }
  say(o, '0 files removed')
  return 0
}

const columns = (name, version, repo) => `${name.padEnd(40)} ${version.padEnd(20)} ${repo}`

async function list(session, o) {
  const kind = o.targets[0] && ['all', 'installed', 'available', 'updates', 'upgrades', 'extras', 'recent'].includes(o.targets[0]) ? o.targets.shift() : (o.listFilter ?? 'all')
  const patterns = o.targets.map(matcher)
  const wanted = name => !patterns.length || patterns.some(test => test(name))
  const present = installed(session)
  const upgradable = new Map(cachedUpgradable(session.registry, present.map(row => row.entry)).map(entry => [entry.name, session.registry.cached(entry.name)['dist-tags'].latest]))
  const lines = []
  if (kind === 'all' || kind === 'installed' || kind === 'extras') {
    const have = rows(session, []).filter(row => wanted(row.name))
    if (have.length) {
      lines.push('Installed Packages')
      for (const row of have) lines.push(columns(`${row.name}.${archOf(manifestOf(row.scope, row.entry))}`, `${row.entry.version}-${RELEASE}`, '@System'))
    }
  }
  if (kind === 'all' || kind === 'available') {
    const have = new Set(present.map(({ entry }) => entry.name))
    const available = []
    for (const [name, entry] of entries(session.index, MANAGER)) {
      if (entry.provided || have.has(entry.package) || !wanted(name)) continue
      const cached = session.registry.cached(entry.package)?.['dist-tags']?.latest
      available.push(columns(`${name}.noarch`, cached ? `${cached}-${RELEASE}` : 'unknown', REPO))
    }
    if (available.length) lines.push('Available Packages', ...available)
  }
  if (kind === 'updates' || kind === 'upgrades') {
    for (const row of rows(session, []).filter(row => wanted(row.name) && upgradable.has(row.entry.name))) lines.push(columns(`${row.name}.${archOf(manifestOf(row.scope, row.entry))}`, `${upgradable.get(row.entry.name)}-${RELEASE}`, REPO))
  }
  if (!lines.length && patterns.length) throw new Failure('Error: No matching Packages to list', 1)
  for (const line of lines) out(line)
  return 0
}

const field = (label, value) => `${label.padEnd(13)}: ${value}`

async function infoOne(session, text) {
  const found = translate(session, MANAGER, expand([text]))
  if (found.provided.length) {
    out(`${field('Name', found.provided[0].name)}\n${field('Version', '(ecmaOS)')}\n${field('Repository', '@System')}\n${field('Summary', found.provided[0].note)}\n`)
    return true
  }
  if (!found.requests.length) { err(`Error: No matching Packages to list`); return false }
  const request = found.requests[0]
  const have = find(session, request.asked) ?? find(session, request.name)
  let document
  try { document = await session.registry.document(request.name) } catch { document = undefined }
  const version = document ? pickVersion(document, request.range) : have?.entry.version
  const manifest = document?.versions?.[version] ?? (have ? manifestOf(have.scope, have.entry) : undefined)
  if (!manifest) { err(`Error: No matching Packages to list`); return false }
  const bytes = manifest.dist?.unpackedSize ?? (have ? sizeOf(directoryOf(have.scope, have.entry)) : 0)
  out([
    `${have ? 'Installed Packages' : 'Available Packages'}`,
    field('Name', request.asked),
    field('Version', version),
    field('Release', RELEASE),
    field('Architecture', archOf(manifest)),
    field('Size', size(bytes).trim()),
    field('Source', `${request.asked}-${version}-${RELEASE}.src.rpm`),
    field('Repository', have ? '@System' : REPO),
    field('Summary', String(manifest.description ?? document?.description ?? 'no description').replace(/\s+/g, ' ')),
    field('URL', manifest.homepage ?? document?.homepage ?? 'None'),
    field('License', typeof manifest.license === 'string' ? manifest.license : 'None'),
    field('Description', String(manifest.description ?? document?.description ?? 'no description').replace(/\s+/g, ' ')),
    ''
  ].join('\n'))
  return true
}

async function info(session, o) {
  if (!o.targets.length) {
    for (const row of rows(session, [])) await infoOne(session, row.name)
    return 0
  }
  let ok = true
  for (const target of o.targets) ok = (await infoOne(session, target)) && ok
  return ok ? 0 : 1
}

async function search(session, o) {
  if (!o.targets.length) throw new Failure('Error: search: At least one argument is required', 1)
  const terms = o.targets.map(term => term.toLowerCase())
  const found = []
  for (const [name, entry] of entries(session.index, MANAGER)) {
    const summary = entry.description ?? entry.provided ?? ''
    const haystack = `${name} ${summary}`.toLowerCase()
    if (!terms.every(term => haystack.includes(term))) continue
    found.push({ name, summary, nameMatch: terms.every(term => name.toLowerCase().includes(term)), npm: entry.package })
  }
  let npmFound = []
  try {
    const known = new Set(found.map(row => row.npm))
    npmFound = (await session.registry.search(o.targets.join(' '), 10)).filter(row => !known.has(row.name))
  } catch (error) {
    err(`Warning: could not search ${session.registry.url}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!found.length && !npmFound.length) throw new Failure(`Error: No matches found for: ${o.targets.join(', ')}`, 1)
  const heading = (title, list) => {
    if (!list.length) return
    out(title)
    for (const row of list) out(`${`${row.name}.noarch`} : ${row.summary}`)
    out('')
  }
  const label = `${terms.join(' ')}`
  heading(`========== Name & Summary Matched: ${label} ==========`, found.map(row => ({ name: row.name, summary: row.summary })).sort((a, b) => a.name.localeCompare(b.name)))
  heading(`========== npm Matched: ${label} ==========`, npmFound.map(row => ({ name: row.name, summary: String(row.description ?? '').replace(/\s+/g, ' ') })))
  return 0
}

function provides(session, o) {
  if (!o.targets.length) throw new Failure('Error: dnf provides: At least one argument is required', 1)
  let code = 0
  for (const target of o.targets) {
    const path = target.startsWith('/') ? target : `${getcwd()}/${target}`
    const owner = ownerOf(session, path)
    const row = owner && rows(session, []).find(row => row.entry.name === owner.entry.name)
    if (!row) { err(`Error: No Matches found`); code = 1; continue }
    out(`${nevra(session, row)} : ${descriptionOf(row.scope, row.entry) || row.name}\n${field('Repo', '@System')}\nMatched from:\n${field('Filename', path)}\n`)
  }
  return code
}

function repolist(session) {
  out(`repo id  repo name\n${REPO.padEnd(8)} ${session.registry.url}`)
  return 0
}

/** `dnf group list|info|install|remove|upgrade`: a group is a package of its own here, named by the index */
async function group(session, o, command) {
  const action = o.targets.shift() ?? 'list'
  const groups = Object.entries(session.index.groups ?? {})
  if (action === 'list' || action === 'summary') {
    const have = new Set(installed(session).map(({ entry }) => entry.name))
    const names = groups.map(([name]) => ({ name, installed: have.has(session.index.common[name]?.package) }))
    out(`Available Groups:\n${names.filter(row => !row.installed).map(row => `   ${row.name}`).join('\n')}\n\nInstalled Groups:\n${names.filter(row => row.installed).map(row => `   ${row.name}`).join('\n')}`.replace(/\n\n$/, '\n'))
    return 0
  }
  if (action === 'info') {
    for (const target of o.targets) {
      const entry = session.index.groups?.[groupKey(target)]
      if (!entry) { err(`Error: Group ${target} does not exist`); return 1 }
      out(`Group: ${groupKey(target)}\n Description: ${entry.description}\n Mandatory Packages:\n${entry.members.map(member => `   ${member}`).join('\n')}`)
    }
    return 0
  }
  const verb = { install: 'install', add: 'install', remove: 'remove', erase: 'remove', upgrade: 'upgrade', update: 'upgrade' }[action]
  if (!verb) throw new Failure(`Error: Unknown group command ${action}`, 1)
  if (!o.targets.length) throw new Failure(`Error: group ${action}: At least one argument is required`, 1)
  o.verb = verb
  o.targets = o.targets.map(target => `@${groupKey(target)}`)
  if (verb === 'remove') return await remove(session, o)
  if (verb === 'upgrade') return await upgrade(session, o, command)
  return await install(session, o, command)
}

export async function run(command, args) {
  try {
    const o = parse(args)
    if (o.version) { out(`4.18.2\n  Installed: ${command}-0:4.18.2-1.noarch (ecmaOS, on npm's registry)`); return 0 }
    if (o.help || !o.verb) { out(usage(command)); return o.help ? 0 : 1 }
    if (!VERBS.includes(o.verb)) throw new Failure(`No such command: ${o.verb}. Please use /usr/bin/${command} --help\nIt could be a ${command} plugin command, try: "${command} install 'dnf-command(${o.verb})'"`, 1)
    if (o.verb === 'check') return 0
    const session = open(o, command)
    switch (o.verb) {
      case 'install': case 'reinstall': return await install(session, o, command)
      case 'remove': case 'erase': return await remove(session, o)
      case 'upgrade': case 'update': return await upgrade(session, o, command)
      case 'autoremove': return await autoremove(session, o)
      case 'check-update': return await checkUpdate(session, o)
      case 'makecache': return await makecache(session, o)
      case 'clean': return clean(session, o)
      case 'list': return await list(session, o)
      case 'info': return await info(session, o)
      case 'search': return await search(session, o)
      case 'provides': case 'whatprovides': return provides(session, o)
      case 'repolist': return repolist(session)
      case 'group': case 'groups': return await group(session, o, command)
    }
    return 0
  } catch (error) {
    if (error instanceof Failure) { if (error.message) err(error.message); return error.code }
    err(`Error: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
