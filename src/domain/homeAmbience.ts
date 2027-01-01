// 主页日期铭牌：仅陈述等宽日期与星期事实，严禁任何标语或抒情文案。

export type HomeDateText = {
  dateStamp: string
  weekday: string
}

const WEEKDAY_LABELS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatHomeDate(date: Date): HomeDateText {
  return {
    dateStamp: `${date.getFullYear()} · ${pad2(date.getMonth() + 1)} · ${pad2(date.getDate())}`,
    weekday: WEEKDAY_LABELS[date.getDay()],
  }
}
