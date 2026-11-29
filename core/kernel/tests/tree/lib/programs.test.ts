import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { installPrograms, PLACEHOLDER, stagePrograms } from '#lib/programs.ts'
import type { ProgramCatalog, ProgramLauncher } from '#lib/programs.ts'

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Just the corner of the filesystem that `installPrograms` touches. */
function fakeFs(files: Record<string, Uint8Array | { link: string }> = {}) {
  const stat = (path: string) => {
    const file = files[path]
    if (!file) return Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
    const link = !(file instanceof Uint8Array)
    return Promise.resolve({ isFile: () => !link, isSymbolicLink: () => link, size: link ? 0 : (file as Uint8Array).length })
  }
  return {
    files,
    stat, lstat: stat,
    unlink: (path: string) => { delete files[path]; return Promise.resolve() },
    writeFile: (path: string, data: Uint8Array | string) => { files[path] = data as Uint8Array; return Promise.resolve() },
    mkdir: () => Promise.resolve(),
    readFile: (path: string) => files[path] ? Promise.resolve(typeof files[path] === 'string' ? files[path] as unknown as string : new TextDecoder().decode(files[path] as Uint8Array)) : Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
  } as any
}

function setup(programs: Record<string, Uint8Array>, options: { missing?: string[], corrupt?: string[], desktop?: Record<string, ProgramLauncher>, app?: Record<string, Record<string, unknown>> } = {}) {
  const catalog: ProgramCatalog = {
    packages: [{
      name: '@ecmaos/coreutils-test', path: 'test',
      programs: Object.fromEntries(Object.entries(programs).map(([name, bytes]) => [name, { file: `${name}.wasm`, size: bytes.length, sha256: sha256(bytes), version: '1', license: 'MIT', description: name, ...(options.desktop?.[name] ? { desktop: options.desktop[name] } : {}), ...(options.app?.[name] ? { app: options.app[name] } : {}) }]))
    }]
  }
  const requests: string[] = []
  const fetcher = (url: string) => {
    requests.push(url)
    if (url.endsWith('index.json')) return Promise.resolve(new Response(JSON.stringify(catalog)))
    const name = /\/test\/(\w+)\.wasm/.exec(url)?.[1] ?? ''
    if (options.missing?.includes(name)) return Promise.resolve(new Response('no', { status: 404 }))
    const bytes = options.corrupt?.includes(name) ? new Uint8Array(programs[name]!.map(byte => byte ^ 1)) : programs[name]!
    return Promise.resolve(new Response(bytes))
  }
  let stamps: Record<string, string> = {}
  return { requests, fetcher, stamps: { read: () => ({ ...stamps }), write: (next: Record<string, string>) => { stamps = next } }, current: () => stamps }
}

const a = new Uint8Array([0, 0x61, 0x73, 0x6d, 1])
const b = new Uint8Array([0, 0x61, 0x73, 0x6d, 2, 3])

