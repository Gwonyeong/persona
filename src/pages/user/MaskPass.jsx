import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import MaskIcon from '../../components/MaskIcon'
import StyleTicketIcon from '../../components/StyleTicketIcon'
import { maskPassShopUrl } from '../../lib/maskShopNavigation'
import { goToLogin } from '../../lib/auth'

const REWARD_LABEL_KEY = {
  MASK: 'maskPass.rewardMask',
  VOICE: 'maskPass.rewardVoice',
  GALLERY: 'maskPass.rewardGallery',
  PROFILE: 'maskPass.rewardProfile',
  STYLE: 'maskPass.rewardStyle',
  STORY: 'maskPass.rewardStory',
  STYLE_TICKET: 'maskPass.rewardStyleTicket',
}

function RewardPreview({ tier }) {
  const { t } = useTranslation()
  const { rewardType, rewardPayload, claimed } = tier
  // GALLERY/PROFILE 미수령 시 미리보기용 약한 블러 (수령하면 해제)
  const visualBlur = !claimed && (rewardType === 'GALLERY' || rewardType === 'PROFILE')
  // 의상·스토리는 티저가 구매 동기라 블러 없이 보여준다 (썸네일은 서버가 SFW 표정/성인 커버 제외로 골라 내린다)
  const blurClass = visualBlur ? 'blur-sm scale-105' : ''
  if (rewardType === 'MASK') {
    const amount = rewardPayload?.amount || 0
    return (
      <div className="flex items-center gap-2">
        <MaskIcon style={{ width: 28, height: 28 }} />
        <span className="font-bold text-base text-gray-100">{t('maskPass.maskAmount', { count: amount })}</span>
      </div>
    )
  }
  if (rewardType === 'STYLE_TICKET') {
    const count = rewardPayload?.count || 1
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="sw-12 sh-12 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center flex-shrink-0 text-amber-300">
          <StyleTicketIcon style={{ width: 24, height: 24 }} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-gray-100">{t('maskPass.styleTicketCount', { count })}</p>
          <p className="fs-[11px] text-amber-300/90 truncate">{t('maskPass.styleTicketDesc')}</p>
        </div>
      </div>
    )
  }
  if (rewardType === 'VOICE') {
    const character = rewardPayload?.preview?.character
    return (
      <div className="flex items-center gap-2 min-w-0">
        {character?.profileImage ? (
          <img
            src={character.profileImage}
            alt=""
            className="sw-12 sh-12 rounded-full object-cover border border-indigo-600/40"
          />
        ) : (
          <div className="sw-12 sh-12 rounded-full bg-indigo-600/20 border border-indigo-600/40 flex items-center justify-center">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-indigo-300">
              <path d="M9 18V5l12-2v13M9 9h12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
            </svg>
          </div>
        )}
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{character?.name || ''}</p>
          <p className="text-sm text-gray-100 truncate">{rewardPayload?.title || t('maskPass.fallbackVoice')}</p>
        </div>
      </div>
    )
  }
  if (rewardType === 'GALLERY') {
    const preview = rewardPayload?.preview
    const count = preview?.count || 0
    const isVideo = preview?.thumbnailUrl && /\.(mp4|webm|mov)$/i.test(preview.thumbnailUrl)
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative sw-12 sh-12 rounded-lg overflow-hidden border border-gray-700 flex-shrink-0 bg-gray-800">
          {preview?.thumbnailUrl && (
            isVideo ? (
              <video src={preview.thumbnailUrl} className={`w-full h-full object-cover ${blurClass}`} muted />
            ) : (
              <img src={preview.thumbnailUrl} alt="" className={`w-full h-full object-cover ${blurClass}`} />
            )
          )}
          {visualBlur && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            </div>
          )}
          {count > 1 && (
            <span className="absolute bottom-0 right-0 px-1 fs-[9px] font-bold bg-black/70 text-white rounded-tl">
              +{count - 1}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{preview?.character?.name || ''}</p>
          <p className="text-sm text-gray-100 truncate">
            {preview?.title || t('maskPass.fallbackGallery')}{count > 0 && <span className="text-xs text-gray-500 ml-1">{t('maskPass.galleryCount', { count })}</span>}
          </p>
        </div>
      </div>
    )
  }
  if (rewardType === 'PROFILE') {
    const preview = rewardPayload?.preview
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative sw-12 sh-12 rounded-full overflow-hidden border border-gray-700 flex-shrink-0 bg-gray-800">
          {preview?.imageUrl && (
            <img src={preview.imageUrl} alt="" className={`w-full h-full object-cover ${blurClass}`} />
          )}
          {visualBlur && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            </div>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{preview?.character?.name || ''}</p>
          <p className="text-sm text-gray-100 truncate">{preview?.title || t('maskPass.fallbackProfile')}</p>
        </div>
      </div>
    )
  }
  if (rewardType === 'STYLE') {
    const preview = rewardPayload?.preview
    const cards = preview?.situationCards || []
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative sw-12 sh-16 rounded-lg overflow-hidden border border-sky-700/50 flex-shrink-0 bg-gray-800">
          {preview?.imageUrl && <img src={preview.imageUrl} alt="" className="w-full h-full object-cover object-top" />}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{preview?.character?.name || ''}</p>
          <p className="text-sm text-gray-100 truncate">{preview?.name || t('maskPass.fallbackStyle')}</p>
          {cards.length > 0 && (
            <p className="fs-[11px] text-sky-300 truncate">
              🎬 {cards.length > 1 ? t('maskPass.styleWithCardsMany', { title: cards[0].title, count: cards.length - 1 }) : cards[0].title}
            </p>
          )}
        </div>
      </div>
    )
  }
  if (rewardType === 'STORY') {
    const preview = rewardPayload?.preview
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative sw-12 sh-16 rounded-lg overflow-hidden border border-sky-700/50 flex-shrink-0 bg-gray-800">
          {preview?.thumbnailImage ? (
            <img src={preview.thumbnailImage} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center fs-[11px] font-bold text-gray-400">
              {preview?.adultOnly ? '19' : '📖'}
            </div>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{preview?.character?.name || ''}</p>
          <p className="text-sm text-gray-100 truncate">{preview?.title || t('maskPass.fallbackStory')}</p>
          {preview?.partCount > 0 && (
            <p className="fs-[11px] text-sky-300">{t('maskPass.storyParts', { count: preview.partCount })}</p>
          )}
        </div>
      </div>
    )
  }
  return null
}

