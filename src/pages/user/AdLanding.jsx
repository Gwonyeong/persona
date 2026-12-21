import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import useStore from '../../store/useStore'
import { isNativeApp } from '../../lib/webPayment'
import { isAndroid, openPlayStore } from '../../lib/inAppBrowser'
import { AD_LANDINGS } from './adLandingScripts'

// 광고 유입 전용 캐릭터 랜딩 (/hello/:slug). 원고·영상은 adLandingScripts.js.
// 정해진 원고·음성만 쓰고 LLM·서버를 부르지 않는다.
// 브라우저는 첫 탭 전에는 소리를 막는다 → 표지 버튼 탭에서 소리를 켜고, 같은 audio 요소를 끝까지 쓴다(iOS).
// 장면 영상은 무음·반복 재생. 표지부터 흐림 없이 캐릭터 영상을 보여준다 (12-21: 검은 표지에서 66% 이탈).

const CHAR_MS = 32
const VOICE_HOLD_MS = 600
const VOICE_START_TIMEOUT_MS = 4000 // 이 안에 소리가 안 나오면 글자만으로 진행
const readMs = (text) => 900 + text.length * 45
// 소리 파일이 없는 랜딩도 첫 탭에서 오디오를 깨워 둔다 (0.1초 무음 wav)
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

// 받침이 있으면 '과', 없으면 '와' (송다연과 / 정미소와)
const withParticle = (word) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? '과' : '와'
}

const NO_OUTLINE ={ outline: 'none', WebkitTapHighlightColor: 'transparent' }
const KEEP = { wordBreak: 'keep-all', overflowWrap: 'break-word' }

export default function AdLanding() {
  const { slug } = useParams()
  const landing = AD_LANDINGS[slug]
  if (!landing) return <Navigate to="/" replace />
  return <Landing key={slug} slug={slug} landing={landing} />
}

