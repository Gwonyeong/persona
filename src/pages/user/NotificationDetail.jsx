import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { goToLogin } from '../../lib/auth'
import useStore from '../../store/useStore'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]'

// 알림 상세 — 제목/본문/이미지 출력. 경로: /notifications/:id
export default function NotificationDetail() {
  const { id } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const token = useStore((s) => s.token)
  const [notification, setNotification] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!token) { setLoading(false); return }
    let cancelled = false
    api
      .get(`/notifications/${id}`)
      .then(async ({ notification }) => {
        if (cancelled) return
        setNotification(notification)
        // 상세를 열면 읽음 처리 (목록에서 이미 처리됐어도 idempotent). 직접 진입(딥링크) 대비.
        if (!notification.isRead) {
          try {
            await api.post(`/notifications/${id}/read`, {})
          } catch {}
        }
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id, token])

  const formatDate = (dateStr) => {
    if (!dateStr) return ''
    return new Date(dateStr).toLocaleString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  }

  const goBack = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/notifications', { replace: true })
  }

  return (
    <div className="px-4 pt-2 pb-8">
      <Helmet>
        <title>{notification?.title || t('notifications.title')}</title>
      </Helmet>

      <div className="flex min-h-12 items-center gap-1">
        <button
          type="button"
          aria-label={t('common.back')}
          onClick={goBack}
          className={`-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-400 ${FOCUS}`}
          style={NO_TAP}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="text-[22px] font-bold text-[#F5F5F7]">{t('notifications.title')}</h1>
      </div>

      {!token ? (
        <div className="flex flex-col items-center py-20 text-center">
          <p className="text-sm text-[#BDB9CA]">{t('notifications.loginPrompt')}</p>
          <button
            type="button"
            onClick={() => goToLogin(navigate)}
            className={`mt-5 min-h-12 rounded-xl bg-[#8055DF] px-8 text-sm font-bold text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('common.login')}
          </button>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-sm text-gray-500" role="status">{t('notifications.loading')}</div>
      ) : error || !notification ? (
        <div className="py-20 text-center text-sm text-gray-500" role="alert">{t('notifications.detailNotFound')}</div>
      ) : (
        <article className="mt-4">
          <h2 className="text-xl font-bold leading-[1.4] text-[#F5F5F7]">{notification.title}</h2>
          <p className="mt-2 text-xs text-[#BDB9CA]">{formatDate(notification.createdAt)}</p>

          {notification.imageUrl && (
            <img src={notification.imageUrl} alt="" className="mt-4 h-auto w-full rounded-xl" />
          )}

          {notification.body && (
            <p className="mt-4 whitespace-pre-line text-sm leading-[1.65] text-gray-200">{notification.body}</p>
          )}

          {notification.linkPath && (
            <button
              type="button"
              onClick={() => navigate(notification.linkPath)}
              className={`mt-6 min-h-12 w-full rounded-xl bg-[#8055DF] text-sm font-bold text-white ${FOCUS}`}
              style={NO_TAP}
            >
              {t('notifications.goToPage')}
            </button>
          )}
        </article>
      )}
    </div>
  )
}
