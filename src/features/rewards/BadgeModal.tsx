import { useEffect } from 'react'
import { Modal } from '../../components/Modal'
import type { BadgeDef } from '../../data/badges'
import { bigCelebration } from './celebrate'
import { hapticSuccess } from '../../lib/haptics'

interface BadgeModalProps {
  def: BadgeDef
  onClose: () => void
}

/** 徽章解锁庆祝弹窗：入场动画 + 全屏彩带 + 触感反馈 */
export function BadgeModal({ def, onClose }: BadgeModalProps) {
  useEffect(() => {
    bigCelebration()
    hapticSuccess()
  }, [def])

  return (
    <Modal label="解锁徽章" open onClose={onClose} closeOnBackdrop={false}>
      <div className="anim-badge-pop text-center">
        <div className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-orange-500/12 text-5xl">
          {def.emoji}
        </div>
        <p className="mt-3 text-xs font-semibold tracking-[0.26em] text-[var(--accent-primary)]">
          成就解锁
        </p>
        <h3 className="mt-1 text-xl font-bold text-[var(--text-primary)]">{def.name}</h3>
        <p className="mt-1 text-sm text-[var(--text-muted)]">{def.desc}</p>
        <button type="button" onClick={onClose} className="btn-primary mt-6 w-full">
          收下这枚徽章
        </button>
      </div>
    </Modal>
  )
}
