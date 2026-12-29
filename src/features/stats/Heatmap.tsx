import { useCallback, useMemo } from 'react'
import * as echarts from 'echarts/core'
import { CalendarComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { HeatmapChart } from 'echarts/charts'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import type { CheckIn } from '../../data/types'
import { countsByDay } from '../../lib/stats'
import { isValidDateKey, lastNDays } from '../../lib/date'
import { useChart, useIsDark } from './useChart'

echarts.use([CalendarComponent, TooltipComponent, VisualMapComponent, HeatmapChart, CanvasRenderer])

/** 近 90 天交互式打卡热力图：点击任意日期格子即可打开当日快照抽屉 */
export function Heatmap({
  checkIns,
  today,
  onSelectDate,
}: {
  checkIns: CheckIn[]
  today: string
  onSelectDate?: (date: string) => void
}) {
  const isDark = useIsDark()

  const option = useMemo<EChartsCoreOption>(() => {
    const days = lastNDays(90, today)
    const counts = countsByDay(checkIns)
    const data = days.map((d) => [d, counts[d] ?? 0])
    const max = Math.max(1, ...data.map((x) => x[1] as number))

    const labelColor = isDark ? '#98989F' : '#6E6E73'
    const rangeColors = isDark
      ? ['rgba(255, 255, 255, 0.08)', '#5C2D1B', '#9A3D1C', '#D95724', '#FF8A4C']
      : ['#ECE8E1', '#FFD8BF', '#FFAD7A', '#FF7E42', '#EA580C']

    return {
      tooltip: {
        backgroundColor: isDark ? 'rgba(24, 26, 34, 0.96)' : 'rgba(255, 255, 255, 0.97)',
        borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
        textStyle: { color: isDark ? '#F5F5F7' : '#1C1C1E', fontSize: 12 },
        formatter: (p: { value: [string, number] }) =>
          `${p.value[0]} · 打卡 ${p.value[1]} 次${onSelectDate ? '<br/><span style="opacity:0.65">点按查看当日详情</span>' : ''}`,
      },
      visualMap: {
        show: false,
        min: 0,
        max,
        inRange: { color: rangeColors },
      },
      calendar: {
        range: [days[0], today],
        cellSize: [14, 14],
        orient: 'horizontal',
        itemStyle: { color: 'transparent', borderWidth: 3, borderColor: 'transparent' },
        dayLabel: {
          firstDay: 1,
          nameMap: ['日', '一', '二', '三', '四', '五', '六'],
          color: labelColor,
          fontSize: 11,
        },
        monthLabel: { color: labelColor, fontSize: 11, nameMap: 'cn' },
        yearLabel: { show: false },
        splitLine: { show: false },
        left: 26,
        top: 24,
        right: 8,
      },
      series: [
        {
          type: 'heatmap',
          coordinateSystem: 'calendar',
          data,
          cursor: onSelectDate ? 'pointer' : 'default',
          itemStyle: { borderRadius: 4 },
        },
      ],
    }
  }, [checkIns, today, isDark, onSelectDate])

  const handleClick = useCallback(
    (params: { value?: unknown }) => {
      if (!onSelectDate || !Array.isArray(params.value)) return
      const ds = params.value[0]
      if (isValidDateKey(ds)) onSelectDate(ds)
    },
    [onSelectDate],
  )

  const ref = useChart(option, handleClick)
  return <div ref={ref} className="h-44 w-full" />
}
