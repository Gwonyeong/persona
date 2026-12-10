import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { Capacitor } from '@capacitor/core'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import usePrefersReducedData from '../../hooks/usePrefersReducedData'
import HomeDiscovery from '../../components/HomeDiscovery'
import HomeIcon from '../../components/HomeIcon'
import MaskIcon from '../../components/MaskIcon'

export default function Home() {
  const { t, i18n } = useTranslation()
  const { token, masks, setMasks, user, setSafetyMode } = useStore()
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
  const [unclaimedPassCount, setUnclaimedPassCount] = useState(0)
  const [gachaFreeRemaining, setGachaFreeRemaining] = useState(0)
  const [appVersion, setAppVersion] = useState(null)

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
    api.get('/masks/balance').then(({ masks }) => { if (!cancelled) setMasks(masks) }).catch(() => {})
    api.get('/notifications/unread-count').then(({ count }) => { if (!cancelled) setUnreadNotifCount(count) }).catch(() => {})
    api.get('/mask-pass?minimal=true').then(({ unclaimedEligibleCount }) => { if (!cancelled) setUnclaimedPassCount(unclaimedEligibleCount || 0) }).catch(() => {})
    api.get('/gacha/boxes').then(({ boxes }) => {
      if (!cancelled) setGachaFreeRemaining((boxes || []).reduce((sum, box) => sum + (box.free?.remaining || 0), 0))
    }).catch(() => {})
    return () => { cancelled = true }
  }, [token, setMasks])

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

  const quickLinks = [
    { path: '/notifications', icon: 'notifications', label: t('notifications.title'), count: token ? unreadNotifCount : 0 },
    { path: '/gacha', icon: 'gacha', label: t('home.discovery.gacha'), count: token ? gachaFreeRemaining : 0 },
  ]
  const openShortcut = (path) => {
    navigate(token || path === '/mask-shop' ? path : `/login?returnTo=${encodeURIComponent(path)}`)
  }

  return (
    <div className="home-main relative">
      <Helmet>
        <title>{t('home.title')}</title>
        <meta name="description" content={t('home.metaDescription')} />
        <meta property="og:title" content={t('home.ogTitle')} />
        <meta property="og:description" content={t('home.ogDescription')} />
      </Helmet>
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
                <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-safe" role="switch" aria-checked={safetyMode} aria-label={t('home.discovery.safety')} disabled={safetyBusy} onClick={toggleSafety}>
                  <span className="home-safe-inner">{safetyMode ? 'SAFE' : '19+'}<span className="home-safe-state">{safetyMode ? 'ON' : 'OFF'}</span></span>
                </button>
              </div>
            </>
          )}
        </div>
        {!showSearch && (
          <div className="home-shortcuts" role="group" aria-label={t('home.discovery.shortcuts')}>
            {quickLinks.map((link) => <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} key={link.path} className={`home-shortcut home-shortcut-${link.icon}`} aria-label={link.label} onClick={() => openShortcut(link.path)}>
              <span className="home-shortcut-icon"><HomeIcon name={link.icon} />{link.count > 0 && <span className="home-shortcut-badge">{link.count}</span>}</span>
              <span className="home-shortcut-label">{link.label}</span>
            </button>)}
            <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-shortcut home-shortcut-masks" aria-label={t('home.discovery.maskShop')} onClick={() => openShortcut('/mask-shop')}>
              <span className="home-shortcut-icon"><MaskIcon style={{ width: 23, height: 23 }} />{token && <span className="home-mask-balance">{masks}</span>}{token && unclaimedPassCount > 0 && <span className="home-shortcut-badge" title={t('maskPass.unclaimedCount', { count: unclaimedPassCount })}>{unclaimedPassCount}</span>}</span>
              <span className="home-shortcut-label">{t('home.discovery.maskShop')}</span>
            </button>
          </div>
        )}
      </header>
      <HomeDiscovery key={debouncedSearch} characters={dataKey === requestKey ? characters : []} search={debouncedSearch} loading={loading || dataKey !== requestKey} error={error} onRetry={() => setRetry((value) => value + 1)} reducedData={reducedData} safetyMode={safetyMode} />
      {/* 사업자 정보 푸터 */}
      <footer className="mt-8 pt-6 pb-4 border-t border-gray-800 text-[11px] text-gray-500 leading-relaxed">
        <p className="font-semibold text-gray-400 mb-2">{t('home.bizInfoTitle')}</p>
        <dl className="space-y-1">
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelName')}</dt>
            <dd>{t('home.bizValueName')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelRep')}</dt>
            <dd>{t('home.bizValueRep')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelRegNo')}</dt>
            <dd>467-15-02791</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelAddress')}</dt>
            <dd>{t('home.bizValueAddress')}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelPhone')}</dt>
            <dd>070-8094-0654</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 flex-shrink-0 text-gray-600">{t('home.bizLabelMailOrderNo')}</dt>
            <dd>{t('home.bizValueMailOrderNo')}</dd>
          </div>
        </dl>
        {appVersion && (
          <p className="mt-3 text-center text-[10px] text-gray-700">Pesona {appVersion}</p>
        )}
      </footer>

    </div>
  )
}
