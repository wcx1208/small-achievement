import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

// 在 Vite 完成输出后生成完整清单。即使包版本不变，任一资源变化也会更新缓存。
function precache(version: string): Plugin {
  return {
    name: 'xcj-precache',
    apply: 'build',
    enforce: 'post',
    writeBundle(options, bundle) {
      if (!options.dir) throw new Error('缺少构建输出目录')
      const root = options.dir
      const worker = path.join(root, 'sw.js')
      const source = fs.readFileSync(worker, 'utf8')
      const files = new Set(Object.keys(bundle).filter(file => !file.endsWith('.map')))
      for (const file of fs.readdirSync('public', { recursive: true, encoding: 'utf8' })) {
        if (file !== 'sw.js' && fs.statSync(path.join('public', file)).isFile()) {
          files.add(file.split(path.sep).join('/'))
        }
      }
      const list = [...files].sort()
      if (!files.has('index.html') || !list.some(file => file.endsWith('.js'))) {
        throw new Error('离线清单缺少入口')
      }
      const hash = createHash('sha256').update(source)
      for (const file of list) hash.update(file).update(fs.readFileSync(path.join(root, file)))
      fs.writeFileSync(worker, source
        .replace('__SW_VERSION__', version + '-' + hash.digest('hex').slice(0, 16))
        .replace("'__PRECACHE__'", JSON.stringify(list)))
    },
  }
}

// base 用相对路径，方便部署在任意子路径（或本地静态服务器）下打开
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [react(), tailwindcss(), precache(pkg.version)],
  server: { host: true, port: 3000 },
  preview: { host: true, port: 3000 },
})
