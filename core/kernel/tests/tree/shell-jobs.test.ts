import { beforeAll, describe, expect, it } from 'vitest'

import { Kernel } from '#kernel.ts'
import { DefaultFilesystemOptions } from '#filesystem.ts'

import { TestDomOptions, TestLogOptions } from './fixtures/kernel.fixtures'

/**
 * `&` background execution and the job table's states (running, done, stopped, running again). The pipelines are all
 * coreutils (`sleep`, `echo`, `true`, `false`); `execve-js.test.ts` and `bin-node-execve.test.ts` cover job control
 * on real processes.
 */
describe('Shell job control - & background execution and the job table', () => {
  let kernel: Kernel

  beforeAll(async () => {
    kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()

    // A command's stdout is a device write to `/dev/console`, which throws `ENXIO` until some terminal has attached,
    // so a terminal is mounted here to give it a target.
    const container = document.createElement('div')
    document.body.appendChild(container)
    kernel.terminal.mount(container)
  })

  it('`&` returns to the caller immediately without waiting for the backgrounded pipeline', async () => {
    const start = Date.now()
    const code = await kernel.shell.execute('sleep 4 &')
    const elapsed = Date.now() - start

    // execute() itself only had to launch the job, not run it - if this were still treated like
    // `;` (the old behavior) this would take >= 2000ms.
    expect(elapsed).toBeLessThan(500)
    expect(code).toBe(0) // `&`'s own line reports success at the shell level, not the job's eventual exit

    // Let the background job actually finish so it doesn't leak into a later test.
    await kernel.shell.wait()
  })

  it('registers a Job with the command line, background: true, and eventually status "done"', async () => {
    await kernel.shell.execute('echo backgrounded &')
    // Give the microtask queue a beat to register the job before inspecting it.
    await new Promise(resolve => setTimeout(resolve, 10))

    const jobs = kernel.shell.listJobs()
    const job = jobs[jobs.length - 1]
    expect(job).toBeDefined()
    expect(job!.background).toBe(true)
    expect(job!.commandLine).toBe('echo backgrounded')

    const codes = await job!.done
    expect(codes).toEqual([0])
    expect(job!.status).toBe('done')
    expect(job!.exitCodes).toEqual([0])
  })

  it('a finished foreground job gives its number back, as in bash', async () => {
    await kernel.shell.execute('true')
    await kernel.shell.execute('true')
    const jobs = kernel.shell.listJobs()
    const [first, second] = [jobs[jobs.length - 2]!, jobs[jobs.length - 1]!]
    expect(second.id).toBe(first.id)
  })

  it('assigns increasing job ids across multiple backgrounded pipelines', async () => {
    await kernel.shell.execute('true &')
    await new Promise(resolve => setTimeout(resolve, 10))
    const firstId = kernel.shell.listJobs()[kernel.shell.listJobs().length - 1]!.id

    await kernel.shell.execute('true &')
    await new Promise(resolve => setTimeout(resolve, 10))
    const secondId = kernel.shell.listJobs()[kernel.shell.listJobs().length - 1]!.id

    expect(secondId).toBe(firstId + 1)
    await kernel.shell.wait()
  })

  it('`wait` with no argument waits for every currently-tracked non-done job', async () => {
    // The jobs end when the test says so, not after a time: under load `&` can take longer to return than any
    // sleep a test could pick, and a job that has already finished proves nothing about `wait`.
    const release = '/tmp/wait-all-release'
    await kernel.filesystem.fs.rm(release).catch(() => {})
    const holdUntilReleased = `ecmash -c 'until [ -e ${release} ]; do sleep 0.1; done' &`
    await kernel.shell.execute(holdUntilReleased)
    await kernel.shell.execute(holdUntilReleased)

    const jobs = kernel.shell.listJobs()
    const pending = jobs.slice(-2)
    expect(pending.every(job => job.status !== 'done')).toBe(true)

    await kernel.filesystem.fs.writeFile(release, '')
    await kernel.shell.wait()
    expect(pending.every(job => job.status === 'done')).toBe(true)
  }, 60000)

  it('`wait %N` waits for and returns a single job\'s exit code', async () => {
    await kernel.shell.execute('false &')
    await new Promise(resolve => setTimeout(resolve, 10))
    const job = kernel.shell.listJobs()[kernel.shell.listJobs().length - 1]!

    const code = await kernel.shell.wait(`%${job.id}`)
    expect(code).toBe(1)
    expect(job.status).toBe('done')
  })

  it('getJob resolves %%, %+, %-, and bare (most-recent) specs', async () => {
    await kernel.shell.execute('true &')
    await new Promise(resolve => setTimeout(resolve, 10))
    await kernel.shell.execute('true &')
    await new Promise(resolve => setTimeout(resolve, 10))

    const jobs = kernel.shell.listJobs()
    const mostRecent = jobs[jobs.length - 1]!
    const previous = jobs[jobs.length - 2]!

    expect(kernel.shell.getJob()).toBe(mostRecent)
    expect(kernel.shell.getJob('%%')).toBe(mostRecent)
    expect(kernel.shell.getJob('%+')).toBe(mostRecent)
    expect(kernel.shell.getJob('%-')).toBe(previous)
    expect(kernel.shell.getJob(`%${mostRecent.id}`)).toBe(mostRecent)
    expect(kernel.shell.getJob('%nonexistent-command-name')).toBeUndefined()

    await kernel.shell.wait()
  })

  it('foregroundJob is set while a foreground pipeline runs and cleared once it settles', async () => {
    expect(kernel.shell.foregroundJob).toBeUndefined()

    const promise = kernel.shell.execute('sleep 0.2')
    // execute()'s pre-pipeline expansion work (parseCommandSubstitution/tilde/history-bang/glob)
    // has its own await points before runForeground actually registers a job, so poll briefly
    // rather than assuming foregroundJob is set the instant execute() is called.
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(kernel.shell.foregroundJob).toBeDefined()
    expect(kernel.shell.foregroundJob!.status).toBe('running')

    await promise
    expect(kernel.shell.foregroundJob).toBeUndefined()
  })

  it('foregroundJob is never set for a backgrounded pipeline', async () => {
    await kernel.shell.execute('sleep 0.1 &')
    expect(kernel.shell.foregroundJob).toBeUndefined()
    await kernel.shell.wait()
  })

  it('bg() on a job that is not stopped is a no-op that returns the job unchanged', async () => {
    await kernel.shell.execute('sleep 0.1 &')
    await new Promise(resolve => setTimeout(resolve, 10))
    const job = kernel.shell.listJobs()[kernel.shell.listJobs().length - 1]!
    expect(job.status).toBe('running')

    const result = kernel.shell.bg(`%${job.id}`)
    expect(result).toBe(job)
    expect(job.status).toBe('running') // unchanged: bg() only acts on a stopped job

    await kernel.shell.wait()
  })

  it('fg() on an unknown job spec resolves undefined rather than throwing', async () => {
    const code = await kernel.shell.fg('%does-not-exist')
    expect(code).toBeUndefined()
  })

  it('wait() on an unknown job spec resolves undefined rather than throwing', async () => {
    const code = await kernel.shell.wait('%does-not-exist')
    expect(code).toBeUndefined()
  })

  it('disown drops a job from the table and prints no Done notice', async () => {
    kernel.shell.takeJobNotifications()
    await kernel.shell.execute('true &')
    const job = kernel.shell.listJobs().at(-1)!
    expect(await kernel.shell.execute(`disown %${job.id}`)).toBe(0)
    expect(kernel.shell.listJobs()).not.toContain(job)
    await job.done
    expect(kernel.shell.takeJobNotifications()).toEqual([])
    expect(await kernel.shell.execute('disown %99')).toBe(1)
  })

  it('a bare wait inside a script under `exec >` waits for background jobs, not for itself', async () => {
    // Under `exec > file` a builtin runs as a foreground pipeline, which is in the job table too.
    const out = '/tmp/wait-exec.out'
    try { await kernel.filesystem.fs.unlink(out) } catch { /* absent */ }
    await kernel.filesystem.fs.writeFile('/tmp/wait-exec.sh', `exec > ${out}\nsleep 0.1 &\nwait\necho done`)
    const code = await Promise.race([
      kernel.execute({ command: '/tmp/wait-exec.sh', shell: kernel.shell }),
      new Promise<string>(resolve => setTimeout(() => resolve('hung'), 5000))
    ])
    expect(code).toBe(0)
    expect(await kernel.filesystem.fs.readFile(out, 'utf-8')).toBe('done\n')
  }, 10000)

  it('a background subshell is a job labelled by its kind, not by an empty command', async () => {
    await kernel.shell.execute('(true) &')
    // the subshell's own commands register jobs of their own, so pick this one out by its label
    const job = kernel.shell.listJobs().filter(candidate => candidate.commandLine === '( ... )').at(-1)!
    expect(job).toBeDefined()
    await job.done
  })

  it('a pure-coreutil job never acquires a real process handle', async () => {
    // `test` is the one coreutil still on the in-process path
    await kernel.shell.execute('test 1 = 1 &')
    await new Promise(resolve => setTimeout(resolve, 10))
    const job = kernel.shell.listJobs()[kernel.shell.listJobs().length - 1]!
    expect(job.processes).toEqual([])
    await kernel.shell.wait()
  })
})

describe('Shell job control - Done notices at the next prompt', () => {
  it('reports a finished background job once and retires it from `jobs`', async () => {
    const kernel = new Kernel({
      credentials: { username: 'root', password: 'root' },
      dom: TestDomOptions,
      filesystem: DefaultFilesystemOptions,
      log: TestLogOptions
    })
    await kernel.boot()
    await kernel.shell.execute('true &')
    const job = kernel.shell.listJobs().at(-1)!
    await job.done
    const first = kernel.shell.takeJobNotifications()
    expect(first).toHaveLength(1)
    expect(first[0]).toMatch(/^\[\d+\][+ -]  Done\s+true &$/)
    expect(kernel.shell.takeJobNotifications()).toEqual([])
  })
})
