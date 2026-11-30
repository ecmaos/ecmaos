/**
 * The npm registry, as `install` reads it. Resolving asks for the abbreviated metadata
 * (`application/vnd.npm.install-v1+json`), a fraction of the full document, which `info` alone fetches. Metadata is
 * cached in the scope's cache (`meta/`), so `--offline` and a registry that cannot be reached still resolve what was
 * seen before; tarballs are cached (`tarballs/`) and checked against their integrity whenever they are used.
 */

import { join } from '../path-utils.mjs'
import { exists, mkdirp, names, readBytes, readJson, writeAtomic } from './io.mjs'

const { env } = globalThis.ecmaosSyscalls

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
const ABBREVIATED = 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8, */*'

export const registryOf = url => String(url || env['REGISTRY'] || DEFAULT_REGISTRY).replace(/\/+$/, '')

const cacheName = name => name.replace('/', '+')

/**
 * The abbreviated document leaves out fields npm does not know, and `ecmaos` (`meta`, `requires`, `recommends`...) is
 * one: a package of ecmaOS's own scopes is asked for whole (there are few versions of each), and so is any package of a
 * registry that is not npm's, which is small enough.
 */
const needsFull = (name, url) => /^@ecmaos(-apps)?\//.test(name) || !/^https:\/\/registry\.npmjs\.org$/i.test(url)

export class RegistryError extends Error {
  /** Set when the registry answered 404: it has no package by that name */
  missing = false
}

export class Registry {
  constructor(url, cache, { offline = false } = {}) {
    this.url = registryOf(url)
    this.cache = cache
    this.offline = offline
    this.seen = new Map()
  }

  urlFor() { return this.url }

  metaPath(name) { return join(this.cache, 'meta', `${cacheName(name)}.json`) }

  /** The abbreviated metadata of `name` as last cached, without asking the registry: `undefined` if never fetched */
  cached(name) {
    const cached = readJson(this.metaPath(name))
    return cached?.registry === this.url ? cached.document : undefined
  }

  /** The abbreviated metadata of `name`, fetched once a run */
  metadata(name) {
    if (!this.seen.has(name)) this.seen.set(name, this.fetchMetadata(name))
    return this.seen.get(name)
  }