function TierCard({ tier, onClaim, claiming, onConditionClick }) {
  const { t } = useTranslation()
  const { threshold, title, claimed, eligible, conditionsMet, claimable, unmetReasons = [] } = tier
  const stateClass = claimed
    ? 'border-emerald-600/40 bg-emerald-950/20'
    : claimable
      ? 'border-amber-500/60 bg-amber-950/20 shadow-[0_0_0_1px_rgba(245,158,11,0.2)]'
      : eligible
        ? 'border-orange-700/40 bg-orange-950/10'
        : 'border-gray-800 bg-gray-900/60'

  const showVoicePlayer = claimed && tier.rewardType === 'VOICE' && tier.rewardPayload?.audioUrl

  return (
    <div className={`p-3 rounded-xl border ${stateClass}`}>
      <div className="flex items-center gap-3">
        {/* 좌측: 임계치 */}
        <div className="flex-shrink-0 sw-14 flex flex-col items-center">
          <div className={`flex items-center gap-0.5 ${claimed ? 'opacity-50' : ''}`}>
            <MaskIcon style={{ width: 14, height: 14 }} />
            <span className="text-xs font-bold text-gray-200">{threshold}</span>
          </div>
          {title && <span className="mt-0.5 fs-[10px] text-gray-500 text-center truncate w-full">{title}</span>}
        </div>

        {/* 중앙: 보상 + 조건 */}
        <div className="flex-1 min-w-0">
          <p className="fs-[10px] uppercase text-gray-500 mb-1 tracking-wider">{REWARD_LABEL_KEY[tier.rewardType] ? t(REWARD_LABEL_KEY[tier.rewardType]) : tier.rewardType}</p>
          <RewardPreview tier={tier} />
          {/* 조건 태그: 미충족인 경우에만 노출. 이미 만족한 조건은 표시 안 함 */}
          {(unmetReasons.includes('PURCHASE_REQUIRED') || unmetReasons.includes('ADULT_VERIFICATION_REQUIRED')) && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {unmetReasons.includes('PURCHASE_REQUIRED') && (
                <span className="fs-[10px] px-1.5 py-0.5 rounded border bg-orange-900/30 text-orange-300 border-orange-700/40">
                  {t('maskPass.purchaseRequired')}
                </span>
              )}
              {unmetReasons.includes('ADULT_VERIFICATION_REQUIRED') && (
                <span className="fs-[10px] px-1.5 py-0.5 rounded border bg-orange-900/30 text-orange-300 border-orange-700/40">
                  {t('maskPass.adultRequired')}
                </span>
              )}
            </div>
          )}
        </div>

        {/* 우측: 클레임 상태 */}
        <div className="flex-shrink-0">
          {claimed ? (
            <div className="sw-9 sh-9 rounded-full bg-emerald-600/20 border border-emerald-600/40 flex items-center justify-center">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-400">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
          ) : claimable ? (
            <button
              onClick={() => onClaim(tier)}
              disabled={claiming}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-500 text-gray-950 hover:bg-amber-400 disabled:opacity-50 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {claiming ? '...' : t('maskPass.claim')}
            </button>
          ) : eligible && !conditionsMet ? (
            <button
              onClick={() => onConditionClick(unmetReasons[0])}
              className="px-2 py-2 fs-[10px] font-bold rounded-lg bg-orange-600/30 text-orange-200 border border-orange-700/40 hover:bg-orange-600/40 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {t('maskPass.conditionNeeded')}
            </button>
          ) : (
            <div className="sw-9 sh-9 rounded-full bg-gray-800 border border-gray-700 flex items-center justify-center">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-gray-500">
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* 수령한 VOICE — 플레이어만 노출 (대사 텍스트는 현지화 불가라 미표시). */}
      {showVoicePlayer && (
        <div className="mt-3 pt-3 border-t border-emerald-700/30">
          <audio src={tier.rewardPayload.audioUrl} controls preload="none" className="w-full" />
        </div>
      )}
    </div>
  )
}

