import { quoteOfTheDay } from '../../data/quotes'
import { todayStr } from '../../lib/date'
import { SparklesIcon } from '../../components/Icons'

/** 每日一签（严格遵循全局 --card-alpha 不透明度，修复 P2 #22） */
export function DailyQuote() {
  const q = quoteOfTheDay(todayStr())
  return (
    <section aria-label="每日一签" className="card">
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <SparklesIcon size={14} className="text-[var(--accent-primary)]" />
          <span>每日一签</span>
        </span>
        <span>送给认真的你</span>
      </div>
      <p className="mt-2.5 font-serif text-[15px] leading-relaxed text-[var(--text-primary)]">
        <span className="mr-1 align-top text-lg leading-none text-[var(--accent-primary)]">“</span>
        {q}
        <span className="ml-1 align-top text-lg leading-none text-[var(--accent-primary)]">”</span>
      </p>
    </section>
  )
}
