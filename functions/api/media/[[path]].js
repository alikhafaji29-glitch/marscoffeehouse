// Mars CoffeeHouse — the slide videos staff upload, from Cloudflare's cache (2026-12-12). They are stored in Supabase's
// public `site` bucket; every visitor to Home plays one, so serving them from Supabase would spend its plan's traffic.
// Here each file is read from Supabase once per Cloudflare location and kept (a file's name is new on every upload, so a
// stored copy never goes stale). Players ask for byte ranges (Safari will not play without them): the cache answers a
// range from its stored copy.
//   GET /api/media/<branch>/slide-<...>.mp4|webm
// Only such names are read, nothing else from the request reaches Supabase. Any failure answers 502.
const BUCKET = 'https://tmvvcejuvypzhybmygmc.supabase.co/storage/v1/object/public/site/'
const NAME = /^[a-z0-9-]{1,40}\/slide-[a-z0-9-]{1,80}\.(mp4|webm)$/
const YEAR = 31536000

export async function onRequestGet({ request, params, waitUntil }) {
  const path = (Array.isArray(params.path) ? params.path : [params.path]).join('/')
  if (!NAME.test(path)) return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  const url = new URL(request.url)
  const range = request.headers.get('range')
  const key = `${url.origin}/__media_cache/${path}`
  const ask = () => new Request(key, range ? { headers: { range } } : undefined)
  const cache = caches.default
  try {
    let hit = await cache.match(ask())
    if (!hit) {
      const res = await fetch(BUCKET + path)
      if (!res.ok) return new Response('not found', { status: res.status === 404 || res.status === 400 ? 404 : 502, headers: { 'cache-control': 'no-store' } })
      const type = path.endsWith('.webm') ? 'video/webm' : 'video/mp4'
      const body = await res.arrayBuffer()
      const full = () => new Response(body, { headers: { 'content-type': type, 'content-length': String(body.byteLength), 'cache-control': `public, max-age=${YEAR}, immutable`, 'accept-ranges': 'bytes' } })
      if (!range) { waitUntil(cache.put(new Request(key), full())); return withState(full(), 'miss') }
      await cache.put(new Request(key), full()) // a range was asked: store first, then let the cache cut the range
      hit = await cache.match(ask())
      if (!hit) return withState(slice(body, range, type), 'miss')
      return withState(hit, 'miss')
    }
    return withState(hit, 'hit')
  } catch (e) {
    return new Response(String(e), { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}

function withState(res, state) {
  const out = new Response(res.body, res)
  out.headers.set('x-media-cache', state)
  out.headers.set('accept-ranges', 'bytes')
  return out
}

// the cache could not answer the range (a location that does not keep files): cut it here
function slice(body, range, type) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  const size = body.byteLength
  if (!m || (!m[1] && !m[2])) return new Response(body, { headers: { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': `public, max-age=${YEAR}, immutable` } })
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  return new Response(body.slice(start, end + 1), { status: 206, headers: { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1), 'accept-ranges': 'bytes', 'cache-control': `public, max-age=${YEAR}, immutable` } })
}
