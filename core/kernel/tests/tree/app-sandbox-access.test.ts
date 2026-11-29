import { beforeAll, describe, expect, it } from 'vitest'
import { bindContext } from '@zenfs/core'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { serveApp } from '#lib/app-host.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

const b64 = (text: string) => ({ $bytes: btoa(text) })
const text = (value: unknown) => atob((value as { $bytes: string }).$bytes)

/**
 * The sandbox's main promise: a sandboxed app can reach only what the user who started it could reach, whatever it asks
 * through the bridge.
 */
describe('a sandboxed app\'s file access', () => {
  let kernel: Kernel
  let asAlice: (op: string, args: unknown[]) => Promise<unknown>
  let asRoot: (op: string, args: unknown[]) => Promise<unknown>

  const serve = (uid: number, gid: number, cwd: string) => {
    let call!: typeof asAlice
    const cred = { uid, gid, suid: uid, sgid: gid, euid: uid, egid: gid, groups: [gid] }
    const context = bindContext({ root: '/', pwd: cwd, credentials: cred })
    const win = { id: `w${uid}`, onCall: (handler: typeof call) => { call = handler }, setTitle() {}, close() {} }
    serveApp(kernel, { context, pid: 1 } as never, win as never, { source: '', command: 'probe', args: [], cwd, env: {}, pid: 1, uid, gid })
    return call
  }

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    const fs = kernel.filesystem.fs
    await fs.mkdir('/home/alice', { recursive: true })
    await fs.chown('/home/alice', 1000, 1000)
    await fs.chmod('/home/alice', 0o700)
    await fs.mkdir('/secret', { recursive: true })
    await fs.chmod('/secret', 0o700)
    await fs.writeFile('/secret/key', 'root only')
    await fs.chmod('/secret/key', 0o600)
    await fs.writeFile('/home/alice/own', 'mine')
    await fs.chown('/home/alice/own', 1000, 1000)
    await fs.symlink('/secret/key', '/home/alice/link')
    asAlice = serve(1000, 1000, '/home/alice')
    asRoot = serve(0, 0, '/')
  }, 60000)

  const denied = /EACCES|permission denied/i

  it('lets root read what alice may not, so the denial is the credentials', async () => {
    expect(text(await asRoot('fs.readFile', ['/secret/key']))).toBe('root only')
  })

  it('refuses alice every read of a root-only file', async () => {
    await expect(asAlice('fs.readFile', ['/secret/key'])).rejects.toThrow(denied)
    await expect(asAlice('fs.readRange', ['/secret/key', 0, 4])).rejects.toThrow(denied)
    await expect(asAlice('fs.stat', ['/secret/key'])).rejects.toThrow(denied)
    await expect(asAlice('fs.readdir', ['/secret'])).rejects.toThrow(denied)
    await expect(asAlice('fs.access', ['/secret/key'])).rejects.toThrow(denied)
  })

  it('refuses alice every change under a root-only directory', async () => {
    await expect(asAlice('fs.writeFile', ['/secret/new', b64('x')])).rejects.toThrow(denied)
    await expect(asAlice('fs.appendFile', ['/secret/key', b64('x')])).rejects.toThrow(denied)
    await expect(asAlice('fs.mkdir', ['/secret/dir'])).rejects.toThrow(denied)
    await expect(asAlice('fs.unlink', ['/secret/key'])).rejects.toThrow(denied)
    await expect(asAlice('fs.rename', ['/secret/key', '/home/alice/stolen'])).rejects.toThrow(denied)
    expect(text(await asRoot('fs.readFile', ['/secret/key']))).toBe('root only')
  })

  it('refuses a way round by relative path or by a link', async () => {
    await expect(asAlice('fs.readFile', ['../../secret/key'])).rejects.toThrow(denied)
    await expect(asAlice('fs.readFile', ['/home/alice/../../secret/key'])).rejects.toThrow(denied)
    await expect(asAlice('fs.readFile', ['link'])).rejects.toThrow(denied)
  })

  it('still lets alice use her own files', async () => {
    expect(text(await asAlice('fs.readFile', ['own']))).toBe('mine')
    await asAlice('fs.writeFile', ['made', b64('hi')])
    expect(text(await asAlice('fs.readFile', ['/home/alice/made']))).toBe('hi')
    expect(await asAlice('fs.readdir', ['/home/alice'])).toContain('made')
  })
})
