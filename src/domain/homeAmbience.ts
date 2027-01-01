// 主页日期与周次事实文案：平实呈现日期、星期与年度周次，严禁任何早晚问候语或鸡汤金句。

export type HomeDateText = {
  headline: string
  yearWeekTag: string
  dateStamp: string
  weekday: string
}

const WEEKDAY_LABELS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function calendarWeekOfYear(date: Date): number {
  const startOfYear = new Date(date.getFullYear(), 0, 1)
  const currentDay = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dayDiff = Math.round((currentDay.getTime() - startOfYear.getTime()) / 86_400_000)
  const startOffset = (startOfYear.getDay() + 6) % 7
  return Math.floor((dayDiff + startOffset) / 7) + 1
}

export function formatHomeDate(date: Date): HomeDateText {
  const month = date.getMonth() + 1
  const day = date.getDate()
  const weekday = WEEKDAY_LABELS[date.getDay()]
  const weekNo = calendarWeekOfYear(date)
  return {
    headline: `${month}月${day}日 · ${weekday}`,
    yearWeekTag: `${date.getFullYear()} 年 · 第 ${pad2(weekNo)} 周`,
    dateStamp: `${date.getFullYear()} · ${pad2(month)} · ${pad2(day)}`,
    weekday,
  }
}