describe('installPrograms', () => {
  it('writes each program and records what it wrote', async () => {
    const env = setup({ alpha: a, beta: b })
    const fs = fakeFs()
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    expect(result.installed.sort()).toEqual(['alpha', 'beta'])
    expect(fs.files['/bin/alpha']).toEqual(a)
    expect(Object.keys(env.current()).sort()).toEqual(['alpha', 'beta'])
  })

  it('fetches nothing on the next boot, and again when the catalog changes', async () => {
    const env = setup({ alpha: a })
    const fs = fakeFs()
    await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    env.requests.length = 0
    const again = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    expect(again.current).toEqual(['alpha'])
    expect(env.requests).toEqual(['http://x/programs/index.json'])

    const upgraded = setup({ alpha: b })
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: upgraded.fetcher })
    expect(result.installed).toEqual(['alpha'])
    expect(fs.files['/bin/alpha']).toEqual(b)
  })

  it('puts a program back when it was deleted', async () => {
    const env = setup({ alpha: a })
    const fs = fakeFs()
    await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    delete fs.files['/bin/alpha']
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    expect(result.installed).toEqual(['alpha'])
  })

  it('names the hash a version in the URL, so a changed program is never served from cache', async () => {
    const env = setup({ alpha: a })
    await installPrograms(fakeFs(), { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    expect(env.requests[1]).toBe(`http://x/programs/test/alpha.wasm?v=${sha256(a).slice(0, 16)}`)
  })

  it('reports a bad program and still installs the rest', async () => {
    const env = setup({ alpha: a, beta: b, gamma: new Uint8Array([9, 9]) }, { missing: ['alpha'], corrupt: ['gamma'] })
    const fs = fakeFs()
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher })
    expect(result.installed).toEqual(['beta'])
    expect(Object.keys(result.failed).sort()).toEqual(['alpha', 'gamma'])
    expect(fs.files['/bin/alpha']).toBeUndefined()
    expect(fs.files['/bin/gamma']).toBeUndefined()
  })

  it('leaves what is installed alone when the catalog cannot be fetched', async () => {
    const fs = fakeFs({ '/bin/alpha': a })
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: { read: () => ({}), write: () => {} }, fetcher: () => Promise.resolve(new Response('', { status: 503 })) })
    expect(result.installed).toEqual([])
    expect(result.failed['(catalog)']).toContain('503')
    expect(fs.files['/bin/alpha']).toEqual(a)
  })

  it('skips blacklisted names, and replaces a link with the program', async () => {
    const env = setup({ alpha: a, vim: b })
    const fs = fakeFs({ '/bin/vim': { link: 'vi' } })
    const result = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', skip: name => name === 'alpha', stamps: env.stamps, fetcher: env.fetcher })
    expect(result.installed).toEqual(['vim'])
    expect(fs.files['/bin/alpha']).toBeUndefined()
    expect(fs.files['/bin/vim']).toEqual(b)
  })

  it('stages a placeholder for each program not installed yet, and installs only when started', async () => {
    const env = setup({ alpha: a, beta: b })
    const fs = fakeFs({ '/bin/beta': new Uint8Array([7]) })
    const staged = await stagePrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher, placeholders: true })
    expect(staged.placeholders).toEqual(['alpha'])
    expect(fs.files['/bin/alpha']).toBe(PLACEHOLDER)
    expect(fs.files['/bin/beta']).toEqual(new Uint8Array([7]))   // an older copy stays until the new one lands
    expect(env.requests).toEqual(['http://x/programs/index.json'])

    const result = await staged.start()
    expect(result.installed).toEqual(['alpha', 'beta'])
    expect(fs.files['/bin/alpha']).toEqual(a)
    expect(staged.start()).toBe(staged.start())   // started once
  })

  it('takes away the placeholder of a program that fails, so nothing waits for it', async () => {
    const env = setup({ alpha: a }, { missing: ['alpha'] })
    const fs = fakeFs()
    const staged = await stagePrograms(fs, { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher, placeholders: true })
    expect(fs.files['/bin/alpha']).toBeDefined()
    expect(Object.keys((await staged.start()).failed)).toEqual(['alpha'])
    expect(fs.files['/bin/alpha']).toBeUndefined()
  })

  describe('runtime', () => {
    const runtime = new Uint8Array([1, 2, 3, 4])
    const withRuntime = (corrupt = false) => {
      const env = setup({ alpha: a })
      const inner = env.fetcher
      const fetcher = (url: string) => {
        if (url.endsWith('index.json')) {
          const catalog: ProgramCatalog = { packages: [{ name: 'p', path: 'test', programs: { alpha: { file: 'alpha.wasm', size: a.length, sha256: sha256(a), version: '1', license: 'MIT', description: 'a', runtime: { file: 'alpha-runtime.tar.gz', size: runtime.length, sha256: sha256(runtime) } } } }] }
          env.requests.push(url)
          return Promise.resolve(new Response(JSON.stringify(catalog)))
        }
        if (url.includes('alpha-runtime.tar.gz')) { env.requests.push(url); return Promise.resolve(new Response(corrupt ? new Uint8Array([9, 9, 9, 9]) : runtime)) }
        return inner(url)
      }
      return { ...env, fetcher }
    }

    it('unpacks a program\'s runtime once, and again when it changes', async () => {
      const env = withRuntime()
      const unpacked: Uint8Array[] = []
      const options = { catalogUrl: 'http://x/programs/index.json', stamps: env.stamps, fetcher: env.fetcher, extract: async (bytes: Uint8Array) => { unpacked.push(bytes) } }
      await installPrograms(fakeFs(), options)
      expect(unpacked).toEqual([runtime])
      expect(env.current()['alpha:runtime']).toBe(sha256(runtime))
      await installPrograms(fakeFs(), options)
      expect(unpacked).toHaveLength(1)
    })

    it('does not fetch a runtime nobody can unpack, and reports one that does not match', async () => {
      const without = withRuntime()
      await installPrograms(fakeFs(), { catalogUrl: 'http://x/programs/index.json', stamps: without.stamps, fetcher: without.fetcher })
      expect(without.requests.some(url => url.includes('runtime'))).toBe(false)

      const bad = withRuntime(true)
      const unpacked: Uint8Array[] = []
      const result = await installPrograms(fakeFs(), { catalogUrl: 'http://x/programs/index.json', stamps: bad.stamps, fetcher: bad.fetcher, extract: async bytes => { unpacked.push(bytes) } })
      expect(Object.keys(result.failed)).toEqual(['alpha (runtime)'])
      expect(unpacked).toHaveLength(0)
      expect(result.installed).toEqual(['alpha'])
    })
  })
})

