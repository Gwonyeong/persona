import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import { goToLogin } from '../lib/auth'
import { resizedImageUrl, IMG_W } from '../lib/imageUrl'
import MaskIcon from './MaskIcon'
import { FollowedContentEmpty } from './HomeFollowFilter'
import { readSeenStyles, showStyleNewBadge } from '../lib/seenStyles'

// 홈 '의상' 탭 — 상점 판매 의상 9:16 그리드 (최신순, 무한 스크롤).
// 계약: GET /characters/shop/styles?limit&offset[&safe=1][&followed=1] → { items, total, limit, offset, nextOffset }
// nextOffset 이 null 이면 끝. SAFE ON → safe=1. 미인증/비로그인은 서버가 거른다.
// 카드를 누르면 상점 의상 화면의 기존 상세 모달(구매 동선 그대로)을 연다 — MaskShop 의 state.openStyleId.
const PAGE = 20
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

function OutfitPrice({ item, needVerify }) {
  const { t } = useTranslation()
  if (item.owned) return <span className="home-outfit-owned">{t('maskShop.styleOwned')}</span>
  if (needVerify) return <span className="text-rose-300">{t('maskShop.styleAdultVerify')}</span>
  // 영상 있는 의상은 단일가(최저가)부터 — 상점 의상 목록과 같은 표기
  const from = item.videoCount > 0 ? (item.singleMaskCost ?? 10) : item.maskCost
  if (from === 0) return <span className="text-amber-300">{t('maskShop.styleFree')}</span>
  return (
    <span className="inline-flex items-center gap-1 text-[#C4B5FD]" aria-label={t('home.outfits.priceAria', { count: from })}>
      <MaskIcon className="h-3.5 w-3.5" />
      <span aria-hidden="true">{item.videoCount > 0 ? `${from}~` : from}</span>
    </span>
  )
}

function OutfitCard({ item, safetyMode, adultVerified, isNew }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const needVerify = item.adultOnly && (safetyMode || !adultVerified)
  const [failed, setFailed] = useState(false)
  const thumb = !needVerify && !failed ? item.thumbnailUrl : null
  return (
    <button
      type="button"
      style={NO_TAP}
      className="home-character-tile"
      onClick={() => navigate('/mask-shop?tab=styles', { state: { fromOverview: true, openStyleId: item.styleId } })}
    >
      <div className="home-character-photo">
        {thumb ? (
          <img src={resizedImageUrl(thumb, IMG_W.CARD)} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(true)} />
        ) : (
          <span className="home-media-empty">{needVerify ? 'SAFETY' : ''}</span>
        )}
      </div>
      {item.owned && <span className="home-outfit-badge">{t('maskShop.styleOwned')}</span>}
      {/* 최근 공개 의상 중 이 유저가 아직 안 열어본 것 (lib/seenStyles). 보유 뱃지와 같은 자리, 보유하면 숨김 */}
      {isNew && <span className="home-outfit-new">NEW</span>}
      <div className="home-character-caption">
        <h3>{item.name}</h3>
        <p className="home-outfit-character">{item.characterName}</p>
        {!item.owned && <p className="home-outfit-price"><OutfitPrice item={item} needVerify={needVerify} /></p>}
      </div>
    </button>
  )
}