const FOCUSABLE = 'button:not([disabled]), [href], audio[controls], video[controls], [tabindex]:not([tabindex="-1"])'

function ClaimResultModal({ grant, onClose, fallbackFocusRef }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const open = !!grant

  // 표준 dialog 패턴 — 열리면 대화상자로 포커스, Tab 은 안에서만 순환, Esc 로 닫기, 닫히면 연 버튼으로 복원
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement
    dialogRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return }
      if (e.key !== 'Tab' || !dialogRef.current) return
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)]
      if (!items.length) { e.preventDefault(); return }
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      // 수령하면 '받기' 버튼이 '수령 완료'로 바뀌어 사라진다 — 그때는 보상 목록으로 돌려보낸다
      if (opener && typeof opener.focus === 'function' && document.contains(opener) && opener !== document.body) opener.focus()
      else fallbackFocusRef?.current?.focus({ preventScroll: true })
    }
  }, [open])

  if (!grant) return null
  const { type, payload } = grant
  const characterName = payload?.preview?.character?.name
  const title = characterName
    ? t('maskPass.claimResultTitleNamed', { name: characterName })
    : t('maskPass.claimResultTitle')
  return createPortal(
    <div className="fs-scaled absolute inset-0 bg-black/70 flex items-center justify-center z-[70] px-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mask-pass-claim-title"
        tabIndex={-1}
        className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-sm max-h-[85vh] overflow-y-auto focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-indigo-400"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <p className="text-center text-xs text-amber-400 tracking-wider mb-1">PASS REWARD</p>
        <h3 id="mask-pass-claim-title" className="text-center text-lg font-bold text-gray-100 mb-4">{title}</h3>

        <div className="flex justify-center mb-5">
          {type === 'MASK' && (
            <div className="flex items-center gap-3">
              <MaskIcon style={{ width: 48, height: 48 }} />
              <span className="text-3xl font-bold text-gray-100">+{payload?.amount || 0}</span>
            </div>
          )}
          {type === 'STYLE_TICKET' && (
            <div className="flex flex-col items-center gap-3 w-full">
              <div className="flex items-center gap-3 text-amber-300">
                <StyleTicketIcon style={{ width: 48, height: 48 }} />
                <span className="text-3xl font-bold text-gray-100">+{payload?.count || 1}</span>
              </div>
              <p className="text-base font-bold text-gray-100">{t('maskPass.rewardStyleTicket')}</p>
              <p className="text-xs text-gray-400 text-center leading-relaxed">{t('maskPass.styleTicketHint')}</p>
            </div>
          )}
          {type === 'VOICE' && payload?.audioUrl && (
            <audio src={payload.audioUrl} controls autoPlay className="w-full" />
          )}
          {type === 'GALLERY' && payload?.preview?.images?.length > 0 && (
            <div className={`grid gap-2 w-full ${payload.preview.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {payload.preview.images.slice(0, 4).map((img) => {
                const isVid = /\.(mp4|webm|mov)$/i.test(img.url)
                return isVid ? (
                  <video
                    key={img.id}
                    src={img.url}
                    controls
                    muted
                    playsInline
                    controlsList="nodownload"
                    className="w-full aspect-[9/16] rounded-lg object-cover bg-black"
                  />
                ) : (
                  <img key={img.id} src={img.url} alt="" className="w-full aspect-[9/16] rounded-lg object-cover bg-black" />
                )
              })}
              {payload.preview.images.length > 4 && (
                <div className="col-span-2 text-center text-xs text-gray-400">{t('maskPass.galleryMore', { count: payload.preview.images.length - 4 })}</div>
              )}
            </div>
          )}
          {type === 'PROFILE' && payload?.preview?.imageUrl && (
            <img src={payload.preview.imageUrl} alt="" className="w-32 h-32 rounded-full object-cover border-2 border-amber-400" />
          )}
          {type === 'STYLE' && (
            <div className="flex flex-col items-center gap-3 w-full">
              {payload?.preview?.imageUrl && (
                <img src={payload.preview.imageUrl} alt="" className="w-36 aspect-[9/16] rounded-xl object-cover object-top border-2 border-sky-400" />
              )}
              <p className="text-base font-bold text-gray-100">{payload?.preview?.name}</p>
              {(payload?.preview?.situationCards || []).length > 0 && (
                <div className="w-full p-3 rounded-xl bg-sky-950/40 border border-sky-800/50">
                  <p className="fs-[11px] text-sky-300 mb-1">{t('maskPass.styleCardsUnlocked')}</p>
                  {payload.preview.situationCards.map((c) => (
                    <p key={c.id} className="text-sm text-gray-100 truncate">{c.emoji || '🎬'} {c.title}</p>
                  ))}
                </div>
              )}
            </div>
          )}
          {type === 'STORY' && (
            <div className="flex flex-col items-center gap-3 w-full">
              {payload?.preview?.thumbnailImage && (
                <img src={payload.preview.thumbnailImage} alt="" className="w-36 aspect-[9/16] rounded-xl object-cover border-2 border-sky-400" />
              )}
              <p className="text-base font-bold text-gray-100 text-center">{payload?.preview?.title}</p>
              <p className="text-xs text-gray-400 text-center">{t('maskPass.storyHint')}</p>
            </div>
          )}
        </div>

        {type === 'GALLERY' && (
          <p className="text-center text-xs text-gray-400 mb-4">{t('maskPass.galleryHint')}</p>
        )}
        {type === 'PROFILE' && (
          <p className="text-center text-xs text-gray-400 mb-4">{t('maskPass.profileHint')}</p>
        )}

        {(type === 'STYLE' || type === 'STORY') && (payload?.styleId || payload?.scenarioId) && (
          <button
            onClick={() => {
              onClose()
              if (type === 'STORY') navigate(`/scenarios/${payload.scenarioId}`)
              else if (payload?.preview?.character?.id) navigate(`/characters/${payload.preview.character.id}`)
            }}
            className="w-full mb-2 py-3 bg-sky-500 text-gray-950 font-bold rounded-xl hover:bg-sky-400 transition-colors"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t(type === 'STORY' ? 'maskPass.goStory' : 'maskPass.goCharacter')}
          </button>
        )}
        {type === 'STYLE_TICKET' && (
          <button
            onClick={() => {
              onClose()
              navigate('/mask-shop?tab=styles')
            }}
            className="w-full mb-2 py-3 bg-sky-500 text-gray-950 font-bold rounded-xl hover:bg-sky-400 transition-colors"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t('maskPass.goShopStyles')}
          </button>
        )}
        <button
          onClick={onClose}
          className="w-full py-3 bg-amber-500 text-gray-950 font-bold rounded-xl hover:bg-amber-400 transition-colors"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('common.confirm')}
        </button>
      </div>
    </div>,
    document.querySelector('.user-layout') || document.getElementById('root'),
  )
}

// 패스 트랙 — SPEND(사용 누적) / PURCHASE(구매 누적). URL ?kind=purchase 로 딥링크 가능.
const KINDS = ['SPEND', 'PURCHASE']
const KIND_TAB_KEY = { SPEND: 'maskPass.tabSpend', PURCHASE: 'maskPass.tabPurchase' }

function kindFromParam(raw) {
  const k = String(raw || '').toUpperCase()
  return KINDS.includes(k) ? k : 'SPEND'
}

export function MaskPassRedirect() {
  const location = useLocation()
  return <Navigate to={`${maskPassShopUrl(location.search)}${location.hash}`} replace />
}

export default function MaskPass({ embedded = false, onUnclaimedChange }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const kind = kindFromParam(searchParams.get('kind'))
  const kindRef = useRef(kind)
  kindRef.current = kind
  const { token, setMasks, setStyleTickets } = useStore()
  const requestRef = useRef(0)
  const tierListRef = useRef(null)
  const [data, setData] = useState(null)
  const [unclaimedByKind, setUnclaimedByKind] = useState({ SPEND: 0, PURCHASE: 0 })
  const [loading, setLoading] = useState(true)
  const [claimingId, setClaimingId] = useState(null)
  const [grant, setGrant] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)

  function setKind(next) {
    if (next === kind) return
    setSearchParams((current) => {
      const params = new URLSearchParams(current)
      if (embedded) params.set('tab', 'pass')
      if (next === 'SPEND') params.delete('kind')
      else params.set('kind', next.toLowerCase())
      return params
    }, { replace: true })
  }

  // 활성 트랙 전체 + 탭 뱃지용 트랙별 미수령 수를 함께 읽는다.
  // 탭을 빠르게 바꾸면 이전 트랙 응답이 늦게 도착할 수 있어, 현재 탭과 다른 응답은 버린다.
  const load = useCallback(async (activeKind) => {
    const requestId = ++requestRef.current
    try {
      const [result, minimal] = await Promise.all([
        api.get(`/mask-pass?kind=${activeKind}`),
        api.get('/mask-pass?minimal=true').catch(() => null),
      ])
      if (requestId !== requestRef.current || activeKind !== kindRef.current) return
      setData(result)
      setLoadError(false)
      if (minimal?.unclaimedByKind) setUnclaimedByKind(minimal.unclaimedByKind)
      if (minimal) onUnclaimedChange?.(minimal.unclaimedEligibleCount || 0)
    } catch (e) {
      if (requestId === requestRef.current) setLoadError(true)
    } finally {
      if (requestId === requestRef.current && activeKind === kindRef.current) setLoading(false)
    }
  }, [onUnclaimedChange])

  useEffect(() => {
    setData(null)
    setGrant(null)
    setUnclaimedByKind({ SPEND: 0, PURCHASE: 0 })
    setLoadError(false)
    setLoading(!!token)
    if (!token) return
    load(kind)
    return () => { requestRef.current += 1 }
  }, [kind, token, i18n.language, load, retry])

  async function handleClaim(tier) {
    if (!token) return goToLogin(navigate)
    if (claimingId) return
    setClaimingId(tier.id)
    try {
      const result = await api.post(`/mask-pass/${tier.id}/claim`)
      if (useStore.getState().token !== token) return
      // 마스크 보상이면 useStore에도 반영
      if (result.grant?.newMasksBalance !== undefined) {
        setMasks(result.grant.newMasksBalance)
      }
      // 의상 구매권이면 잔량을 스토어에 반영 (상점 의상 화면이 바로 '구매권으로 받기'를 띄우도록)
      if (result.grant?.newStyleTickets !== undefined) {
        setStyleTickets(result.grant.newStyleTickets)
      }
      // 보상 표시용으로 tier preview를 grant.payload에 머지
      const grantToShow = {
        type: result.grant.type,
        payload: { ...(result.grant.payload || {}), preview: tier.rewardPayload?.preview },
      }
      setGrant(grantToShow)
      await load(kindRef.current)
    } catch (e) {
      console.error(e)
      const code = e.data?.error
      if (code === 'PURCHASE_REQUIRED') {
        if (confirm(t('maskPass.purchaseConfirmClaim'))) navigate('/mask-shop')
      } else if (code === 'ADULT_VERIFICATION_REQUIRED') {
        if (confirm(t('maskPass.adultConfirmClaim'))) navigate('/adult-verify')
      } else {
        alert(code || t('maskPass.claimFailed'))
      }
    } finally {
      setClaimingId(null)
    }
  }

  function handleConditionClick(reason) {
    if (reason === 'PURCHASE_REQUIRED') {
      if (confirm(t('maskPass.purchaseConfirmCondition'))) navigate('/mask-shop')
    } else if (reason === 'ADULT_VERIFICATION_REQUIRED') {
      if (confirm(t('maskPass.adultConfirmCondition'))) navigate('/adult-verify')
    }
  }

  if (!token) return (
    <section className="rounded-xl border border-gray-800 bg-gray-900 px-5 py-8 text-center">
      <h2 className="mb-2 text-base font-bold text-white">{t('maskPass.title')}</h2>
      <p className="mb-5 text-sm text-gray-400">{t('maskPass.loginPrompt')}</p>
      <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-indigo-400 min-h-11 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white" onClick={() => goToLogin(navigate)}>{t('common.login')}</button>
    </section>
  )

  const maxThreshold = data?.tiers?.length ? data.tiers[data.tiers.length - 1].threshold : 1000
  const progressValue = data?.progress ?? data?.lifetimeMasksSpent ?? 0
  const progress = data ? Math.min(100, (progressValue / maxThreshold) * 100) : 0
  const isPurchase = kind === 'PURCHASE'

  return (
    <div className="relative min-h-full bg-gray-950 text-gray-100 pb-12">
      {!embedded && <Helmet><title>{t('maskPass.title')}</title></Helmet>}

      {/* 헤더 */}
      {!embedded && <div className="sticky top-0 z-10 flex items-center gap-3 px-4 py-3 bg-gray-950/95 backdrop-blur border-b border-gray-800">
        <button
          onClick={() => navigate(-1)}
          className="-ml-2 p-2 text-gray-300"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="text-base font-bold">{t('maskPass.title')}</h1>
      </div>}

      {/* 트랙 탭: 사용 패스 / 구매 패스 */}
      <div className={embedded ? 'pt-1' : 'px-4 pt-3'}>
        <div className="flex p-1 bg-gray-900 border border-gray-800 rounded-xl" role="group" aria-label={t('maskPass.title')}>
          {KINDS.map((k) => {
            const active = k === kind
            const badge = unclaimedByKind[k] || 0
            return (
              <button
                key={k}
                type="button"
                aria-pressed={active}
                onClick={() => setKind(k)}
                className={`relative flex-1 min-h-11 py-2 text-sm font-bold rounded-lg transition-colors ${
                  active ? 'bg-amber-500 text-gray-950' : 'text-gray-400 hover:text-gray-200'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t(KIND_TAB_KEY[k])}
                {badge > 0 && (
                  <span
                    className={`absolute top-1 right-2 min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      active ? 'bg-gray-950 text-amber-300' : 'bg-red-500 text-white'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 진행도 */}
      <div className={embedded ? 'pt-3 pb-2' : 'px-4 pt-3 pb-2'}>
        <div className="bg-gradient-to-br from-amber-950/30 to-gray-900 border border-amber-700/30 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <div>
              <p className="text-xs text-amber-400 mb-1 tracking-wider">
                {t(isPurchase ? 'maskPass.totalPurchased' : 'maskPass.totalUsage')}
              </p>
              <p className="text-2xl font-bold text-gray-100">
                {progressValue.toLocaleString()}
                <span className="text-sm text-gray-400 font-normal ml-1">/ {maxThreshold.toLocaleString()}</span>
              </p>
            </div>
            <MaskIcon style={{ width: 40, height: 40 }} />
          </div>
          <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-xs text-gray-400">
              {t(isPurchase ? 'maskPass.purchaseHint' : 'maskPass.spendHint')}
            </p>
            {isPurchase && (
              <button
                onClick={() => navigate('/mask-shop')}
                className="flex-shrink-0 px-2.5 py-1 text-xs font-bold rounded-lg bg-amber-500/15 text-amber-300 border border-amber-600/40 hover:bg-amber-500/25 transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('maskPass.goShop')}
              </button>
            )}
          </div>
          {!!data?.unclaimedEligibleCount && (
            <p className="mt-2 text-xs text-amber-300">
              {t('maskPass.unclaimedCount', { count: data.unclaimedEligibleCount })}
            </p>
          )}
        </div>
      </div>

      {/* 티어 목록 — 보상 모달이 닫힐 때 트리거 버튼이 사라졌으면 여기로 포커스 */}
      <div ref={tierListRef} tabIndex={-1} aria-label={t(KIND_TAB_KEY[kind])} className={`${embedded ? '' : 'px-4 '}mt-3 space-y-2 outline-none`}>
        {loading && <p className="text-center text-sm text-gray-500 py-8">{t('common.loading')}</p>}
        {!loading && loadError && <div className="py-8 text-center"><p className="mb-3 text-sm text-red-300">{t('maskPass.loadFailed')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-indigo-400 min-h-11 rounded-lg bg-gray-800 px-5 text-sm text-white" onClick={() => setRetry((value) => value + 1)}>{t('home.discovery.retry')}</button></div>}
        {!loading && data?.tiers?.length === 0 && (
          <p className="text-center text-sm text-gray-500 py-8">{t('maskPass.noRewards')}</p>
        )}
        {!loading &&
          data?.tiers?.map((tier) => (
            <TierCard
              key={tier.id}
              tier={tier}
              onClaim={handleClaim}
              onConditionClick={handleConditionClick}
              claiming={claimingId === tier.id}
            />
          ))}
      </div>

      <ClaimResultModal grant={grant} onClose={() => setGrant(null)} fallbackFocusRef={tierListRef} />
    </div>
  )
}
