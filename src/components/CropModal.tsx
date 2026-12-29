import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Modal } from './Modal'
import { CheckIcon } from './Icons'
import { clampOffset, computeCropRect, coverScale } from '../lib/crop'

interface CropModalProps {
  open: boolean
  /** 图片源（dataURL / objectURL 均可） */
  src: string | null
  /** 裁切框宽高比（宽/高）：壁纸传屏幕比例，图标传 1 */
  aspect: number
  title: string
  /** 输出编码：壁纸用 JPEG，图标优先 PNG */
  outMime: 'image/jpeg' | 'image/png'
  quality?: number
  /** 输出最长边上限（原图分辨率裁切，仅超限时等比缩小） */
  maxOut?: number
  /** 强制输出尺寸（正方形，如图标固定 512×512），设置后严格保持该尺寸不静默缩水 */
  outSize?: number
  onConfirm: (dataUrl: string) => void
  onCancel: () => void
}

interface Meta {
  img: HTMLImageElement
  natW: number
  natH: number
}

function frameSize(aspect: number): { w: number; h: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let w = Math.min(320, vw - 88)
  let h = w / aspect
  const maxH = vh * 0.5
  if (h > maxH) {
    h = maxH
    w = h * aspect
  }
  return { w: Math.round(w), h: Math.round(h) }
}

/**
 * 无损裁切弹窗（修复 P2 #16）：
 * - 追踪 pointerId，双指触碰不会导致画面瞬移
 * - JPEG 输出前填充白色不透明底色，避免透明 PNG 变黑底
 * - 固定 512px 图标场景绝不静默缩水，超 localStorage 限额时自动切换无损感 WebP/JPEG 保持 512×512 且严格 ≤ 760KB
 */
