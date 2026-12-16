/**
 * MousePet task notifications.
 *
 * Listens for a completed DSH turn on a top-level session and posts a small
 * event to the MousePet loopback listener. MousePet owns the switch: when its
 * "任务完成提醒" option is off, the endpoint file is absent and this plugin
 * stays silent. Subagent sessions are skipped so a delegated run does not buzz
 * the pet for every child.
 *
 * MousePet writes the endpoint to `%APPDATA%\MousePet\task_notify.json`, which
 * makes the default independent of where the Python app is installed. Set
 * `ipcFile` to override it.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const DEFAULT_IPC_FILE = process.env.MOUSEPET_IPC
  || join(process.env.APPDATA || '', 'MousePet', 'task_notify.json')
const REQUEST_TIMEOUT_MS = 1500
const MAX_RECENT_TURNS = 200

export const name = 'mousepet-task-notify'

export function apply(ctx, config = {}) {
  config = config || {}
  const ipcFile = typeof config.ipcFile === 'string' && config.ipcFile.trim()
    ? config.ipcFile.trim()
    : DEFAULT_IPC_FILE
  const recent = new Set()

  const dispose = ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/end') return
    const header = session.header
    // subagent / side / rewind are all child or auxiliary sessions. Only the
    // main user-visible session should buzz the pet.
    if (header.origin || header.parentSession) return
    const reason = event.data.reason
    const kind = reason.kind === 'completed'
      ? 'done'
      : reason.kind === 'error' ? 'error' : ''
    if (!kind) return

    const key = `${session.id}:${event.data.turn}`
    if (recent.has(key)) return
    recent.add(key)
    if (recent.size > MAX_RECENT_TURNS) {
      const oldest = recent.values().next().value
      if (oldest !== undefined) recent.delete(oldest)
    }
    void notifyMousePet(ctx, ipcFile, session, event, kind, reason)
  })

  return () => dispose()
}

async function notifyMousePet(ctx, ipcFile, session, event, kind, reason) {
  const endpoint = await readEndpoint(ipcFile)
  if (endpoint === null) return

  const title = (await readSessionTitle(ctx, session.id)) || 'DSH 任务完成'
  const turn = Number(event.data.turn) || 0
  let detail = `DSH · 第 ${turn} 轮完成`
  if (kind === 'error') {
    const message = typeof reason.error?.message === 'string' ? reason.error.message : ''
    detail = `DSH · 第 ${turn} 轮出错${message ? `：${message}` : ''}`
  }

  const body = JSON.stringify({
    event: 'task_done',
    kind,
    title,
    detail,
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    await fetch(`http://127.0.0.1:${endpoint.port}/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-MousePet-Token': endpoint.token,
      },
      body,
      signal: controller.signal,
    })
  } catch {
    // The pet may be closed or the switch just turned off; this is not an error
    // the user needs to see.
  } finally {
    clearTimeout(timer)
  }
}

async function readEndpoint(ipcFile) {
  let value
  try {
    value = JSON.parse(await readFile(ipcFile, 'utf8'))
  } catch {
    return null
  }
  if (value === null || typeof value !== 'object') return null
  const port = value.port
  const token = value.token
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
  if (typeof token !== 'string' || token.length === 0) return null
  return { port, token }
}

async function readSessionTitle(ctx, sessionId) {
  try {
    const query = typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined
    if (!query || typeof query.readTitle !== 'function') return ''
    const snapshot = await query.readTitle(sessionId)
    return typeof snapshot?.title === 'string' ? snapshot.title : ''
  } catch {
    return ''
  }
}
