import { SparklesIcon } from '../../components/Icons'

interface QuoteToastProps {
  text: string | null
  onDismiss: () => void
}

/** 打卡/记录后浮现的随机鼓励语，点击或超时自动消失 */
export function QuoteToast({ text, onDismiss }: QuoteToastProps) {
  if (!text) return null
  return (
    <div
      className="fixed inset-x-0 bottom-[calc(5.6rem+env(safe-area-inset-bottom))] z-40 px-4 lg:bottom-6"
      onClick={onDismiss}
    >
      <div className="anim-slide-up modal-panel mx-auto flex max-w-md cursor-pointer items-start gap-2.5 rounded-2xl p-3.5 shadow-xl">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-500/14 text-[var(--accent-primary)]">
          <SparklesIcon size={13} />
        </span>
        <p className="font-serif text-[14px] leading-relaxed text-[var(--text-primary)]">{text}</p>
      </div>
    </div>
  )
}
