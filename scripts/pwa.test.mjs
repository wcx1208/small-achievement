import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Web, lockfile and Android agree on the current version', () => {
  const { version } = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  assert.ok(read('android/app/build.gradle').includes('versionName "' + version + '"'))
})

test('SW blocks partial installs and only serves its own versioned scope', async () => {
  const scope = 'https://example.test/app/'
  const prefix = 'xcj:' + encodeURIComponent(scope) + ':'
  const files = ['index.html', 'assets/main.js', 'assets/lazy.js', 'assets/main.css']
  const handlers = {}
  const deleted = []
  let fail = true
  let claimed = false
  const caches = {
    open: async name => {
      assert.equal(name, prefix + 'new')
      return { addAll: async requests => {
        assert.deepEqual(Array.from(requests, req => req.url), files.map(file => scope + file))
        if (fail) throw new Error('missing chunk')
      } }
    },
    keys: async () => ['other', 'xcj:elsewhere:old', prefix + 'old', prefix + 'new'],
    delete: async name => deleted.push(name),
    match: async (url, options) => {
      assert.equal(options.cacheName, prefix + 'new')
      return url
    },
  }
  const self = {
    registration: { scope },
    clients: { claim: () => { claimed = true } },
    addEventListener: (name, fn) => { handlers[name] = fn },
  }
  runInNewContext(read('public/sw.js')
    .replace('__SW_VERSION__', 'new')
    .replace("'__PRECACHE__'", JSON.stringify(files)), { self, caches, URL, Request })
  const dispatch = (event, request) => {
    let response
    const respond = promise => { response = promise }
    handlers[event]({ request, respondWith: respond, waitUntil: respond })
    return response
  }
  await assert.rejects(dispatch('install'), /missing chunk/)
  assert.equal(claimed, false)
  fail = false
  await dispatch('install')
  await dispatch('activate')
  assert.deepEqual(deleted, [prefix + 'old'])
  assert.equal(claimed, true)
  assert.equal(await dispatch('fetch', { method: 'GET', url: scope + '?start', headers: new Headers(), mode: 'navigate' }), scope + 'index.html')
  assert.equal(await dispatch('fetch', new Request(scope + 'assets/lazy.js')), scope + 'assets/lazy.js')
  assert.equal(dispatch('fetch', new Request(scope + 'private.json')), undefined)
  assert.equal(dispatch('fetch', new Request(scope + '../other/index.html')), undefined)
})
