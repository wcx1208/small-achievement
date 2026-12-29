import { useMemo } from 'react'
import * as echarts from 'echarts/core'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { LineChart } from 'echarts/charts'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import type { MoodLog } from '../../data/types'
import { scoreByDay } from '../../lib/stats'
import { lastNDays } from '../../lib/date'
import { useChart, useIsDark } from './useChart'

echarts.use([GridComponent, TooltipComponent, LineChart, CanvasRenderer])

const SCORE_EMOJI = ['', '😣', '☹️', '😐', '🙂', '😊']

/** 近 30 天心情趋势：深浅色自适应轴标签、网格线与 tooltip */
export function MoodTrend({ moodLogs, today }: { moodLogs: MoodLog[]; today: string }) {
  const isDark = useIsDark()

  const option = useMemo<EChartsCoreOption>(() => {
    const days = lastNDays(30, today)
    const scores = scoreByDay(moodLogs, days)
    const labelColor = isDark ? '#98989F' : '#6E6E73'
    const axisLineColor = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(60, 60, 67, 0.14)'
    const splitLineColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(60, 60, 67, 0.08)'
    const lineColor = isDark ? '#FF8A4C' : '#FF6B2C'

    return {
      tooltip: {
        trigger: 'axis',
        backgroundColor: isDark ? 'rgba(24, 26, 34, 0.96)' : 'rgba(255, 255, 255, 0.97)',
        borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
        textStyle: { color: isDark ? '#F5F5F7' : '#1C1C1E', fontSize: 12 },
        valueFormatter: (v: number) => (v == null ? '未记录' : `${v} 分`),
      },
      grid: { left: 34, right: 12, top: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: days,
        boundaryGap: false,
        axisLabel: { color: labelColor, fontSize: 11, interval: 6, formatter: (v: string) => v.slice(5) },
        axisLine: { lineStyle: { color: axisLineColor } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        min: 1,
        max: 5,
        interval: 1,
        axisLabel: { color: labelColor, fontSize: 12, formatter: (v: number) => SCORE_EMOJI[v] ?? v },
        splitLine: { lineStyle: { color: splitLineColor } },
      },
      series: [
        {
          type: 'line',
          smooth: true,
          connectNulls: true,
          data: scores,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { color: lineColor, width: 2.8 },
          itemStyle: {
            color: lineColor,
            borderColor: isDark ? '#16181F' : '#fff',
            borderWidth: 2,
          },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: isDark ? 'rgba(255,138,76,0.28)' : 'rgba(255,107,44,0.20)' },
                { offset: 1, color: 'rgba(255,107,44,0)' },
              ],
            },
          },
        },
      ],
    }
  }, [moodLogs, today, isDark])

  const ref = useChart(option)
  return <div ref={ref} className="h-44 w-full" />
}
