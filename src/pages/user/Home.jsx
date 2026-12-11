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
  // 무료 뽑기 수는 UserLayout 이 받아 스토어에 둔다 — 상점 바로가기 배지에 패스 미수령과 합산
  const gachaFreeRemaining = useStore((s) => s.gachaFreeRemaining)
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

  const openShortcut = (path) => {
    navigate(token || path === '/mask-shop' ? path : `/login?returnTo=${encodeURIComponent(path)}`)
  }

  // 상단 유틸리티 바 (3안 · 플랫) — 알림 | 마스크 상점. 상세 스펙: design/topbar-2026-12-11/SPEC.md
  const lang = i18n.language
  const balanceKnown = !!token && !!user // /auth/me 전에는 잔액을 0 으로 단정하지 않고 '—'
  const rewardCount = token ? unclaimedPassCount + gachaFreeRemaining : 0
  const notifCount = token ? unreadNotifCount : 0
  const cap99 = (n) => (n > 99 ? '99+' : String(n))
  const fullNumber = (n) => new Intl.NumberFormat(lang).format(n)
  const shortNumber = (n) => (n >= 10000 ? new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n) : fullNumber(n))
  const notifLabel = notifCount > 0 ? t('home.topbar.notificationsAria', { count: notifCount }) : t('notifications.title')
  const shopLabel = !token
    ? t('home.topbar.shopAriaGuest')
    : [
        balanceKnown ? t('home.topbar.shopAriaBalance', { balance: fullNumber(masks) }) : t('home.discovery.maskShop'),
        rewardCount > 0 && t('home.topbar.shopAriaRewards', { count: rewardCount }),
      ].filter(Boolean).join(', ')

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
          <div className="home-utility" role="group" aria-label={t('home.discovery.shortcuts')}>
            <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-util-notif" aria-label={notifLabel} onClick={() => openShortcut('/notifications')}>
              <span className="home-util-bell"><HomeIcon name="notifications" />{notifCount > 0 && <span className="home-util-notif-badge" aria-hidden="true">{cap99(notifCount)}</span>}</span>
              <span className="home-util-label" aria-hidden="true">{t('home.topbar.notifications')}</span>
            </button>
            <span className="home-util-divider" aria-hidden="true" />
            <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-util-shop" aria-label={shopLabel} onClick={() => openShortcut('/mask-shop')}>
              <MaskIcon style={{ width: 24, height: 24, flexShrink: 0 }} />
              <span className="home-util-text" aria-hidden="true">
                <span className="home-util-name">{t('home.discovery.maskShop')}</span>
                {token
                  ? <span className="home-util-balance">{balanceKnown ? shortNumber(masks) : '—'}</span>
                  : <span className="home-util-guest">{t('home.topbar.loginToCheck')}</span>}
              </span>
              {rewardCount > 0 && (
                <span className="home-util-reward" aria-hidden="true">{t('home.topbar.rewardBadge', { count: cap99(rewardCount) })}<HomeIcon name="chevron" /></span>
              )}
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
