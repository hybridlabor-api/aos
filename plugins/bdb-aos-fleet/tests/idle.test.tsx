import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]
const START = { cwd: '/x', surface: 'terminal', isInteractive: true } as never
const DAY = 24 * 3600_000

function mocks(on: On, surfaces: string[], entries: unknown[] = []) {
  const n = { list: 0, run: 0, write: 0, removed: [] as string[] }
  on('env.get', (_$, e) => ({ value: JSON.stringify(e).includes('"HOME"') ? '/home' : '' }))
  on('session.start', () => ({ cwd: '/x' }) as never)
  on('session.id', () => ({ value: 'sid' }))
  on('session.cwd', () => ({ value: '/x' }))
  on('session.repo', () => ({ value: null }))
  on('session.surfaces', () => ({ value: surfaces }) as never)
  on('session.usage', () => ({ value: { context: { window: 0 } } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false }, text: '' }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: surfaces.length > 0 } }) as never)
  on('ui.panes', () => ({ value: [] }) as never)
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => { throw new Error('missing') })
  on('fs.write', () => { n.write++; return { value: undefined } })
  on('fs.list', () => { n.list++; return { value: entries } as never })
  on('fs.remove', (_$, e) => { n.removed.push(JSON.stringify(e)); return { value: undefined } as never })
  on('process.run', () => {
    n.run++
    return { value: { stdout: 'AOS go-gate, session sid: mode soft\n  no active grants', stderr: '', exitCode: 0, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return n
}

test('a session nothing draws spawns no process and lists nothing while idle', async ($, on) => {
  const clock = mock.clock(on)
  const n = mocks(on, [])
  await $.session.start(START)
  const started = { ...n }
  await clock.advance(10 * 60_000)
  expect(n.list).toBe(0)
  expect(n.run).toBe(started.run)
  expect(n.write > started.write).toBe(true)
})

test('an idle terminal without grants spawns no process between turns', async ($, on) => {
  const clock = mock.clock(on)
  const n = mocks(on, ['terminal'])
  await $.session.start(START)
  const run = n.run
  await clock.advance(5 * 60_000)
  expect(n.run).toBe(run)
  expect(n.list > 1).toBe(true)
})

test('files of sessions dead for a day are removed, fresh ones stay', async ($, on) => {
  const clock = mock.clock(on)
  await clock.advance(3 * DAY)
  const file = (name: string, mtimeMs: number) => ({ name, kind: 'file', size: 1, mtimeMs, isLink: false })
  const n = mocks(on, ['terminal'], [file('old.json', 1), file('fresh.json', Number.MAX_SAFE_INTEGER), file('notes.txt', 1)])
  await $.session.start(START)
  expect(n.removed.some(x => x.includes('old.json'))).toBe(true)
  expect(n.removed.some(x => x.includes('fresh.json') || x.includes('notes.txt'))).toBe(false)
})

test('a session removes its own file when it ends', async ($, on) => {
  mock.clock(on)
  const n = mocks(on, [])
  on('session.end', () => ({ sessionId: 'sid' }))
  await $.session.start(START)
  await $.session.end({ reason: 'other' } as never)
  expect(n.removed.some(x => x.includes('/.aos/fleet/sid.json'))).toBe(true)
})