export function CropModal({ open, src, aspect, title, outMime, quality = 0.88, maxOut, outSize, onConfirm, onCancel }: CropModalProps) {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [error, setError] = useState<string | null>(null)
  const frame = frameSize(aspect)
  const drag = useRef<{ pointerId: number; px: number; py: number; ox: number; oy: number } | null>(null)

  useEffect(() => {
    if (!open || !src) {
      setMeta(null)
      setError(null)
      drag.current = null
      return
    }
    setMeta(null)
    setError(null)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    drag.current = null
    const img = new Image()
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        setError('图片尺寸异常，请换一张试试')
        return
      }
      setMeta({ img, natW: img.naturalWidth, natH: img.naturalHeight })
    }
    img.onerror = () => setError('这张图片无法打开，请换一张 JPG / PNG 图片')
    img.src = src
  }, [open, src])

  const base = meta ? coverScale(meta.natW, meta.natH, frame.w, frame.h) : 1

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!meta || drag.current !== null) return
    drag.current = { pointerId: e.pointerId, px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!meta || !drag.current || drag.current.pointerId !== e.pointerId) return
    const next = clampOffset(
      meta.natW,
      meta.natH,
      frame.w,
      frame.h,
      zoom,
      drag.current.ox + (e.clientX - drag.current.px),
      drag.current.oy + (e.clientY - drag.current.py),
    )
    setOffset(next)
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current && drag.current.pointerId === e.pointerId) {
      drag.current = null
    }
  }

  const changeZoom = (z: number) => {
    if (!meta) return
    setZoom(z)
    setOffset((o) => clampOffset(meta.natW, meta.natH, frame.w, frame.h, z, o.x, o.y))
  }

  const confirm = () => {
    if (!meta) return
    const rect = computeCropRect(meta.natW, meta.natH, frame.w, frame.h, zoom, offset.x, offset.y)
    const canvas = document.createElement('canvas')

    // 固定 512px 图标路径：严格保真 512×512 尺寸且绝对不超过存储上限（760_000 字符），避免重载被静默清理
    if (outSize) {
      const targetLength = 760_000
      canvas.width = outSize
      canvas.height = outSize
      const context = canvas.getContext('2d')
      if (!context) {
        setError('当前设备无法处理这张图片，请换一张')
        return
      }
      context.clearRect(0, 0, outSize, outSize)
      context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outSize, outSize)

      const pngUrl = canvas.toDataURL('image/png')
      if (pngUrl.length <= targetLength) {
        onConfirm(pngUrl)
        return
      }
      // PNG 体积超限时优先尝试保持透明通道的高质量 WebP（同为 512×512）
      for (const q of [0.92, 0.84, 0.74, 0.62]) {
        const webpUrl = canvas.toDataURL('image/webp', q)
        if (webpUrl.startsWith('data:image/webp') && webpUrl.length <= targetLength) {
          onConfirm(webpUrl)
          return
        }
      }
      // 最终回退到白底 512×512 JPEG（确保 512px 规格与存储安全兼得）
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, outSize, outSize)
      context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outSize, outSize)
      for (const q of [0.9, 0.8, 0.68, 0.55]) {
        const jpgUrl = canvas.toDataURL('image/jpeg', q)
        if (jpgUrl.length <= targetLength) {
          onConfirm(jpgUrl)
          return
        }
      }
      setError('图标体积过大，请换一张纹理更简洁的图片')
      return
    }

    // 壁纸路径：按原图比例裁切并安全压缩
    let outW = Math.round(rect.sw)
    let outH = Math.round(rect.sh)
    if (maxOut && Math.max(outW, outH) > maxOut) {
      const k = maxOut / Math.max(outW, outH)
      outW = Math.max(1, Math.round(outW * k))
      outH = Math.max(1, Math.round(outH * k))
    }
    const targetLength = outMime === 'image/png' ? 760_000 : 1_150_000

    for (let attempt = 0; attempt < 7; attempt++) {
      canvas.width = Math.max(1, outW)
      canvas.height = Math.max(1, outH)
      const context = canvas.getContext('2d')
      if (!context) {
        setError('当前设备无法处理这张图片，请换一张')
        return
      }
      // 修复透明 PNG 导出 JPEG 时出现纯黑背景
      if (outMime === 'image/jpeg') {
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
      } else {
        context.clearRect(0, 0, canvas.width, canvas.height)
      }
      context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, canvas.width, canvas.height)
      const q = attempt === 0 ? quality : Math.max(0.45, quality - attempt * 0.1)
      const url = canvas.toDataURL(outMime, q)
      if (url.length <= targetLength) {
        onConfirm(url)
        return
      }
      const scale = Math.min(0.88, Math.max(0.55, Math.sqrt(targetLength / url.length) * 0.94))
      outW = Math.max(320, Math.round(outW * scale))
      outH = Math.max(320, Math.round(outH * scale))
    }
    setError('图片处理后仍然太大，请换一张尺寸更小的图片')
  }

  return (
    <Modal label="裁剪图片" open={open} onClose={onCancel} closeOnBackdrop={false}>
      <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">{title}</p>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative mx-auto mt-4 touch-none overflow-hidden rounded-2xl bg-neutral-900"
        style={{ width: frame.w, height: frame.h, cursor: error ? 'default' : meta ? 'grab' : 'wait' }}
      >
        {meta && (
          <img
            src={src!}
            alt=""
            draggable={false}
            className="absolute left-1/2 top-1/2 max-w-none select-none"
            style={{
              width: meta.natW * base * zoom,
              height: meta.natH * base * zoom,
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
            }}
          />
        )}
        {error && (
          <div className="absolute inset-0 grid place-items-center bg-black/78 px-4 text-center text-xs leading-relaxed text-white">
            {error}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-white/75" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <span className="text-xs text-[var(--text-muted)]">缩小</span>
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(e) => changeZoom(Number(e.target.value))}
          className="ios-slider flex-1"
          aria-label="缩放"
        />
        <span className="text-xs text-[var(--text-muted)]">放大</span>
      </div>
      <p className="mt-2 text-center text-[11px] text-[var(--text-muted)]">
        单指拖动定位，滑杆缩放；{outSize ? `严格输出 ${outSize}×${outSize} 方形图标` : '按原图清晰度安全裁切'}
      </p>
      <div className="mt-4 flex gap-2.5">
        <button type="button" onClick={onCancel} className="btn-secondary shrink-0 px-5">
          取消
        </button>
        <button type="button" onClick={confirm} disabled={!meta || !!error} className="btn-primary flex-1 disabled:opacity-40">
          <CheckIcon size={17} />
          <span>应用裁切</span>
        </button>
      </div>
    </Modal>
  )
}
