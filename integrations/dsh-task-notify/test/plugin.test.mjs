import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../index.js'

const dir = await mkdtemp(join(tmpdir(), 'mousepet-plugin-test-'))
const ipcFile = join(dir, 'task_notify.json')
const token = 'test-token-123'
const requests = []

const server = createServer((req, res) => {
  let body = ''
  req.setEncoding('utf8')
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    requests.push({ url: req.url, headers: req.headers, body })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"ok":true}')
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
await writeFile(ipcFile, JSON.stringify({ port, token }), 'utf8')

const session = { id: 'sess-top', header: {} }
let handler

const ctx = {
  on(name, fn) {
    assert.equal(name, 'session/event')
    handler = fn
    return () => { handler = undefined }
  },
  get(name) {
    if (name === 'sessionQuery') {
      return {
        async readTitle(sessionId) {
          return { title: `标题 ${sessionId}` }
        },
      }
    }
    return undefined
  },
}

function fire(sess, type, data) {
  handler(sess, { type, data })
}

async function waitForRequests(count, timeoutMs = 2000) {
  const started = Date.now()
  while (requests.length < count) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`timed out waiting for ${count} request(s), got ${requests.length}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

try {
  const dispose = apply(ctx, { ipcFile })
  assert.equal(typeof dispose, 'function')

  fire(session, 'turn/end', { turn: 2, reason: { kind: 'completed' } })
  await waitForRequests(1)
  let request = requests[0]
  assert.equal(request.url, '/notify')
  assert.equal(request.headers['x-mousepet-token'], token)
  let payload = JSON.parse(request.body)
  assert.equal(payload.kind, 'done')
  assert.equal(payload.title, '标题 sess-top')
  assert.equal(payload.detail, 'DSH · 第 2 轮完成')

  fire(session, 'turn/end', { turn: 2, reason: { kind: 'completed' } })
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(requests.length, 1, 'duplicate turn must be suppressed')

  requests.length = 0
  fire({ id: 'sess-child', header: { origin: 'subagent' } }, 'turn/end', {
    turn: 1, reason: { kind: 'completed' },
  })
  fire({ id: 'sess-child2', header: { parentSession: 'sess-top' } }, 'turn/end', {
    turn: 1, reason: { kind: 'completed' },
  })
  fire({ id: 'sess-side', header: { origin: 'side' } }, 'turn/end', {
    turn: 1, reason: { kind: 'completed' },
  })
  fire({ id: 'sess-rewind', header: { origin: 'rewind' } }, 'turn/end', {
    turn: 1, reason: { kind: 'completed' },
  })
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(requests.length, 0, 'subagent sessions must be skipped')

  fire(session, 'turn/end', { turn: 3, reason: { kind: 'aborted', reason: { kind: 'user' } } })
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(requests.length, 0, 'aborted turn must be skipped')

  fire(session, 'turn/end', {
    turn: 4,
    reason: { kind: 'error', error: { message: 'boom', code: 'x' } },
  })
  await waitForRequests(1)
  payload = JSON.parse(requests[0].body)
  assert.equal(payload.kind, 'error')
  assert.ok(payload.detail.includes('boom'), payload.detail)

  requests.length = 0
  await unlink(ipcFile)
  fire(session, 'turn/end', { turn: 5, reason: { kind: 'completed' } })
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.equal(requests.length, 0, 'must stay silent when the pet switch is off')

  dispose()
  assert.equal(handler, undefined)
  console.log('plugin tests passed')
} finally {
  server.close()
  await rm(dir, { recursive: true, force: true })
}
