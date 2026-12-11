import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { goToLogin } from '../../lib/auth'
import useStore from '../../store/useStore'

// 알림 — A안 '날짜별 인박스' (design/notifications-2026-12-11/SPEC.md).
// 목록 API 의 title / createdAt / isRead 만 쓴다. 본문·이미지·링크는 상세(/notifications/:id)에서.
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]'

const badgeText = (count) => (count > 9 ? '9+' : String(count))

function dayKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function BellIcon({ size = 48 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )
}

export default function Notifications() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const token = useStore((s) => s.token)
  const [notifications, setNotifications] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [retry, setRetry] = useState(0)
  const [filter, setFilter] = useState('all') // all | unread
  const [readAllBusy, setReadAllBusy] = useState(false)
  const [readAllError, setReadAllError] = useState(false)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    setStatus('loading')
    api
      .get('/notifications')
      .then(({ notifications: items }) => {
        if (cancelled) return
        setNotifications(items || [])
        setStatus('ready')
      })
      .catch(() => { if (!cancelled) setStatus('error') })
    return () => { cancelled = true }
  }, [token, retry])

  const unreadCount = notifications.filter((n) => !n.isRead).length
  const visible = filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications

  // 오늘 / 어제 / 그 이전은 날짜별 — 기기 시간대 기준 날짜로 묶는다
  const groups = useMemo(() => {
    const lang = i18n.language
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    const now = new Date()
    const today = dayKey(now)
    const yesterdayDate = new Date(now)
    yesterdayDate.setDate(now.getDate() - 1)
    const yesterday = dayKey(yesterdayDate)
    const sameYear = (d) => d.getFullYear() === now.getFullYear()
    const result = []
    for (const n of visible) {
      const d = new Date(n.createdAt)
      const key = dayKey(d)
      let label
      if (key === today) label = rtf.format(0, 'day')
      else if (key === yesterday) label = rtf.format(-1, 'day')
      else label = d.toLocaleDateString(lang, sameYear(d) ? { month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' })
      const last = result[result.length - 1]
      if (last && last.key === key) last.items.push(n)
      else result.push({ key, label, isToday: key === today, items: [n] })
    }
    return result
  }, [visible, i18n.language])

  // 오늘은 상대 시간(5분 전), 그 이전은 그룹 제목이 날짜라 시각만(오후 3:20)
  const formatMeta = (dateStr, isToday) => {
    const d = new Date(dateStr)
    const lang = i18n.language
    if (isToday) {
      const diff = Date.now() - d.getTime()
      if (diff < 60000) return t('notifications.justNow')
      const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'always' })
      if (diff < 3600000) return rtf.format(-Math.floor(diff / 60000), 'minute')
      return rtf.format(-Math.floor(diff / 3600000), 'hour')
    }
    return d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' })
  }

  // 알림 클릭 → 읽음 처리 후 상세 페이지로 이동. 본문은 상세에서 출력.
  const handleOpen = async (n) => {
    if (!n.isRead) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)))
      try {
        await api.post(`/notifications/${n.id}/read`, {})
      } catch { /* 상세가 다시 읽음 처리한다 */ }
    }
    navigate(`/notifications/${n.id}`)
  }

  // 성공한 뒤에만 읽음으로 바꾼다 — 실패를 성공처럼 보이지 않게
  const handleReadAll = async () => {
    if (!unreadCount || readAllBusy) return
    setReadAllBusy(true)
    setReadAllError(false)
    try {
      await api.post('/notifications/read-all', {})
      setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })))
    } catch {
      setReadAllError(true)
    } finally {
      setReadAllBusy(false)
    }
  }

  const loaded = token && status === 'ready'
  const hasAny = loaded && notifications.length > 0

  return (
    <div className="px-4 pt-2 pb-6">
      <Helmet>
        <title>{t('notifications.title')}</title>
      </Helmet>

      {/* 헤더 48 — 뒤로 + 알림 + 안 읽음 배지 / 모두 읽음 */}
      <div className="flex min-h-12 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label={t('common.back')}
            onClick={() => navigate(-1)}
            className={`-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-400 ${FOCUS}`}
            style={NO_TAP}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <h1 className="whitespace-nowrap text-[22px] font-bold text-[#F5F5F7]">{t('notifications.title')}</h1>
          {loaded && unreadCount > 0 && (
            <span
              className="ml-1 rounded-full bg-[#DC354B] px-1.5 text-[11px] font-bold leading-5 text-white min-w-5 text-center"
              role="status"
              aria-label={t('notifications.unreadAria', { count: unreadCount })}
            >
              {badgeText(unreadCount)}
            </span>
          )}
        </div>
        {hasAny && (
          <button
            type="button"
            onClick={handleReadAll}
            disabled={!unreadCount || readAllBusy}
            className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl px-2 text-sm font-semibold text-[#C4B5FD] disabled:text-gray-600 ${FOCUS}`}
            style={NO_TAP}
          >
            {t('notifications.markAllRead')}
          </button>
        )}
      </div>
      {readAllError && <p className="mt-1 text-xs text-red-400" role="alert">{t('notifications.readAllFailed')}</p>}

      {!token ? (
        // 로그인 전 — 개인 항목·배지 없이 로그인 안내만
        <div className="flex flex-col items-center py-20 text-center">
          <span className="text-gray-600"><BellIcon /></span>
          <p className="mt-4 text-sm text-[#BDB9CA]">{t('notifications.loginPrompt')}</p>
          <button
            type="button"
            onClick={() => goToLogin(navigate)}
            className={`mt-5 min-h-12 rounded-xl bg-[#8055DF] px-8 text-sm font-bold text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('common.login')}
          </button>
        </div>
      ) : status === 'loading' ? (
        <div role="status" className="mt-4">
          <span className="sr-only">{t('notifications.loading')}</span>
          <div className="space-y-2" aria-hidden="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-[76px] animate-pulse rounded-xl bg-[#111827]" />)}
          </div>
        </div>
      ) : status === 'error' ? (
        <div className="flex flex-col items-center py-20 text-center" role="alert">
          <p className="text-sm text-[#BDB9CA]">{t('notifications.detailNotFound')}</p>
          <button
            type="button"
            onClick={() => setRetry((v) => v + 1)}
            className={`mt-4 min-h-11 rounded-xl bg-[#111827] px-6 text-sm text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('home.discovery.retry')}
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="flex flex-col items-center py-20 text-center">
          <span className="text-gray-600"><BellIcon /></span>
          <p className="mt-4 text-sm text-[#BDB9CA]">{t('notifications.empty')}</p>
        </div>
      ) : (
        <>
          {/* 전체 / 안 읽음 — 받은 목록의 isRead 로만 거른다 */}
          <div className="mt-2 flex gap-2 border-b border-[#303441] pb-3" role="group" aria-label={t('notifications.filterAria')}>
            {['all', 'unread'].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`min-h-11 rounded-full px-5 text-sm font-semibold ${FOCUS} ${
                  filter === value ? 'bg-[#8055DF] text-white' : 'border border-[#303441] bg-[#111827] text-[#BDB9CA]'
                }`}
                style={NO_TAP}
              >
                {t(value === 'all' ? 'notifications.filterAll' : 'notifications.filterUnread')}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <p className="text-sm text-[#BDB9CA]">{t('notifications.unreadEmpty')}</p>
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`mt-4 min-h-11 rounded-xl px-4 text-sm font-semibold text-[#C4B5FD] ${FOCUS}`}
                style={NO_TAP}
              >
                {t('notifications.showAll')}
              </button>
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.key} aria-label={group.label} className="mt-6">
                <h2 className="mb-2 text-base font-bold text-[#F5F5F7]">{group.label}</h2>
                <ul className="space-y-2">
                  {group.items.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => handleOpen(n)}
                        aria-label={n.isRead ? undefined : `${t('notifications.unreadDot')}, ${n.title}`}
                        className={`flex min-h-[76px] w-full items-center gap-3 px-3 py-3 text-left ${FOCUS} ${
                          n.isRead ? 'border-b border-[#303441]' : 'rounded-xl bg-[#1C1730]'
                        }`}
                        style={NO_TAP}
                      >
                        {/* 점 자리는 읽음이어도 예약 — 제목 시작선이 바뀌지 않게 */}
                        <span className="flex w-2 shrink-0 justify-center" aria-hidden="true">
                          {!n.isRead && <span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`line-clamp-2 text-[15px] leading-snug ${n.isRead ? 'font-medium text-gray-200' : 'font-semibold text-[#F5F5F7]'}`}>{n.title}</span>
                          <span className="mt-1 block text-xs text-[#BDB9CA]">{formatMeta(n.createdAt, group.isToday)}</span>
                        </span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-gray-500" aria-hidden="true">
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  )
}
