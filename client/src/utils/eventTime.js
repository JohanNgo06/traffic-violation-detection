// Thời điểm thực. Không xếp thứ tự liên phiên khi thiếu múi giờ.
const vietnamClock = new Intl.DateTimeFormat('vi-VN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh',
})

export function eventTime(value, allowDateOnly = false) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/.exec(value)
  if (!match) return null
  const [, day, hour, minute, zone] = match
  const date = new Date(day)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null
  const label = day.split('-').reverse().join('/')
  if (!hour) return allowDateOnly ? { label, epoch: null } : null
  if (!zone) return { label: `${hour}:${minute} ${label}`, epoch: null }
  const epoch = Date.parse(value.replace(' ', 'T'))
  return Number.isFinite(epoch) ? { label: vietnamClock.format(epoch), epoch } : null
}
