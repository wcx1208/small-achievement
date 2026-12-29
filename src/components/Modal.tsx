import { useEffect, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface ModalProps {
  open: boolean
  onClose: () => void
  closeOnBackdrop?: boolean
  children: ReactNode
}

let openModalCount = 0
let savedBodyOverflow = ''

/**
 * iOS 底部抽屉（移动端真实跟手下滑拖拽物理手感）+ 桌面端居中毛玻璃弹窗
 * 修复 P1 #14：将入场动画层与拖拽 transform 层完全分离，避免 animation-fill-mode: both 冻结下滑手势
 */
export function Modal({ open, onClose, closeOnBackdrop = true, children }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const dragState = useRef<{ pointerId: number; startY: number } | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!open) {
      setDragOffset(0)
      setDragging(false)
      dragState.current = null
      return
    }
    if (openModalCount === 0) {
      savedBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    openModalCount++

    const onBack = () => {
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))
      if (dialogs[dialogs.length - 1] === panelRef.current) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack()
    }
    window.addEventListener('xcj:back', onBack)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      openModalCount = Math.max(0, openModalCount - 1)
      if (openModalCount === 0) {
        document.body.style.overflow = savedBodyOverflow
      }
      window.removeEventListener('xcj:back', onBack)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open) return null

  const onGrabPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragState.current !== null) return
    dragState.current = { pointerId: e.pointerId, startY: e.clientY }
    setDragging(true)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  const onGrabPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current
    if (!state || state.pointerId !== e.pointerId) return
    const delta = e.clientY - state.startY
    if (delta > 0) {
      setDragOffset(Math.min(260, delta))
    } else {
      // 向上微拉给一点温和橡皮筋阻尼
      setDragOffset(Math.max(-14, delta * 0.18))
    }
  }

  const finishDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current
    if (!state || state.pointerId !== e.pointerId) return
    dragState.current = null
    setDragging(false)
    if (dragOffset > 72) {
      setDragOffset(0)
      onClose()
    } else {
      setDragOffset(0)
    }
  }

  const handleFocusCapture = (e: FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    if (!target) return
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 180)
    }
  }

  const backdropOpacity = Math.max(0.2, 1 - Math.max(0, dragOffset) / 300)

  const modalContent = (
    <div
      ref={panelRef}
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="anim-fade-in absolute inset-0 bg-black/42 backdrop-blur-[4px] transition-opacity duration-150 dark:bg-black/62"
        style={{ opacity: backdropOpacity }}
        onClick={closeOnBackdrop ? onClose : undefined}
      />

      {/* 外层负责入场动画，内层独立负责拖拽位移 transform，彻底杜绝 fill-mode 覆盖 */}
      <div className="anim-slide-up relative w-full max-w-md">
        <div
          onFocusCapture={handleFocusCapture}
          style={{
            transform: dragOffset !== 0 ? `translateY(${dragOffset}px)` : undefined,
            transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="modal-panel relative max-h-[88dvh] w-full overflow-y-auto overscroll-contain rounded-t-[28px] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-[28px] sm:p-6 sm:pb-6"
        >
          {/* iOS 拖拽把手区（支持 touch + pointer 真实跟手下拉关闭） */}
          <div
            onPointerDown={onGrabPointerDown}
            onPointerMove={onGrabPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            className="-mt-2 mb-3 flex touch-none cursor-grab justify-center py-2 active:cursor-grabbing sm:hidden"
            aria-hidden="true"
          >
            <span className="h-[5px] w-10 rounded-full bg-black/15 dark:bg-white/22" />
          </div>
          {children}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent
}
