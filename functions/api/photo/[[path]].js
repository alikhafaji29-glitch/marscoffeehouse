// Mars CoffeeHouse — the menu's photos, from Cloudflare's cache (2026-12-23). Staff's photos are stored in Supabase's
// public `menu` bucket and every visitor loads about thirty of them: by 23 December that was 7.7 GB of Supabase's 5 GB
// monthly allowance (155 %), with the projects due to be restricted on 20 January. Here each photo is read from Supabase
// once per Cloudflare location and kept (a photo's name is new on every upload, so a stored copy never goes stale).
//   GET /api/photo/<branch>/<name>.jpg|jpeg|png|webp
// Only such names are read, nothing else from the request reaches Supabase. Any failure answers 502 and the page shows
// the item without its photo.
const BUCKET = 'https://tmvvcejuvypzhybmygmc.supabase.co/storage/v1/object/public/menu/'
const NAME = /^[a-z0-9-]{1,40}\/[a-z0-9-]{1,120}\.(jpg|jpeg|png|webp)$/
const TYPE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const YEAR = 31536000

export async function onRequestGet({ request, params, waitUntil }) {
  const path = (Array.isArray(params.path) ? params.path : [params.path]).join('/')
  if (!NAME.test(path)) return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  const key = new Request(`${new URL(request.url).origin}/__photo_cache/${path}`)
  const cache = caches.default
  try {
    const hit = await cache.match(key)
    if (hit) { const out = new Response(hit.body, hit); out.headers.set('x-photo-cache', 'hit'); return out }
    const res = await fetch(BUCKET + path)
    if (!res.ok) return new Response('not found', { status: res.status === 404 || res.status === 400 ? 404 : 502, headers: { 'cache-control': 'no-store' } })
    const body = await res.arrayBuffer()
    const make = (state) => new Response(body, { headers: { 'content-type': TYPE[path.split('.').pop()], 'content-length': String(body.byteLength), 'cache-control': `public, max-age=${YEAR}, immutable`, ...(state && { 'x-photo-cache': state }) } })
    waitUntil(cache.put(key, make()))
    return make('miss')
  } catch (e) {
    return new Response(String(e), { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}
