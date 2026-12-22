import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { goToLogin } from '../../lib/auth'
import { trackShorts, useShortsViewTracking } from '../../lib/shortsTracking'
import useStore from '../../store/useStore'
import MaskIcon from '../../components/MaskIcon'
import LayoutPortal from '../../components/LayoutPortal'
import InsufficientMasksModal from '../../components/InsufficientMasksModal'
import { SpriteVideo, SpriteSoundToggle } from '../../components/SpriteMedia'

// 쇼츠 — 표정 컷을 한 장씩 위로 넘겨 본다. 이미지는 무료, 영상은 마스크로 해금(기존 해금 API 그대로).
// 성인 컷 노출 여부·순서·흐림 처리는 전부 서버(GET /shorts)가 정한다.
const PAGE = 10
const LIKED_PAGE = 60 // 좋아요 모아보기는 보관함에서 고른 컷부터 시작해야 해서 한 번에 넉넉히
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]'

function ShortCard({ item, index, active, near, cost, unlocking, error, onUnlock, onFollow, onLike, onChat }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <article data-index={index} aria-label={item.characterName} className="relative h-full w-full snap-start snap-always overflow-hidden bg-gray-900">
      {near && (
        <img src={item.imageUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover"
          style={item.blurred && !item.unlocked ? { filter: 'blur(18px)', transform: 'scale(1.15)' } : undefined} />
      )}
      {active && item.videoUrl && <SpriteVideo src={item.videoUrl} allowSound className="absolute inset-0 h-full w-full object-cover" />}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 to-transparent" />

      <div className="absolute inset-x-0 bottom-0 px-4 pt-4" style={{ paddingBottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
        <div className="flex items-end justify-between gap-3">
          <button type="button" onClick={() => navigate(`/characters/${item.characterId}`)} aria-label={t('shorts.profile', { name: item.characterName })}
            className={`flex min-h-12 min-w-0 items-center gap-3 text-left ${FOCUS}`} style={NO_TAP}>
            {near && item.profileImage && (
              <img src={item.profileImage} alt="" draggable={false} className="h-12 w-12 shrink-0 rounded-full border-2 border-white/80 object-cover object-top" />
            )}
            <span className="min-w-0">
              <span className="block truncate text-lg font-bold text-white">{item.characterName}</span>
              {item.unlocked && <span className="block truncate text-sm text-gray-200">{t('shorts.saved')}</span>}
            </span>
          </button>
          <div className="flex shrink-0 flex-col items-center gap-3">
            {item.videoUrl && <SpriteSoundToggle src={item.videoUrl} size={44} />}
            <button type="button" aria-pressed={item.following} aria-label={t('shorts.follow', { name: item.characterName })} onClick={() => onFollow(item)}
              className={`flex min-w-12 flex-col items-center gap-1 text-white ${FOCUS}`} style={NO_TAP}>
              <span className={`flex h-11 w-11 items-center justify-center rounded-full ${item.following ? 'bg-black/50' : 'bg-[#8055DF]'}`}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="9" cy="7" r="4" />
                  <path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1" />
                  <path d={item.following ? 'm16 11 2 2 4-4' : 'M19 8v6M22 11h-6'} />
                </svg>
              </span>
              <span className="text-xs font-medium" style={{ textShadow: '0 1px 3px rgb(0 0 0 / .8)' }}>{t(item.following ? 'shorts.following' : 'shorts.followLabel')}</span>
            </button>
            <button type="button" aria-pressed={item.liked} aria-label={t('shorts.like')} onClick={() => onLike(item)}
              className={`flex h-11 w-11 items-center justify-center rounded-full bg-black/50 ${item.liked ? 'text-rose-400' : 'text-white'} ${FOCUS}`} style={NO_TAP}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill={item.liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
              </svg>
            </button>
          </div>
        </div>

        {error && <p role="alert" className="mt-2 text-sm text-rose-300">{t('shorts.unlockError')}</p>}

        {item.unlocked ? (
          <button type="button" onClick={() => onChat(item)} className={`mt-3 min-h-12 w-full rounded-xl bg-[#8055DF] text-base font-bold text-white ${FOCUS}`} style={NO_TAP}>{t('shorts.chat')}</button>
        ) : (
          <button type="button" disabled={unlocking} onClick={() => onUnlock(item)} aria-label={t('shorts.unlockAria', { cost })}
            className={`mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#8055DF] text-base font-bold text-white disabled:opacity-60 ${FOCUS}`} style={NO_TAP}>
            {unlocking ? t('shorts.unlocking') : <>{t('shorts.unlock')}<span className="inline-flex items-center gap-1"><MaskIcon />{cost}</span></>}
          </button>
        )}
      </div>
    </article>
  )
}

// liked = 보관함의 "좋아요한 쇼츠" 모아보기 (GET /shorts/liked). startId 컷부터 보여준다.
function ShortsFeed({ onRestart, liked = false, startId = null }) {
  const { t } = useTranslation()
  const source = liked ? 'liked' : 'feed'
  const track = useCallback((name, item, params) => trackShorts(name, item, { source, ...params }), [source])
  const navigate = useNavigate()
  const { token, masks, setMasks } = useStore()
  const [seed] = useState(() => Date.now()) // 피드를 연 시각 — 같은 값이면 서버 순서가 고정된다
  const [items, setItems] = useState([])
  const [cost, setCost] = useState(10)
  const [next, setNext] = useState(0)
  const [request, setRequest] = useState({ offset: 0, attempt: 0 })
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [active, setActive] = useState(0)
  const [unlockingId, setUnlockingId] = useState(null)
  const [errorId, setErrorId] = useState(null)
  const [shortOf, setShortOf] = useState(null) // 마스크 부족 안내를 띄울 컷
  const scrollerRef = useRef(null)
  const busyRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    api.get(liked ? `/shorts/liked?offset=${request.offset}&limit=${LIKED_PAGE}` : `/shorts?seed=${seed}&offset=${request.offset}&limit=${PAGE}`)
      .then(({ shorts, nextOffset, cost: price }) => {
        if (cancelled) return
        setItems((prev) => {
          const ids = new Set(prev.map((i) => i.id))
          return [...prev, ...shorts.filter((i) => !ids.has(i.id))]
        })
        setNext(nextOffset)
        setCost(price)
        setStatus('ready')
      })
      .catch(() => { if (!cancelled) setStatus('error') })
    return () => { cancelled = true }
  }, [seed, request, liked])

  // 보관함에서 고른 컷으로 첫 로딩 뒤 한 번 이동
  const jumpedRef = useRef(!startId)
  useEffect(() => {
    if (jumpedRef.current || status !== 'ready') return
    jumpedRef.current = true
    const index = items.findIndex((i) => i.id === startId)
    const el = scrollerRef.current
    if (index > 0 && el) {
      el.scrollTop = index * el.clientHeight
      setActive(index)
    }
  }, [status, items, startId])

  useShortsViewTracking(items[active], active, source)
  const reachedEnd = status === 'ready' && next === null && items.length > 0 && active >= items.length
  useEffect(() => { if (reachedEnd) track('end') }, [reachedEnd, track])

  // 끝에서 3장 전에 다음 페이지를 읽는다
  useEffect(() => {
    if (status === 'ready' && next !== null && active >= items.length - 3) setRequest({ offset: next, attempt: 0 })
  }, [active, items.length, next, status])

  const onScroll = () => {
    const el = scrollerRef.current
    if (el?.clientHeight) setActive(Math.round(el.scrollTop / el.clientHeight))
  }

  // PC 이동 — 좌우 버튼(마우스 기기에서만 보임)과 방향키
  const slideCount = items.length + (status !== 'ready' || next === null ? 1 : 0) // 마지막 1장은 로딩·오류·끝 안내
  const move = useCallback((step) => {
    const el = scrollerRef.current
    if (!el) return
    const top = (Math.round(el.scrollTop / el.clientHeight) + step) * el.clientHeight
    el.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [])
  useEffect(() => {
    if (shortOf) return
    const onKeyDown = (event) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
      if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      if (!event.repeat) move(step)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [move, shortOf])

  const patch = useCallback((match, change) => setItems((prev) => prev.map((i) => (match(i) ? { ...i, ...change } : i))), [])

  const unlock = async (item) => {
    if (!token) return goToLogin(navigate)
    if (busyRef.current) return
    const showShort = () => {
      track('mask_short', item)
      setShortOf(item)
    }
    if (masks < cost) return showShort()
    busyRef.current = true
    setUnlockingId(item.id)
    setErrorId(null)
    try {
      const res = await api.post(`/characters/${item.characterId}/images/${item.id}/unlock-video`, { source: 'shorts' })
      if (res.masks !== undefined) setMasks(res.masks)
      if (!res.alreadyUnlocked) track('unlock', item, { value: cost })
      patch((i) => i.id === item.id, { unlocked: true, videoUrl: res.videoFilePath })
    } catch (err) {
      if (err.status === 402) showShort()
      else setErrorId(item.id)
    } finally {
      busyRef.current = false
      setUnlockingId(null)
    }
  }

  const follow = async (item) => {
    if (!token) return goToLogin(navigate)
    try {
      const { following } = await api.post(`/follows/${item.characterId}`)
      if (following) track('follow', item)
      patch((i) => i.characterId === item.characterId, { following })
    } catch (err) {
      console.warn('follow failed', err)
    }
  }

  // 대화하기 — 이미 대화방이 있으면 바로 그 방으로, 없으면 캐릭터 상세에서 채팅 시작 창을 열어 둔 채로.
  // 쇼츠에서 처음 본 캐릭터가 상세 화면에서 멈추던 단계(2026-12-22 실측: 첫 만남 해금 61건 중 대화 시작 5건)를 줄인다.
  const chatOpeningRef = useRef(false)
  const openChat = async (item) => {
    if (!token) return goToLogin(navigate)
    if (chatOpeningRef.current) return
    chatOpeningRef.current = true
    const existing = await api.get(`/conversations/check/${item.characterId}`).catch(() => null)
    track('chat_click', item, { existing: existing?.exists ? 1 : 0 })
    navigate(existing?.exists ? `/chats/${existing.conversationId}` : `/characters/${item.characterId}?chat=1`)
  }

  // 모아보기에서 좋아요를 꺼도 목록에서 바로 빼지 않는다 (보던 컷이 사라지면 화면이 튄다)
  const like = async (item) => {
    if (!token) return goToLogin(navigate)
    const on = !item.liked
    patch((i) => i.id === item.id, { liked: on })
    try {
      await api.post(`/shorts/${item.id}/like`, { liked: on })
      if (on) track('like', item)
    } catch (err) {
      console.warn('like failed', err)
      patch((i) => i.id === item.id, { liked: !on })
    }
  }

  const panel = 'flex h-full w-full snap-start flex-col items-center justify-center gap-3 px-8 text-center'
  const panelButton = `min-h-11 rounded-xl bg-gray-800 px-6 text-sm text-white ${FOCUS}`
  return (
    <>
      <div ref={scrollerRef} onScroll={onScroll} tabIndex={0} role="feed" aria-busy={status === 'loading'} aria-label={t('shorts.feed')}
        className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain" style={{ outline: 'none', scrollbarWidth: 'none' }}>
        {items.map((item, index) => (
          <ShortCard key={item.id} item={item} index={index} active={index === active} near={Math.abs(index - active) <= 2}
            cost={cost} unlocking={unlockingId === item.id} error={errorId === item.id} onUnlock={unlock} onFollow={follow} onLike={like}
            onChat={openChat} />
        ))}
        {status === 'loading' && <div className={panel} role="status"><p className="text-sm text-gray-400">{t('shorts.loading')}</p></div>}
        {status === 'error' && (
          <div className={panel} role="alert">
            <p className="text-sm text-gray-300">{t('shorts.loadError')}</p>
            <button type="button" className={panelButton} style={NO_TAP} onClick={() => setRequest((r) => ({ ...r, attempt: r.attempt + 1 }))}>{t('home.discovery.retry')}</button>
          </div>
        )}
        {status === 'ready' && next === null && (
          <div className={panel}>
            {liked ? <>
              <p className="text-base font-bold text-white">{t(items.length ? 'shorts.likedEnd' : 'shorts.likedEmpty')}</p>
              <button type="button" className={panelButton} style={NO_TAP} onClick={() => navigate('/shorts', { replace: true })}>{t('shorts.moreShorts')}</button>
            </> : <>
              <p className="text-base font-bold text-white">{t(items.length ? 'shorts.end' : 'shorts.empty')}</p>
              {items.length > 0 && <>
                <p className="text-sm text-gray-400">{t('shorts.endHint')}</p>
                <button type="button" className={panelButton} style={NO_TAP} onClick={onRestart}>{t('shorts.restart')}</button>
              </>}
            </>}
          </div>
        )}
      </div>
      {[-1, 1].map((step) => (
        <button key={step} type="button" aria-label={t(step < 0 ? 'shorts.prev' : 'shorts.next')} onClick={() => move(step)}
          disabled={step < 0 ? active <= 0 : active >= slideCount - 1}
          className={`absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white disabled:opacity-30 [@media(hover:hover)_and_(pointer:fine)]:flex ${step < 0 ? 'left-4' : 'right-4'} ${FOCUS}`} style={NO_TAP}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={step < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} /></svg>
        </button>
      ))}
      <LayoutPortal>
        <InsufficientMasksModal open={!!shortOf} onClose={() => setShortOf(null)} profileUrl={shortOf && !shortOf.blurred ? shortOf.imageUrl : null} />
      </LayoutPortal>
    </>
  )
}

export default function Shorts({ liked = false }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const startId = parseInt(searchParams.get('start')) || null
  const { token, user } = useStore()
  const [round, setRound] = useState(0)
  // 계정·성인인증·Safety·언어가 바뀌면 이전 컷이 남지 않게 통째로 다시 연다.
  // 로그인 유저는 /auth/me 가 올 때까지 기다린다 (먼저 부르면 유저 정보 도착 후 한 번 더 불린다).
  const feedKey = JSON.stringify([round, token, user?.id, !!user?.adultVerified, user?.safetyMode, i18n.language])
  return (
    <div className="relative h-full bg-black">
      <Helmet><title>{t(liked ? 'shorts.likedTitle' : 'shorts.title')}</title></Helmet>
      {liked && (
        <h1 className="pointer-events-none absolute left-4 top-3 z-20 flex h-11 items-center rounded-full bg-black/50 px-4 text-sm font-bold text-white">{t('shorts.likedHeading')}</h1>
      )}
      {/* 하단 메뉴가 없는 화면 — 들어온 곳으로 돌아간다. 주소로 바로 열었으면 홈으로 */}
      <button type="button" aria-label={t('common.close')} onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/', { replace: true }))}
        className={`absolute right-4 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white ${FOCUS}`} style={NO_TAP}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      {liked && !token ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-sm text-gray-300">{t('myPage.loginRequired')}</p>
          <button type="button" onClick={() => goToLogin(navigate)} className={`min-h-11 rounded-xl bg-[#8055DF] px-6 text-sm font-bold text-white ${FOCUS}`} style={NO_TAP}>{t('common.login')}</button>
        </div>
      ) : token && !user
        ? <div className="flex h-full items-center justify-center text-sm text-gray-400" role="status">{t('shorts.loading')}</div>
        : <ShortsFeed key={feedKey} liked={liked} startId={startId} onRestart={() => setRound((value) => value + 1)} />}
    </div>
  )
}
