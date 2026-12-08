// Serves FileShare video previews. The page owns the GitHub token and the chunk
// data; this worker only turns the player's byte-range requests into questions
// for the page and wraps the answers as HTTP 206 responses.
const STREAM_PATH = '/__fileshare_stream/'
const ANSWER_TIMEOUT_MS = 5 * 60 * 1000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  const at = url.pathname.indexOf(STREAM_PATH)
  if (at === -1) return
  const streamId = decodeURIComponent(url.pathname.slice(at + STREAM_PATH.length))
  event.respondWith(serve(event, streamId))
})

async function serve(event, streamId) {
  const range = event.request.headers.get('range')
  const candidates = []
  if (event.clientId) {
    const owner = await self.clients.get(event.clientId)
    if (owner) candidates.push(owner)
  }
  for (const client of await self.clients.matchAll({ type: 'window' })) {
    if (!candidates.some((c) => c.id === client.id)) candidates.push(client)
  }

  for (const client of candidates) {
    const reply = await ask(client, { type: 'fileshare-stream', streamId, range })
    if (reply && !reply.unknown) return toResponse(reply)
  }
  return new Response('Preview stream not found', { status: 404 })
}

function ask(client, message) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(null), ANSWER_TIMEOUT_MS)
    channel.port1.onmessage = (event) => {
      clearTimeout(timer)
      resolve(event.data)
    }
    client.postMessage(message, [channel.port2])
  })
}

function toResponse(reply) {
  if (reply.status === 416) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${reply.total}` },
    })
  }
  if (reply.status !== 206 || !reply.bytes) {
    return new Response(null, { status: reply.status || 502 })
  }
  return new Response(reply.bytes, {
    status: 206,
    headers: {
      'Content-Type': reply.mime,
      'Content-Length': String(reply.bytes.byteLength),
      'Content-Range': `bytes ${reply.start}-${reply.end}/${reply.total}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    },
  })
}
