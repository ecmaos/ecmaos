import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'
import { readManifest } from '#lib/app-host.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * An app the boot catalog puts in `/bin` (the desktop) has no package.json beside it, so what its package says (that it is
 * privileged) is written to `/usr/share/ecmaos/apps/<name>.json`. It counts on the terms a package.json does: root's, and no
 * one else can write it. Without it the desktop was sandboxed and `startx` died on `params.kernel` being undefined.
 */
describe('the manifest of an app the boot catalog put in /bin', () => {
  let kernel: Kernel
  const fs = () => kernel.filesystem.fs

  beforeAll(async () => {
    kernel = new Kernel({ credentials: { username: 'root', password: 'root' }, dom: TestDomOptions, filesystem: DefaultFilesystemOptions, log: TestLogOptions })
    await kernel.boot()
    await fs().mkdir('/usr/share/ecmaos/apps', { recursive: true })
    await fs().writeFile('/bin/zz-app', '#!/bin/app\n', { mode: 0o755 })
  })

  it('is read from the file boot wrote, so a privileged app is privileged', async () => {
    await fs().writeFile('/usr/share/ecmaos/apps/zz-app.json', JSON.stringify({ title: 'Z', privileged: true }), { mode: 0o644 })
    expect(await readManifest(kernel, '/bin/zz-app')).toMatchObject({ title: 'Z', privileged: true })
  })

  it('does not count when someone other than root could have written it', async () => {
    await fs().chmod('/usr/share/ecmaos/apps/zz-app.json', 0o666)
    expect((await readManifest(kernel, '/bin/zz-app')).privileged).toBe(false)
    await fs().chmod('/usr/share/ecmaos/apps/zz-app.json', 0o644)
    await fs().chown('/usr/share/ecmaos/apps/zz-app.json', 1000, 1000)
    expect((await readManifest(kernel, '/bin/zz-app')).privileged).toBe(false)
  })

  it('leaves a program with no manifest sandboxed, and the manifest of a package wins over it', async () => {
    await fs().writeFile('/bin/zz-plain', '#!/bin/app\n', { mode: 0o755 })
    expect(await readManifest(kernel, '/bin/zz-plain')).toEqual({})
    await fs().mkdir('/usr/lib/zz/1.0.0/dist', { recursive: true })
    await fs().writeFile('/usr/lib/zz/1.0.0/package.json', JSON.stringify({ ecmaos: { app: { title: 'Package' } } }), { mode: 0o644 })
    await fs().writeFile('/usr/lib/zz/1.0.0/dist/index.js', '#!/bin/app\n', { mode: 0o755 })
    await fs().symlink('/usr/lib/zz/1.0.0/dist/index.js', '/bin/zz-app2')
    await fs().writeFile('/usr/share/ecmaos/apps/zz-app2.json', JSON.stringify({ title: 'Sidecar', privileged: true }), { mode: 0o644 })
    expect(await readManifest(kernel, '/bin/zz-app2')).toMatchObject({ title: 'Package', privileged: false })
  })
})
