// 每个部署目录独立缓存。安装失败时继续由上一版服务，不接管半成品。
const scope = self.registration.scope
const prefix = 'xcj:' + encodeURIComponent(scope) + ':'
const cacheName = prefix + '__SW_VERSION__'
const files = '__PRECACHE__'
const urls = new Set(files.map(file => new URL(file, scope).href))
const index = new URL('index.html', scope).href

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...urls].map(url => new Request(url, {
      cache: 'reload', redirect: 'error', credentials: 'same-origin',
    })))
    // 等待旧页面关闭再切换，避免旧页面按需加载时丢失旧版分块。
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(scope) || req.headers.has('range')) return
  const url = new URL(req.url)
  url.search = ''
  url.hash = ''
  const target = req.mode === 'navigate' && url.href === scope ? index : url.href
  if (!urls.has(target)) return
  event.respondWith((async () => {
    const cached = await caches.match(target, { cacheName }).catch(() => undefined)
    return cached || fetch(req)
  })())
})