export default function HomeOutfitGrid({ safetyMode = false, followedOnly = false }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const token = useStore((s) => s.token)
  const adultVerified = !!useStore((s) => s.user?.adultVerified)
  const userId = useStore((s) => s.user?.id ?? null)
  // 유저별 열어본 의상 — 카드를 누르면 상점 상세가 열리며 기록되고, 돌아오면 이 그리드가 다시 마운트돼 반영된다
  const seenStyles = useMemo(() => readSeenStyles(userId), [userId])
  const [retry, setRetry] = useState(0)
  // 요청 키와 함께 저장 — SAFE 토글 직후 첫 렌더나 늦게 도착한 이전 응답이 새 목록을 덮지 않게 한다 (HomeStoryGrid 와 동일)
  const requestKey = `${safetyMode ? 1 : 0}:${followedOnly ? 1 : 0}:${i18n.language}:${token || ''}:${adultVerified ? 1 : 0}:${retry}`
  const [state, setState] = useState(null) // { key, items, nextOffset, status: 'ready'|'error', pageError, loadingMore }
  const keyRef = useRef(requestKey)
  keyRef.current = requestKey
  const loadingRef = useRef(false)
  const sentinelRef = useRef(null)

  const fetchPage = useCallback((offset) => {
    const q = `limit=${PAGE}&offset=${offset}${safetyMode ? '&safe=1' : ''}${followedOnly ? '&followed=1' : ''}`
    return api.get(`/characters/shop/styles?${q}`)
  }, [safetyMode, followedOnly])

  // 첫 페이지 — 키가 바뀌면 처음부터
  useEffect(() => {
    let cancelled = false
    loadingRef.current = true
    fetchPage(0)
      .then(({ items, nextOffset }) => {
        if (cancelled) return
        setState({ key: requestKey, items: items || [], nextOffset: nextOffset ?? null, status: 'ready', pageError: false })
      })
      .catch(() => { if (!cancelled) setState({ key: requestKey, items: [], nextOffset: null, status: 'error', pageError: false }) })
      .finally(() => { if (!cancelled) loadingRef.current = false })
    return () => { cancelled = true; loadingRef.current = false }
  }, [requestKey, fetchPage])

  const current = state?.key === requestKey ? state : null

  const loadMore = useCallback(() => {
    if (!current || current.status !== 'ready' || current.nextOffset == null || loadingRef.current) return
    const key = requestKey
    loadingRef.current = true
    setState((s) => (s && s.key === key ? { ...s, loadingMore: true, pageError: false } : s))
    fetchPage(current.nextOffset)
      .then(({ items, nextOffset }) => {
        if (keyRef.current !== key) return // 그 사이 SAFE·언어·계정이 바뀌었으면 버린다
        setState((s) => {
          if (!s || s.key !== key) return s
          const seen = new Set(s.items.map((i) => i.styleId))
          return { ...s, items: [...s.items, ...(items || []).filter((i) => !seen.has(i.styleId))], nextOffset: nextOffset ?? null, loadingMore: false }
        })
      })
      .catch(() => { if (keyRef.current === key) setState((s) => (s && s.key === key ? { ...s, loadingMore: false, pageError: true } : s)) })
      .finally(() => { if (keyRef.current === key) loadingRef.current = false })
  }, [current, requestKey, fetchPage])

  // 무한 스크롤 — 그리드 끝의 센티널이 보이면 다음 페이지
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !current || current.nextOffset == null || current.pageError) return
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore() }, { rootMargin: '400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [current, loadMore])

  if (!current) {
    return (
      <div className="home-loading" role="status">
        <span>{t('home.discovery.loading')}</span>
        <div className="home-loading-tiles" aria-hidden="true"><div /><div /><div /></div>
      </div>
    )
  }
  if (current.status === 'error') {
    return (
      <div className="home-discovery-empty" role="alert">
        <p>{t('home.outfits.loadError')}</p>
        <button type="button" style={NO_TAP} onClick={() => setRetry((v) => v + 1)}>{t('home.discovery.retry')}</button>
      </div>
    )
  }

  // SAFE ON / 미인증 / 비로그인 — 판매 의상 중 일부만 보이므로 그리드 아래 안내 카드
  const notice = !token ? 'login' : !adultVerified ? 'verify' : safetyMode ? 'safe' : null
  const noticeAction = notice === 'login' ? () => goToLogin(navigate) : notice === 'verify' ? () => navigate('/adult-verify') : null

  return (
    <div className="home-outfits">
      {current.items.length === 0 ? (
        followedOnly ? <FollowedContentEmpty kind="outfits" /> : <div className="home-discovery-empty" role="status"><p>{t('home.outfits.empty')}</p></div>
      ) : (
        <div className="home-character-grid">
          {current.items.map((item) => <OutfitCard key={item.styleId} item={item} safetyMode={safetyMode} adultVerified={adultVerified} isNew={showStyleNewBadge(item, seenStyles)} />)}
        </div>
      )}

      {current.nextOffset != null && (
        <div ref={sentinelRef} className="home-outfits-more" role="status">
          {current.pageError ? (
            <button type="button" style={NO_TAP} onClick={loadMore}>{t('home.outfits.loadMoreError')}</button>
          ) : (
            <span>{t('home.discovery.loading')}</span>
          )}
        </div>
      )}

      {notice && current.nextOffset == null && (
        <div className="home-outfits-notice">
          <p>{t(`home.outfits.notice.${notice}`)}</p>
          {noticeAction && (
            <button type="button" style={NO_TAP} onClick={noticeAction}>
              {t(notice === 'login' ? 'common.login' : 'home.outfits.notice.verifyAction')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
