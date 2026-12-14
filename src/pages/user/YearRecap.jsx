import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import useStore from '../../store/useStore'
import { api } from '../../lib/api'
import { goToLogin } from '../../lib/auth'
import useBackHandler from '../../hooks/useBackHandler'
import { normalizeRecap, RECAP_ASSET_PATH, RECAP_YEAR } from '../../lib/yearRecap'
import RecapLetter from '../../components/recap/RecapLetter'
import RecapSharePreview from '../../components/recap/RecapSharePreview'
import '../../components/recap/yearRecap.css'

export default function YearRecap() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const token = useStore((s) => s.token)
  const user = useStore((s) => s.user)
  const [retry, setRetry] = useState(0)
  const [response, setResponse] = useState(null)
  const [sharing, setSharing] = useState(false)
  const accountKey = JSON.stringify([token, user?.id])
  const requestKey = JSON.stringify([accountKey, i18n.resolvedLanguage || i18n.language, RECAP_YEAR, retry])
  const current = response?.key === requestKey ? response : null
  useEffect(() => {
    let active = true
    setSharing(false)
    setResponse(null)
    if (!token || !user?.id) return
    api.get(`/recap/${RECAP_YEAR}`).then((raw) => {
      const data = normalizeRecap(raw)
      if (active && useStore.getState().token === token && useStore.getState().user?.id === user.id) setResponse({ key: requestKey, data })
    }).catch(() => { if (active) setResponse({ key: requestKey, error: true }) })
    return () => { active = false }
  }, [requestKey, token, user?.id])
  const showPreview = sharing && !!current?.data
  useBackHandler(showPreview, () => setSharing(false))
  const close = () => showPreview ? setSharing(false) : navigate('/', { replace: true })
  return <article className="year-recap">
    <img className="recap-decoration" src={`${RECAP_ASSET_PATH}year-recap-letter-hero@1x.webp`} srcSet={`${RECAP_ASSET_PATH}year-recap-letter-hero@1x.webp 1x, ${RECAP_ASSET_PATH}year-recap-letter-hero@2x.webp 2x`} alt="" />
    <div className="recap-content">
      <header className="recap-header"><h1>{t(showPreview ? 'recap.preview' : 'recap.title')}</h1><button className="recap-close" onClick={close}>{t('common.close')}</button></header>
      {!token ? <section className="recap-status"><h2>{t('recap.title')}</h2><p>{t('recap.loginPrompt')}</p><button className="recap-button" onClick={() => goToLogin(navigate)}>{t('recap.login')}</button></section>
        : !current ? <p role="status" className="recap-status">{t('recap.loading')}</p>
          : current.error ? <section className="recap-status"><p role="alert">{t('recap.loadError')}</p><button className="recap-button" onClick={() => setRetry((n) => n + 1)}>{t('recap.retry')}</button></section>
            : showPreview ? <RecapSharePreview key={accountKey} data={current.data} nickname={user?.name || ''} accountKey={accountKey} />
              : <RecapLetter data={current.data} nickname={user?.name || ''} onShare={() => setSharing(true)} onChat={() => navigate('/')} />}
    </div>
  </article>
}
