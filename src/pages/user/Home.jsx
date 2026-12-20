import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { Capacitor } from '@capacitor/core'
import { api } from '../../lib/api'
import { SITE_ORIGIN } from '../../lib/seo'
import PageMeta from '../../components/PageMeta'
import useStore from '../../store/useStore'
import usePrefersReducedData from '../../hooks/usePrefersReducedData'
import HomeDiscovery from '../../components/HomeDiscovery'
import YearRecapBanner from '../../components/recap/YearRecapBanner'
import HomeIcon from '../../components/HomeIcon'
import LayoutPortal from '../../components/LayoutPortal'
import XmasHomePromo from '../../components/XmasHomePromo'

const LANGUAGES = [
  { code: 'ko', label: '한국어' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
]

export default function Home() {
  const { t, i18n } = useTranslation()
  const { token, user, setSafetyMode } = useStore()
  const navigate = useNavigate()
  const reducedData = usePrefersReducedData()
  const safetyMode = !token || !user?.adultVerified || user.safetyMode !== false
  const [safetyBusy, setSafetyBusy] = useState(false)
  const [characters, setCharacters] = useState([])
  const [dataKey, setDataKey] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const requestKey = JSON.stringify([debouncedSearch, i18n.language, safetyMode, token])
  const [showSearch, setShowSearch] = useState(false)
  const [unreadNotifCount, setUnreadNotifCount] = useState(0)
  const [appVersion, setAppVersion] = useState(null)
  const [showLangModal, setShowLangModal] = useState(false)
  const languageButtonRef = useRef(null)
  const languageModalRef = useRef(null)
  const currentLang = LANGUAGES.find((lang) => lang.code === (i18n.resolvedLanguage || i18n.language)?.split('-')[0]) || LANGUAGES[1]

  const changeLanguage = async (code) => {
    await i18n.changeLanguage(code)
    setShowLangModal(false)
    if (token) api.put('/auth/language', { language: code }).catch(() => {})
  }

  useEffect(() => {
    if (!showLangModal) return
    const modal = languageModalRef.current
    const buttons = modal.querySelectorAll('button')
    const trigger = languageButtonRef.current
    modal.querySelector('[aria-pressed="true"]')?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setShowLangModal(false)
      }
      if (event.key === 'Tab') {
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    modal.addEventListener('keydown', handleKeyDown)
    return () => {
      modal.removeEventListener('keydown', handleKeyDown)
      trigger?.focus()
    }
  }, [showLangModal])

  const toggleSafety = async () => {
    if (!token) return navigate('/login')
    if (safetyMode && !user?.adultVerified) return navigate('/adult-verify')
    if (safetyBusy) return
    setSafetyBusy(true)
    try {
      const { safetyMode: confirmed } = await api.put('/auth/safety', { safetyMode: !safetyMode })
      setSafetyMode(confirmed)
    } catch (err) {
      console.warn('safety toggle failed', err)
    } finally {
      setSafetyBusy(false)
    }
  }

  useEffect(() => {
    if (!token) return
    let cancelled = false
    api.get('/notifications/unread-count').then(({ count }) => { if (!cancelled) setUnreadNotifCount(count) }).catch(() => {})
    return () => { cancelled = true }
  }, [token])

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/app').then(({ App }) => App.getInfo())
        .then((info) => setAppVersion(`v${info.version} (${info.build})`))
        .catch(() => setAppVersion('app'))
    } else setAppVersion('web')
  }, [])

  useEffect(() => {
    if (!search) { setDebouncedSearch(''); return }
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    if (debouncedSearch) params.set('search', debouncedSearch)
    setLoading(true)
    setError(false)
    // Never leave a previous account/language/safety response visible while loading.
    setCharacters([])
    api.get(`/characters?${params}`).then(({ characters: items }) => {
      if (cancelled) return
      setDataKey(requestKey)
      setCharacters([...(items || [])].sort((a, b) =>
        new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0)
        || (a.popRank || Infinity) - (b.popRank || Infinity)
        || a.id - b.id))
    }).catch(() => { if (!cancelled) { setError(true); setDataKey(requestKey) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [debouncedSearch, i18n.language, safetyMode, token, retry, requestKey])

  // 알림은 브랜드 행 아이콘 버튼. 마스크 상점 진입점은 하단 내비 상점 버튼만 (보상 배지도 거기에)
  const notifCount = token ? unreadNotifCount : 0
  const notifLabel = notifCount > 0 ? t('home.topbar.notificationsAria', { count: notifCount }) : t('notifications.title')
  const openNotifications = () => navigate(token ? '/notifications' : `/login?returnTo=${encodeURIComponent('/notifications')}`)

  return (
    <div className="home-main relative">
      <Helmet>
        <title>{t('home.title')}</title>
      </Helmet>
      <PageMeta title={t('home.ogTitle')} description={t('home.metaDescription')} url={`${SITE_ORIGIN}/`} />
      <header className="home-header">
        <div className="home-header-row">
          {showSearch ? (
            <form className="home-search-form" role="search" onSubmit={(event) => { event.preventDefault(); setShowSearch(false) }}>
              <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-icon-button" aria-label={t('common.back')} onClick={() => setShowSearch(false)}><HomeIcon name="back" /></button>
              <div className="home-search-field">
                <input autoFocus aria-label={t('home.searchPlaceholder')} placeholder={t('home.searchPlaceholder')} value={search}
                  onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setShowSearch(false) }} />
                <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-icon-button" aria-label={t('home.discovery.clearSearch')} onClick={() => setSearch('')}><HomeIcon name="close" /></button>
              </div>
            </form>
          ) : (
            <>
              <h1 className="home-wordmark">Pesona</h1>
              <div className="home-header-actions">
                <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-icon-button" aria-label={t('home.searchPlaceholder')} onClick={() => setShowSearch(true)}><HomeIcon name="search" /></button>
                <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-icon-button home-notif-button" aria-label={notifLabel} onClick={openNotifications}>
                  <HomeIcon name="notifications" />
                  {notifCount > 0 && <span className="home-notif-badge" aria-hidden="true">{notifCount > 9 ? '9+' : notifCount}</span>}
                </button>
                <button ref={languageButtonRef} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-icon-button text-xs font-semibold uppercase" aria-label={`${t('myPage.language')}: ${currentLang.label}`} aria-haspopup="dialog" aria-expanded={showLangModal} onClick={() => setShowLangModal(true)}>
                  {currentLang.code}
                </button>
                <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-safe" role="switch" aria-checked={safetyMode} aria-label={t('home.discovery.safety')} disabled={safetyBusy} onClick={toggleSafety}>
                  <span className="home-safe-inner">{safetyMode ? 'SAFE' : '19+'}<span className="home-safe-state">{safetyMode ? 'ON' : 'OFF'}</span></span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>
      {!showSearch && !search && <YearRecapBanner />}
      <HomeDiscovery key={debouncedSearch} characters={dataKey === requestKey ? characters : []} search={debouncedSearch} loading={loading || dataKey !== requestKey} error={error} onRetry={() => setRetry((value) => value + 1)} reducedData={reducedData} safetyMode={safetyMode} />
      {Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' && <XmasHomePromo blocked={showLangModal || showSearch || !!search} />}
      {/* 사업자 정보 푸터 */}
      <footer className="mt-8 pt-6 pb-4 border-t border-gray-800 text-[length:max(11px,calc(11px*var(--ui-scale)))] text-gray-500 leading-relaxed">
        <p className="font-semibold text-gray-400 mb-2">{t('home.bizInfoTitle')}</p>
        <dl className="space-y-1">
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelName')}</dt>
            <dd>{t('home.bizValueName')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelRep')}</dt>
            <dd>{t('home.bizValueRep')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelRegNo')}</dt>
            <dd>467-15-02791</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelAddress')}</dt>
            <dd>{t('home.bizValueAddress')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelPhone')}</dt>
            <dd>070-8094-0654</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-[calc(80px*var(--ui-scale))] flex-shrink-0 text-gray-600">{t('home.bizLabelMailOrderNo')}</dt>
            <dd>{t('home.bizValueMailOrderNo')}</dd>
          </div>
        </dl>
        {appVersion && (
          <p className="mt-3 text-center text-[10px] text-gray-700">Pesona {appVersion}</p>
        )}
      </footer>

      {showLangModal && (
        <LayoutPortal>
          <div className="home-language-modal" onClick={() => setShowLangModal(false)}>
            <div ref={languageModalRef} role="dialog" aria-modal="true" aria-labelledby="home-language-title" className="home-language-panel" onClick={(event) => event.stopPropagation()}>
              <h2 id="home-language-title" className="mb-4 text-center text-base font-bold text-white">{t('myPage.language')}</h2>
              <div className="flex flex-col gap-2">
                {LANGUAGES.map((lang) => (
                  <button key={lang.code} type="button" lang={lang.code} aria-pressed={currentLang.code === lang.code} onClick={() => changeLanguage(lang.code)}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-medium ${currentLang.code === lang.code ? 'border-indigo-500/50 bg-indigo-600/15 text-indigo-300' : 'border-gray-700 bg-gray-800/50 text-gray-200'}`}
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
                    {lang.label}
                    {currentLang.code === lang.code && <span aria-hidden="true">✓</span>}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowLangModal(false)} className="mt-4 min-h-11 w-full rounded-xl text-sm text-gray-400" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>{t('common.close')}</button>
            </div>
          </div>
        </LayoutPortal>
      )}
    </div>
  )
}