  async fetchMetadata(name) {
    const cached = readJson(this.metaPath(name))
    const usable = cached?.registry === this.url ? cached.document : undefined
    if (this.offline) {
      if (usable) return usable
      throw new RegistryError(`${name}: not in the cache, and --offline was given`)
    }
    let response
    try {
      response = await globalThis.fetch(`${this.url}/${name}`, { headers: { Accept: needsFull(name, this.url) ? 'application/json' : ABBREVIATED } })
    } catch (error) {
      if (usable) return usable
      throw new RegistryError(`${this.url}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (response.status === 404) throw Object.assign(new RegistryError(`${name}: no such package in ${this.url}`), { missing: true })
    if (!response.ok) {
      if (usable) return usable
      throw new RegistryError(`${name}: ${this.url} answered ${response.status}`)
    }
    const document = await response.json()
    if (!document?.versions || !document['dist-tags']) throw new RegistryError(`No versions found for ${name}`)
    try { writeAtomic(this.metaPath(name), JSON.stringify({ registry: this.url, fetched: Date.now(), document })) } catch { /* a cache that cannot be written is only slower */ }
    return document
  }

  /** The full document (`description`, `time`, `maintainers` and the rest), not cached */
  async document(name) {
    let response
    try {
      response = await globalThis.fetch(`${this.url}/${name}`)
    } catch (error) {
      throw new RegistryError(`${this.url}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (response.status === 404) throw Object.assign(new RegistryError(`${name}: no such package in ${this.url}`), { missing: true })
    if (!response.ok) throw new RegistryError(`${name}: ${this.url} answered ${response.status}`)
    return await response.json()
  }

  /** `/-/v1/search`: `[{ name, version, description, date, publisher }]` */
  async search(text, size = 20) {
    let response
    try {
      response = await globalThis.fetch(`${this.url}/-/v1/search?text=${encodeURIComponent(text)}&size=${size}`)
    } catch (error) {
      throw new RegistryError(`${this.url}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new RegistryError(`${this.url} answered ${response.status} to a search`)
    const { objects = [] } = await response.json()
    return objects.map(({ package: found }) => found)
  }

  tarballPath(name, version) { return join(this.cache, 'tarballs', `${cacheName(name)}-${version}.tgz`) }

  /**
   * The tarball of `name@version`, from the cache when the copy there passes `check`, else from the registry (and then
   * cached). Gives `{ bytes, path, cached }`; `check(bytes)` returns a reason when the bytes are not the package's.
   */
  async tarball(name, version, dist, check) {
    const path = this.tarballPath(name, version)
    if (exists(path)) {
      const bytes = readBytes(path)
      if (!await check(bytes)) return { bytes, path, cached: true }
    }
    if (this.offline) throw new RegistryError(`${name}@${version}: not in the cache, and --offline was given`)
    if (!dist?.tarball) throw new RegistryError(`No tarball URL found for ${name} v${version}`)
    let response
    try {
      response = await globalThis.fetch(dist.tarball)
    } catch (error) {
      throw new RegistryError(`${dist.tarball}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new RegistryError(`${dist.tarball}: answered ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const problem = await check(bytes)
    if (problem) throw new RegistryError(problem)
    mkdirp(join(this.cache, 'tarballs'))
    writeAtomic(path, bytes)
    return { bytes, path, cached: false }
  }
}

export const SOURCES_DIR = '/etc/ecmaos/sources.d'

/**
 * The registries a system lists in `/etc/ecmaos/sources.d/*.json`, each `{ name, registry, scopes: ["@scope"], priority }`,
 * highest priority first. A file that is not valid JSON, or has no registry, is ignored.
 */
export function readSources(directory = SOURCES_DIR) {
  const sources = []
  let files
  try { files = names(directory).filter(file => file.endsWith('.json')).sort() } catch { return sources }
  for (const file of files) {
    const found = readJson(`${directory}/${file}`)
    for (const source of Array.isArray(found) ? found : [found]) {
      if (!source || typeof source.registry !== 'string' || !source.registry) continue
      sources.push({ name: source.name ?? file.replace(/\.json$/, ''), registry: registryOf(source.registry), scopes: Array.isArray(source.scopes) ? source.scopes.filter(scope => typeof scope === 'string') : [], priority: Number(source.priority) || 0 })
    }
  }
  return sources.sort((a, b) => b.priority - a.priority)
}

/**
 * A registry per package: `@scope/name` goes to the highest-priority source that lists its scope, anything else to the
 * default registry. It answers as one `Registry` does, so what takes a registry takes this.
 */
export class Sources {
  constructor(fallback, sources, cache, { offline = false } = {}) {
    this.fallback = fallback
    this.offline = offline
    this.registries = new Map(sources.map(source => [source.registry, new Registry(source.registry, cache, { offline })]))
    this.sources = sources
  }

  get url() { return this.fallback.url }

  /** The registry that serves `name` */
  for(name) {
    const scope = String(name).startsWith('@') ? String(name).split('/')[0] : undefined
    const source = scope && this.sources.find(item => item.scopes.includes(scope))
    return source ? this.registries.get(source.registry) : this.fallback
  }

  urlFor(name) { return this.for(name).url }
  cached(name) { return this.for(name).cached(name) }
  metadata(name) { return this.for(name).metadata(name) }
  document(name) { return this.for(name).document(name) }
  search(text, size) { return this.fallback.search(text, size) }
  tarball(name, version, dist, check) { return this.for(name).tarball(name, version, dist, check) }
}

/** The registry a command works with: the one `--registry` names, else the system's sources over the default (`$REGISTRY` or npm) */
export function openRegistry(options, cache) {
  const fallback = new Registry(options.registry, cache, { offline: options.offline })
  if (options.registry) return fallback
  const sources = readSources()
  return sources.length ? new Sources(fallback, sources, cache, { offline: options.offline }) : fallback
}
