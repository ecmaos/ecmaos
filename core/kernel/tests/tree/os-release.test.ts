import { describe, expect, it } from 'vitest'
import { osRelease } from '#lib/os-release.ts'
import { codenameIn } from '#lib/codename.ts'
import codenames from '../../codenames.json' with { type: 'json' }
import pkg from '../../package.json' with { type: 'json' }

const codenameOf = (version: string) => codenameIn(codenames.names, version)

const parse = (text: string) => Object.fromEntries(text.trim().split('\n').map(line => {
  const [key, ...rest] = line.split('=')
  return [key, rest.join('=').replace(/^"(.*)"$/, '$1')]
}))

describe('osRelease', () => {
  it('names the codename beside the version, and on its own as VERSION_CODENAME', () => {
    const os = parse(osRelease({ version: '1.1.0', codename: 'bora' }))
    expect(os['VERSION']).toBe('1.1.0 (Bora)')
    expect(os['VERSION_ID']).toBe('1.1.0')
    expect(os['VERSION_CODENAME']).toBe('bora')
    expect(os['PRETTY_NAME']).toBe('ecmaOS 1.1.0 (Bora)')
    expect(os['ID']).toBe('ecmaos')
  })

  it('leaves the codename out for a version that has none', () => {
    const text = osRelease({ version: '9.9.9' })
    expect(text).not.toContain('VERSION_CODENAME')
    expect(parse(text)['PRETTY_NAME']).toBe('ecmaOS 9.9.9')
  })

  it('carries the build, the colour and the links when it knows them', () => {
    const os = parse(osRelease({ version: '1.1.0', codename: 'bora', buildId: 'abc1234', homepage: 'https://ecmaos.sh', support: 'https://github.com/ecmaos/ecmaos', bugs: 'https://github.com/ecmaos/ecmaos/issues' }))
    expect(os).toMatchObject({ BUILD_ID: 'abc1234', ANSI_COLOR: '0;32', HOME_URL: 'https://ecmaos.sh', SUPPORT_URL: 'https://github.com/ecmaos/ecmaos', BUG_REPORT_URL: 'https://github.com/ecmaos/ecmaos/issues' })
    expect(osRelease({ version: '1.1.0' })).not.toMatch(/BUILD_ID|HOME_URL|SUPPORT_URL|BUG_REPORT_URL/)
  })

  it('ends in a newline, one KEY=value per line', () => {
    const text = osRelease({ version: '1.0.0', codename: 'auster' })
    expect(text.endsWith('\n')).toBe(true)
    for (const line of text.trim().split('\n')) expect(line).toMatch(/^[A-Z_]+=/)
  })
})

describe('codenames.json', () => {
  const names = Object.entries(codenames.names)

  it('names the version this build is, so a release is never made without one', () => {
    expect(codenameOf(pkg.version), `add ${pkg.version.split('.').slice(0, 2).join('.')} to core/kernel/codenames.json`).not.toBe('')
  })

  it('gives a patch release its minor\'s name', () => {
    expect(codenameOf('1.0.5')).toBe(codenameOf('1.0.0'))
    expect(codenameOf('1.1.0')).toBe('bora')
    expect(codenameOf('9.9.0')).toBe('')
  })

  it('is one lowercase word per minor, each used once, in the order of the alphabet', () => {
    const seen = new Set<string>()
    let last = ''
    for (const [version, name] of names) {
      expect(name, version).toMatch(/^[a-z]+$/)
      expect(seen.has(name), `${name} is used twice`).toBe(false)
      seen.add(name)
      expect(name[0]! > last, `${name} does not come after ${last}`).toBe(true)
      last = name[0]!
    }
  })

  it('numbers the minors one after another', () => {
    names.forEach(([version], index) => expect(version).toBe(`1.${index}`))
  })
})
