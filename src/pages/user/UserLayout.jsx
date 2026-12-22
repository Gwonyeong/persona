import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react'
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import useStore from '../../store/useStore'
import { goToLogin } from '../../lib/auth'
import { api } from '../../lib/api'
import { freeDrawsLeft } from './Gacha'
import MaskIcon from '../../components/MaskIcon'
import { isAdMobAvailable, initAdMob, showBannerAd, removeBannerAd, pauseBannerAds } from '../../lib/admob'

const TABS = [
  {
    to: '/',
    labelKey: 'nav.home',
    requireAuth: false,
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
  },
  {
    to: '/shorts',
    labelKey: 'nav.shorts',
    requireAuth: false,
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="2" width="14" height="20" rx="3" />
        <path d="M10 8.5v7l5.5-3.5z" />
      </svg>
    ),
  },
  {
    to: '/chats',
    labelKey: 'nav.chats',
    requireAuth: true,
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    to: '/my',
    labelKey: 'nav.my',
    requireAuth: true,
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
]

export default function UserLayout() {
  const { t } = useTranslation()
  const { token, subscription, user } = useStore()
  const location = useLocation()
  const navigate = useNavigate()
  // <main> 은 페이지가 바뀌어도 그대로 남아 이전 페이지의 스크롤 위치를 물려준다 → 경로가 바뀔 때만 맨 위로.
  // 같은 페이지 안의 탭(?tab=)·필터 변경은 pathname 이 같아 위치를 유지한다.
  const mainRef = useRef(null)
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [location.pathname])
  const [hasUnread, setHasUnread] = useState(false)
  const [homePromoCount, setHomePromoCount] = useState(0)
  const beginHomePromo = useCallback(async () => {
    setHomePromoCount((count) => count + 1)
    try {
      const releaseBanner = await pauseBannerAds()
      let released = false
      return () => {
        if (released) return
        released = true
        releaseBanner()
        setHomePromoCount((count) => count - 1)
      }
    } catch (error) { setHomePromoCount((count) => count - 1); throw error }
  }, [])
  const isChatPage =
    location.pathname.match(/^\/chats\/\d/) ||
    location.pathname.match(/^\/chats-v2\/\d/) ||
    location.pathname.match(/^\/group-chats\/\d/) ||
    location.pathname === '/group-chats/new' ||
    location.pathname.startsWith('/group-chats/cast/') ||
    location.pathname.match(/^\/vn\/\d/)
  const isFullscreenPage = isChatPage || location.pathname.startsWith('/characters/') || location.pathname === '/recap'
  // 가챠 페이지는 박스가 화면을 풀-블리드로 채우는 디자인 — 탭바·푸터·하단 spacer 모두 숨김.
  const isGachaPage = location.pathname.startsWith('/gacha')
  // 쇼츠는 한 장이 <main> 을 꽉 채운다. 성인 컷이 나오는 화면이라 AdMob 배너도 띄우지 않는다.
  const isShortsPage = location.pathname === '/shorts' || location.pathname === '/shorts/liked'
  const hideFooter = isFullscreenPage || isGachaPage || isShortsPage
  const hideNav = isFullscreenPage || isGachaPage || isShortsPage
  const gachaFreeRemaining = useStore((s) => s.gachaFreeRemaining)
  const passUnclaimed = useStore((s) => s.passUnclaimed)
  const setPassUnclaimed = useStore((s) => s.setPassUnclaimed)
  const isMaskShop = location.pathname === '/mask-shop'
  // 보상 배지 = 패스 미수령 + 무료 뽑기. 홈 상단에서 상점 진입점이 빠져 이 버튼이 유일한 노출 위치
  const rewardCount = token ? passUnclaimed + gachaFreeRemaining : 0
  const setGachaFreeRemaining = useStore((s) => s.setGachaFreeRemaining)

  // 무료 뽑기 배지 — 가챠 목록이 상점 탭으로 들어가 홈 바로가기가 없어졌으니 상점 버튼에 띄운다.
  // 로그인 시 + 박스 상세(/gacha/:id)에서 나올 때(뽑기로 수가 바뀜) 다시 읽는다.
  useEffect(() => {
    if (!token) { setGachaFreeRemaining(0); setPassUnclaimed(0); return }
    if (isGachaPage) return
    let cancelled = false
    api.get('/mask-pass?minimal=true')
      .then(({ unclaimedEligibleCount }) => { if (!cancelled) setPassUnclaimed(unclaimedEligibleCount || 0) })
      .catch(() => {})
    api.get('/gacha/boxes')
      .then(({ boxes }) => { if (!cancelled) setGachaFreeRemaining(freeDrawsLeft(boxes)) })
      .catch(() => {})
    return () => { cancelled = true }
  // 상점(보상 수령)·박스 상세(뽑기)에서 나올 때 다시 읽는다
  }, [token, isGachaPage, isMaskShop, setGachaFreeRemaining, setPassUnclaimed])

  // 티어를 아직 모르는 구간(로그인 직후 /auth/me 응답 전)에는 배너를 띄우지 않는다.
  // 'subscription 이 없으면 FREE' 로 두면 그 찰나에 유료 유저에게 광고가 붙는다.
  const isFreeTier = (subscription?.tier || user?.subscriptionTier) === 'FREE'
  const shouldShowBanner = !isFullscreenPage && !isShortsPage && isFreeTier && homePromoCount === 0
  const adMobAvailable = isAdMobAvailable()
  const reserveBannerSlot = shouldShowBanner && adMobAvailable

  useEffect(() => {
    const handler = (e) => setHasUnread(e.detail > 0)
    window.addEventListener('unread-count', handler)
    return () => window.removeEventListener('unread-count', handler)
  }, [])

  useEffect(() => {
    if (!adMobAvailable) return
    if (!shouldShowBanner) {
      removeBannerAd()
      return
    }
    let cancelled = false
    initAdMob().then((ok) => {
      if (!cancelled && ok) showBannerAd()
    })
    return () => {
      cancelled = true
    }
  }, [adMobAvailable, shouldShowBanner])

  useEffect(() => {
    return () => {
      if (isAdMobAvailable()) removeBannerAd()
    }
  }, [])

  return (
    <div className="user-layout relative flex flex-col h-dvh max-h-dvh bg-gray-950 text-gray-100" style={{ height: '100dvh', overflow: 'hidden', overscrollBehavior: 'none', paddingTop: 'env(safe-area-inset-top)' }}>
      <main ref={mainRef} className={`flex-1 ${isChatPage || isShortsPage ? 'overflow-hidden' : 'overflow-auto'}`}>
        <Outlet context={{ beginHomePromo }} />

        {/* 푸터 */}
        {!hideFooter && (
          <footer className="px-4 py-6 mt-4 border-t border-gray-800">
            <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-gray-500 break-keep">
              <Link to="/about" className="whitespace-nowrap hover:text-gray-300 transition-colors">{t('footer.about')}</Link>
              <span>·</span>
              <Link to="/terms" className="whitespace-nowrap hover:text-gray-300 transition-colors">{t('footer.terms')}</Link>
              <span>·</span>
              <Link to="/refund" className="whitespace-nowrap hover:text-gray-300 transition-colors">{t('footer.refund')}</Link>
              <span>·</span>
              <Link to="/privacy" className="whitespace-nowrap hover:text-gray-300 transition-colors">{t('footer.privacy')}</Link>
            </div>
            <p className="text-center text-[10px] text-gray-600 mt-2">© 2026 Pesona. All rights reserved.</p>
          </footer>
        )}
      </main>

      {/* 하단 탭바 (채팅 / 캐릭터 풀스크린 / 가챠 페이지에서는 숨김) */}
      {!hideNav && (
      <nav className="relative z-[60] flex flex-shrink-0 border-t border-gray-800 bg-gray-900/95 backdrop-blur-sm">
        {TABS.map((tab, i) => (
          <React.Fragment key={tab.to}>
            {i === 2 && (
              <div className="flex-1 flex items-center justify-center">
                <button
                  type="button"
                  aria-label={rewardCount > 0 ? `${t('home.discovery.maskShop')}, ${t('home.topbar.rewardsAria', { count: rewardCount })}` : t('home.discovery.maskShop')}
                  onClick={() => navigate('/mask-shop')}
                  className="absolute -top-5 z-[60] w-14 h-14 rounded-full bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition-colors"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <MaskIcon style={{ width: 44, height: 44 }} />
                  {rewardCount > 0 ? (
                    <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 flex items-center justify-center bg-emerald-500 text-emerald-950 text-[10px] font-bold rounded-full border-2 border-gray-900" aria-hidden="true">
                      {rewardCount > 99 ? '99+' : rewardCount}
                    </span>
                  ) : subscription?.tier !== 'LIGHT' && (
                    <span className="absolute top-0 right-0 w-3 h-3 bg-red-500 rounded-full border-2 border-gray-900" />
                  )}
                </button>
              </div>
            )}
            {tab.requireAuth && !token ? (
              <button
                onClick={() => goToLogin(navigate)}
                className="flex-1 flex flex-col items-center py-2.5 gap-0.5 text-xs text-gray-500 transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {tab.icon}
                <span>{t(tab.labelKey)}</span>
              </button>
            ) : (
              <NavLink
                to={tab.to}
                replace={tab.to !== '/shorts'} // 쇼츠엔 하단 메뉴가 없어 X·뒤로가기로 보던 화면에 돌아와야 한다
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `flex-1 flex flex-col items-center py-2.5 gap-0.5 text-xs transition-colors ${
                    isActive ? 'text-indigo-400' : 'text-gray-500'
                  }`
                }
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <div className="relative">
                  {tab.icon}
                  {tab.to === '/chats' && hasUnread && (
                    <div className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-red-500" />
                  )}
                </div>
                <span>{t(tab.labelKey)}</span>
              </NavLink>
            )}
          </React.Fragment>
        ))}
      </nav>
      )}

      {/* nav 하단 spacer
          - reserveBannerSlot=true → AdMob 네이티브 배너가 화면 절대 하단에 오버레이됨.
            spacer 높이를 (배너 ~60px + safe-area)로 확보해 nav 오탭/가림 방지.
          - false → safe-area 패딩만 (LIGHT 구독자 / iOS / web). */}
      {!hideNav && (
        <div
          className="flex-shrink-0 bg-gray-900/95"
          style={
            reserveBannerSlot
              ? { height: 'calc(60px + env(safe-area-inset-bottom))' }
              : { paddingBottom: 'env(safe-area-inset-bottom)' }
          }
        />
      )}
    </div>
  )
}
