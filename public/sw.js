/* 小成就 Service Worker：离线缓存（手写轻量版，无第三方依赖）
 * 策略：页面导航 network-first（防缓存重定向响应破坏离线启动），静态资源 stale-while-revalidate */
const RAW_VERSION = '__SW_VERSION__'
const VERSION = RAW_VERSION.startsWith('__') ? 'dev' : RAW_VERSION
const CACHE = `xcj-${VERSION}`
const CORE = [
  './',
  './index.html',
  './favicon.svg',
  './manifest.webmanifest',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './apple-touch-icon.png',
  './wallpapers/starwish.webp',
  './wallpapers/blossom.webp',
  './wallpapers/lanternight.webp',
  './wallpapers/neonpaws.webp',
]

function scopedIndexUrl() {
  return new URL('./index.html', self.registration.scope).href
}

/** 剥离 redirected 标志，确保缓存和离线返回的导航响应在 Safari / Chromium 下永不触发重定向报错 */
function cleanResponse(res) {
  if (!res.redirected) return Promise.resolve(res)
  const headers = new Headers(res.headers)
  return res.arrayBuffer().then(
    (buf) =>
      new Response(buf, {
        status: res.status,
        statusText: res.statusText,
        headers,
      }),
  )
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        Promise.all(
          CORE.map((path) =>
            fetch(new URL(path, self.registration.scope).href, { cache: 'reload' })
              .then((res) => (res.ok ? cleanResponse(res).then((clean) => c.put(new URL(path, self.registration.scope).href, clean)) : undefined))
              .catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return

  // 页面导航：优先网络；若响应经历过重定向（如 GitHub Pages 301 补斜杠），剥离重定向后再缓存，绝不直接缓存 redirected 响应
  if (req.mode === 'navigate') {
    const indexUrl = scopedIndexUrl()
    let finishNavCache = () => {}
    const navCacheDone = new Promise((resolve) => {
      finishNavCache = resolve
    })
    e.waitUntil(navCacheDone)
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const toCache = res.clone()
            cleanResponse(toCache)
              .then((clean) => caches.open(CACHE).then((c) => c.put(indexUrl, clean)))
              .catch(() => {})
              .finally(finishNavCache)
          } else {
            finishNavCache()
          }
          return res.redirected ? cleanResponse(res) : res
        })
        .catch(() => {
          finishNavCache()
          return caches
            .match(indexUrl)
            .then((matched) => (matched ? cleanResponse(matched) : Response.error()))
        }),
    )
    return
  }

  // 静态资源：先用缓存响应，后台异步更新，且不缓存 redirected 响应
  let finishAssetCache = () => {}
  const assetCacheDone = new Promise((resolve) => {
    finishAssetCache = resolve
  })
  e.waitUntil(assetCacheDone)
  e.respondWith(
    caches
      .match(req)
      .then((cached) => {
        const fetched = fetch(req)
          .then((res) => {
            if (res.ok && !res.redirected) {
              const copy = res.clone()
              caches
                .open(CACHE)
                .then((c) => c.put(req, copy))
                .catch(() => {})
                .finally(finishAssetCache)
            } else {
              finishAssetCache()
            }
            return res
          })
          .catch(() => {
            finishAssetCache()
            return cached || Response.error()
          })
        return cached || fetched
      })
      .catch(() => {
        finishAssetCache()
        return Response.error()
      }),
  )
})