function Landing({ slug, landing }) {
  const { characterId, name, cover, intro, choices, clips } = landing
  const navigate = useNavigate()
  const location = useLocation()
  const token = useStore((s) => s.token)
  // 로그인 화면에서 되돌아오면 처음부터 다시 보지 않게 마지막 화면을 history 에 남긴다
  const doneChoice = choices[location.state?.landingChoice] ? location.state.landingChoice : null

  const [phase, setPhase] = useState(doneChoice === null ? 'cover' : 'end') // cover → play → choice → reply → end
  const [choice, setChoice] = useState(doneChoice)
  const [idx, setIdx] = useState(doneChoice === null ? 0 : choices[doneChoice].steps.length - 1)
  const [shown, setShown] = useState(0)
  const [voiceState, setVoiceState] = useState('none') // none | playing | ended
  const [muted, setMuted] = useState(false)
  const audioRef = useRef(null)
  const videoRefs = useRef({})

  const track = useCallback(
    (event, params = {}) => window.gtag?.('event', event, { landing: slug, character_id: String(characterId), ...params }),
    [slug, characterId],
  )

  const steps = choice === null ? intro : choices[choice].steps
  const running = phase === 'play' || phase === 'reply'
  const step = phase === 'cover' ? null : steps[idx]
  const chars = useMemo(() => (step ? [...step.text] : []), [step])
  const typing = running && shown < chars.length
  const visibleText = running ? chars.slice(0, shown).join('') : chars.join('')
  const activeClip = step?.clip || cover.clip

  const getAudio = () => audioRef.current || (audioRef.current = new Audio())

  useEffect(() => {
    track('landing_view')
    return () => audioRef.current?.pause()
  }, [track])

  // 보이는 영상만 재생한다 (배터리·디코딩 부담). 자동재생이 막히면 poster 가 그대로 보인다.
  useEffect(() => {
    Object.entries(videoRefs.current).forEach(([key, v]) => {
      if (!v) return
      if (key === activeClip) v.play?.()?.catch(() => {})
      else v.pause?.()
    })
  }, [activeClip])

  const advance = useCallback(() => {
    if (idx + 1 < steps.length) { setIdx(idx + 1); setShown(0); return }
    if (phase === 'play') { setPhase('choice'); return }
    setPhase('end')
    track('landing_complete', { choice_index: choice })
    navigate(location.pathname + location.search, { replace: true, state: { landingChoice: choice } })
  }, [idx, steps.length, phase, choice, navigate, location.pathname, location.search, track])

  // 대사 음성. 재생이 막히거나 실패하면 글자만으로 이어 간다.
  useEffect(() => {
    if (!running || !step?.voice || muted) { setVoiceState('none'); return }
    const audio = getAudio()
    let alive = true
    const settle = (next) => { if (alive) setVoiceState(next) }
    const onEnded = () => settle('ended')
    const onError = () => settle('none')
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onError)
    audio.src = `/landing/${slug}/${step.voice}.mp3`
    setVoiceState('playing')
    audio.play().catch(onError)
    const timer = setTimeout(() => { if (audio.currentTime === 0) { audio.pause(); onError() } }, VOICE_START_TIMEOUT_MS)
    // 다른 앱으로 나가면 소리를 멈추고 글자만으로 이어 간다
    const onHide = () => { if (document.hidden) { audio.pause(); onError() } }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onHide)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.pause()
    }
  }, [running, step, muted, slug])

  useEffect(() => {
    if (!running || !step) return
    if (!typing && voiceState === 'playing') return // 음성이 끝날 때까지 기다린다
    const timer = typing
      ? setTimeout(() => setShown((n) => n + 1), CHAR_MS)
      : setTimeout(advance, voiceState === 'ended' ? VOICE_HOLD_MS : readMs(step.text) / 2)
    return () => clearTimeout(timer)
  }, [running, step, shown, typing, voiceState, advance])

  const begin = () => {
    // 이 탭 안에서 재생해야 이후 대사도 자동으로 소리가 난다
    const audio = getAudio()
    audio.src = landing.sfx ? `/landing/${slug}/${landing.sfx}.mp3` : SILENT
    audio.play().catch(() => {})
    // 자동재생이 막혔던 브라우저도 탭 안에서는 재생된다
    videoRefs.current[activeClip]?.play?.()?.catch(() => {})
    track('landing_open_door')
    setPhase('play')
  }

  const tapScene = () => {
    if (!running) return
    if (typing) setShown(chars.length)
    else advance()
  }

  const skip = () => {
    track('landing_skip', { step: idx })
    setIdx(intro.length - 1)
    setPhase('choice')
  }

  const pick = (i) => {
    track('landing_choice', { choice_index: i })
    setChoice(i)
    setIdx(0)
    setShown(0)
    setPhase('reply')
  }

  const replay = () => {
    navigate(location.pathname + location.search, { replace: true, state: null })
    setChoice(null)
    setIdx(0)
    setShown(0)
    setPhase('play')
  }

  // 안드로이드는 Play 스토어(앱), 앱이 없는 아이폰 등은 상세로 보낸다.
  // 상세 주소에는 utm 을 붙이지 않는다 — 붙이면 광고 유입으로 보고 다시 이 랜딩으로 돌아온다.
  const start = () => {
    const toStore = !token && !isNativeApp() && isAndroid()
    track('landing_cta', { destination: toStore ? 'play_store' : 'detail' })
    if (toStore) openPlayStore()
    else navigate(`/characters/${characterId}`)
  }

  return (
    // 100dvh: 인앱 브라우저의 주소창·하단 바가 나타나도 버튼이 화면 안에 남는다 (미지원 브라우저는 h-full)
    <div className="land-root absolute inset-x-0 top-0 h-full overflow-hidden bg-black text-white select-none" style={KEEP} onClick={tapScene}>
      <Helmet>
        <title>{`${landing.title} | Pesona`}</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <style>{`
        @keyframes land-in { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
        @supports (height: 100dvh) { .land-root { height: 100dvh } }
        .land-in { animation: land-in .45s ease-out both }
        @media (prefers-reduced-motion: reduce) { .land-in { animation: none } }
      `}</style>

      <div className="absolute inset-0">
        {Object.entries(clips).map(([key, c]) => (
          <video
            key={key}
            ref={(el) => { videoRefs.current[key] = el }}
            src={c.video}
            poster={c.poster}
            muted
            loop
            playsInline
            autoPlay={key === activeClip}
            preload={key === cover.clip ? 'auto' : 'metadata'}
            disablePictureInPicture
            aria-label={key === activeClip ? landing.alt : undefined}
            aria-hidden={key !== activeClip}
            className="absolute inset-0 w-full h-full object-cover object-top"
            style={{ opacity: key === activeClip ? 1 : 0, transition: 'opacity .9s ease' }}
          />
        ))}
      </div>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,.35) 0%, transparent 18%, transparent 46%, rgba(0,0,0,.72) 70%, rgba(0,0,0,.94) 100%)' }}
      />

      {phase === 'cover' ? (
        <div
          className="absolute inset-0 flex flex-col justify-end px-6"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 16px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 40px)' }}
        >
          <p className="land-in text-sm text-gray-300" style={{ animationDelay: '.2s', textShadow: '0 1px 4px rgba(0,0,0,.9)' }}>{cover.kicker}</p>
          <h1 className="land-in mt-2 text-[28px] font-bold leading-snug" style={{ animationDelay: '.6s', textShadow: '0 1px 6px rgba(0,0,0,.9)' }}>{cover.heading}</h1>
          <p className="land-in mt-3 text-base text-gray-200 leading-relaxed" style={{ animationDelay: '1.1s', textShadow: '0 1px 4px rgba(0,0,0,.9)' }}>
            {cover.body.map((line, i) => <span key={i} className="block">{line}</span>)}
          </p>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); begin() }}
            className="land-in mt-8 w-full rounded-2xl bg-indigo-600 py-4 text-base font-bold text-white"
            style={{ ...NO_OUTLINE, animationDelay: '1.4s' }}
          >
            {cover.button}
          </button>
          <p className="land-in mt-3 text-center text-xs text-gray-300" style={{ animationDelay: '1.4s' }}>목소리가 나와요. 소리를 켜 주세요.</p>
        </div>
      ) : (
        <div
          className="absolute inset-x-0 bottom-0 px-5"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}
        >
          <div key={`${choice}-${idx}`} className="land-in" aria-live="polite">
            {step.voice ? (
              <>
                <p className="mb-1.5 text-sm font-semibold text-amber-300" style={{ textShadow: '0 1px 4px rgba(0,0,0,.9)' }}>{name}</p>
                <p className="text-xl font-semibold leading-relaxed" style={{ textShadow: '0 1px 6px rgba(0,0,0,.9)' }}>
                  {visibleText}
                </p>
              </>
            ) : (
              <p
                className="rounded-md px-4 py-3 text-[15px] leading-relaxed"
                style={{ background: 'rgba(24,32,58,.55)', borderLeft: '3px solid rgba(165,180,252,.75)', color: '#dbe1f7' }}
              >
                {visibleText}
              </p>
            )}
          </div>

          {phase === 'choice' && (
            <div className="land-in mt-5 flex flex-col gap-2.5">
              {choices.map((c, i) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); pick(i) }}
                  className="w-full rounded-2xl border border-white/35 bg-black/60 px-4 py-3.5 text-left text-base font-semibold text-white"
                  style={NO_OUTLINE}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {phase === 'end' && (
            <div className="land-in mt-5">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); start() }}
                className="w-full rounded-2xl bg-indigo-600 py-4 text-base font-bold text-white"
                style={NO_OUTLINE}
              >
                {name}{withParticle(name)} 이어서 대화하기
              </button>
              <div className="mt-3 flex items-center justify-between text-xs text-gray-300">
                <span>AI 캐릭터와 나누는 대화, Pesona</span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); replay() }}
                  className="py-2 pl-3 text-xs text-gray-300 underline underline-offset-2"
                  style={NO_OUTLINE}
                >
                  처음부터 다시 보기
                </button>
              </div>
            </div>
          )}

          {running && (
            <div className="mt-5 flex items-center justify-between">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setMuted((m) => !m) }}
                aria-pressed={!muted}
                className="flex h-11 items-center gap-2 rounded-full border border-white/20 bg-black/50 px-4 text-[13px] font-medium text-white/90"
                style={NO_OUTLINE}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
                  {muted
                    ? <><line x1="22" y1="9" x2="16" y2="15" /><line x1="16" y1="9" x2="22" y2="15" /></>
                    : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>}
                </svg>
                {muted ? '소리 켜기' : '소리 끄기'}
              </button>
              {phase === 'play' && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); skip() }}
                  className="h-11 rounded-full border border-white/20 bg-black/50 px-4 text-[13px] font-medium text-white/90"
                  style={NO_OUTLINE}
                >
                  건너뛰기
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