describe('the start menu entry of a program', () => {
  const doom = { name: 'Doom', categories: ['Game'], wayland: true }

  it('is written beside the program, and not again when it is current', async () => {
    const env = setup({ alpha: a, beta: b }, { desktop: { alpha: doom } })
    const fs = fakeFs()
    await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', fetcher: env.fetcher, stamps: env.stamps })
    expect(String(fs.files['/usr/share/applications/alpha.desktop'])).toContain('Name=Doom')
    expect(fs.files['/usr/share/applications/beta.desktop']).toBeUndefined()
    // a copy a user changed is put back, so the menu follows the catalog
    fs.files['/usr/share/applications/alpha.desktop'] = 'changed' as unknown as Uint8Array
    const again = await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', fetcher: env.fetcher, stamps: env.stamps })
    expect(again.current).toContain('alpha')
    expect(String(fs.files['/usr/share/applications/alpha.desktop'])).toContain('Name=Doom')
  })

  it('has the app manifest of an app, written where /bin/app looks since there is no package beside the file', async () => {
    const env = setup({ alpha: a, beta: b }, { app: { alpha: { title: 'Alpha', privileged: true } } })
    const fs = fakeFs()
    await installPrograms(fs, { catalogUrl: 'http://x/programs/index.json', fetcher: env.fetcher, stamps: env.stamps })
    expect(JSON.parse(String(fs.files['/usr/share/ecmaos/apps/alpha.json']))).toEqual({ title: 'Alpha', privileged: true })
    expect(fs.files['/usr/share/ecmaos/apps/beta.json']).toBeUndefined()
  })

  it('formats a launcher the desktop reads', async () => {
    const { launcherFile } = await import('#lib/programs.ts')
    expect(launcherFile('doom', { name: 'Doom', comment: 'a\nb', categories: ['Game', 'Shooter'], wayland: true })).toBe(
      '[Desktop Entry]\nType=Application\nName=Doom\nComment=a b\nExec=doom\nTerminal=false\nX-ecmaOS-Wayland=true\nCategories=Game;Shooter;\n')
    expect(launcherFile('bc', { name: 'Calculator', categories: [], terminal: true, exec: 'bc -l' })).toBe('[Desktop Entry]\nType=Application\nName=Calculator\nExec=bc -l\nTerminal=true\n')
  })
})
