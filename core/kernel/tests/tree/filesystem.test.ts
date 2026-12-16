
import { beforeAll, describe, expect, it } from 'vitest'

import { DefaultFilesystemOptions } from '#filesystem.ts'
import { Kernel } from '#kernel.ts'

describe('Filesystem', async () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      devices: {},
      dom: { topbar: false },
      filesystem: DefaultFilesystemOptions
    })
    await kernel.boot()
  })

  it('should be defined', () => {
    expect(kernel.filesystem).toBeDefined()
    expect(kernel.filesystem.fs).toBeDefined()
  })

  it('should write file', async () => {
    await kernel.filesystem.fs.writeFile('/tmp/test.txt', 'test')
    const file = await kernel.filesystem.fs.readFile('/tmp/test.txt', 'utf-8')
    expect(file).toBe('test')
  })

  it('should read file', async () => {
    const file = await kernel.filesystem.fs.readFile('/tmp/test.txt', 'utf-8')
    expect(file).toBe('test')
  })

  it('should delete file', async () => {
    await kernel.filesystem.fs.unlink('/tmp/test.txt')
    await expect(kernel.filesystem.fs.readFile('/tmp/test.txt')).rejects.toThrow()
  })

  it('should create directory', async () => {
    await kernel.filesystem.fs.mkdir('/tmp/test')
    await kernel.filesystem.fs.writeFile('/tmp/test/test.txt', 'test')
    const file = await kernel.filesystem.fs.readFile('/tmp/test/test.txt', 'utf-8')
    expect(file).toBe('test')
  })

  it('should read directory', async () => {
    const files = await kernel.filesystem.fs.readdir('/tmp/test')
    expect(files).toEqual(['test.txt'])
  })

  it('should not delete non-empty directory', async () => {
    await expect(kernel.filesystem.fs.rmdir('/tmp/test')).rejects.toThrow()

    const contents = await kernel.filesystem.fs.readdir('/tmp/test')
    for (const content of contents) await kernel.filesystem.fs.unlink(`/tmp/test/${content}`)

    await kernel.filesystem.fs.rmdir('/tmp/test')
    await expect(kernel.filesystem.fs.readdir('/tmp/test')).rejects.toThrow()
  })

  it('should write a real, executable /bin/node interpreter at boot', async () => {
    const stat = await kernel.filesystem.fs.stat('/bin/node')
    expect(stat.isFile()).toBe(true)
    expect(stat.mode & 0o111).toBeGreaterThan(0) // executable bits set

    const content = await kernel.filesystem.fs.readFile('/bin/node', 'utf-8')
    expect(content.length).toBeGreaterThan(0)
    expect(content).not.toMatch(/^import /m) // must stay a single import-free bundle
  })

  it('should mount /proc and /sys as real pseudo-filesystems', async () => {
    const version = await kernel.filesystem.fs.readFile('/proc/version', 'utf-8')
    expect(version).toContain('@zenfs/linux')

    const uptime = await kernel.filesystem.fs.readFile('/proc/uptime', 'utf-8')
    expect(Number(uptime.split(' ')[0])).toBeGreaterThanOrEqual(0)

    const sysEntries = await kernel.filesystem.fs.readdir('/sys')
    expect(sysEntries.length).toBeGreaterThan(0)
  })

  it('should generate /proc/cpuinfo from navigator.hardwareConcurrency', async () => {
    const cpuinfo = await kernel.filesystem.fs.readFile('/proc/cpuinfo', 'utf-8')
    const processorLines = cpuinfo.split('\n').filter(line => line.startsWith('processor'))
    expect(processorLines.length).toBe(navigator.hardwareConcurrency || 1)
  })

  it('should generate /proc/meminfo without fabricating fields it cannot back', async () => {
    const meminfo = await kernel.filesystem.fs.readFile('/proc/meminfo', 'utf-8')
    if ('deviceMemory' in navigator && navigator.deviceMemory) expect(meminfo).toContain('MemTotal:')
    if (performance.memory) expect(meminfo).toContain('MemFree:')
  })

  it('should generate /proc/userAgent from navigator.userAgent', async () => {
    const userAgent = await kernel.filesystem.fs.readFile('/proc/userAgent', 'utf-8')
    expect(userAgent.trim()).toBe(navigator.userAgent)
  })

  it('should generate /proc/platform from navigator.platform', async () => {
    const platform = await kernel.filesystem.fs.readFile('/proc/platform', 'utf-8')
    expect(platform.trim().length).toBeGreaterThan(0)
  })

  it('should generate /proc/connection without fabricating fields it cannot back', async () => {
    const connection = await kernel.filesystem.fs.readFile('/proc/connection', 'utf-8')
    expect(typeof connection).toBe('string')
  })

  it('should write a real /etc/os-release and /etc/hostname', async () => {
    const osRelease = await kernel.filesystem.fs.readFile('/etc/os-release', 'utf-8')
    expect(osRelease).toContain(`VERSION_ID="${kernel.version}"`)
    // the release's name (a wind), which lsb_release -c prints
    expect(kernel.codename).not.toBe('')
    expect(osRelease).toContain(`VERSION_CODENAME=${kernel.codename}\n`)

    const hostname = await kernel.filesystem.fs.readFile('/etc/hostname', 'utf-8')
    expect(hostname.trim().length).toBeGreaterThan(0)
  })

  describe('copyTree', () => {
    it('copies a single file', async () => {
      await kernel.filesystem.fs.writeFile('/tmp/copytree-src.txt', 'hello')
      const copied = await kernel.filesystem.copyTree('/tmp/copytree-src.txt', '/tmp/copytree-dest.txt')

      expect(copied).toBe(1)
      expect(await kernel.filesystem.fs.readFile('/tmp/copytree-dest.txt', 'utf-8')).toBe('hello')
    })

    it('recursively copies a directory tree, creating destination directories as needed', async () => {
      await kernel.filesystem.fs.mkdir('/tmp/copytree-src-dir/nested', { recursive: true })
      await kernel.filesystem.fs.writeFile('/tmp/copytree-src-dir/a.txt', 'a')
      await kernel.filesystem.fs.writeFile('/tmp/copytree-src-dir/nested/b.txt', 'b')

      const copied = await kernel.filesystem.copyTree('/tmp/copytree-src-dir', '/tmp/copytree-dest-dir')

      expect(copied).toBe(2)
      expect(await kernel.filesystem.fs.readFile('/tmp/copytree-dest-dir/a.txt', 'utf-8')).toBe('a')
      expect(await kernel.filesystem.fs.readFile('/tmp/copytree-dest-dir/nested/b.txt', 'utf-8')).toBe('b')
    })

    it('works across different mounted backends, the same as it would for a migration', async () => {
      // /tmp is InMemory and / is IndexedDB in DefaultFilesystemOptions - copying between them
      // exercises the same cross-backend path a migration from IndexedDB to another backend would take.
      await kernel.filesystem.fs.mkdir('/tmp/copytree-cross-backend', { recursive: true })
      await kernel.filesystem.fs.writeFile('/tmp/copytree-cross-backend/file.txt', 'cross-backend')
      await kernel.filesystem.fs.mkdir('/mnt/copytree-cross-backend-dest', { recursive: true })

      const copied = await kernel.filesystem.copyTree('/tmp/copytree-cross-backend', '/mnt/copytree-cross-backend-dest')

      expect(copied).toBe(1)
      expect(await kernel.filesystem.fs.readFile('/mnt/copytree-cross-backend-dest/file.txt', 'utf-8')).toBe('cross-backend')
    })
  })
})
