import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import useStore from '../../store/useStore'
import { isNativeApp } from '../../lib/webPayment'
import { isAndroid, openPlayStore } from '../../lib/inAppBrowser'
import { MISO_CHARACTER_ID } from '../../lib/adLanding'

// 광고 유입 전용 정미소 랜딩 (/hello/miso). 한국어 광고 전용이라 문구는 번역하지 않는다.
// 정해진 원고·음성만 쓰고 LLM·서버를 부르지 않는다.
// 브라우저는 첫 탭 전에는 소리를 막는다 → "문 열어주기" 탭에서 소리를 켜고, 같은 audio 요소를 끝까지 쓴다(iOS).

const BASE = '/landing/miso'
const IMAGES = { door: `${BASE}/door.webp`, down: `${BASE}/down.webp`, smile: `${BASE}/smile.webp` }

const INTRO = [
  { image: 'door', text: '문을 열자 옆집 정미소가 서 있다. 앞치마도 풀지 않은 채, 발치에는 아직 김이 오르는 반찬통을 내려놓고.' },
  { image: 'door', voice: 'line1', text: '저기, 오늘 반찬을 좀 많이 했는데… 생각이 나서요.' },
  { image: 'down', text: '그녀의 집 안이 조용하다. 남편은 오늘도 늦는 모양이다. 말끝을 흐리던 그녀가 시선을 떨군다.' },
  { image: 'down', voice: 'line2', text: '혼자 먹기 싫어서 그래요. 반찬이 식기 전에.' },
  { image: 'door', text: '복도 센서등이 꺼졌다. 어두워진 문 앞에서, 그녀가 천천히 고개를 들어 눈을 맞춘다.' },
  { image: 'door', voice: 'line3', text: '잠깐만, 들어가도 돼요? 오래는 안 있을게요.' },
]

const CHOICES = [
  {
    label: '들어오세요',
    steps: [
      { image: 'smile', voice: 'reply-in', text: '정말요? 다행이다. 그럼 밥만 퍼 주세요. 나머지는 제가 차릴게요.' },
      { image: 'smile', text: '그녀가 들어서고, 등 뒤로 문이 닫힌다. 이제 집 안에는 둘뿐이다.' },
    ],
  },
  {
    label: '무슨 일 있어요?',
    steps: [
      { image: 'down', voice: 'reply-why', text: '아니에요, 별일은. 그냥 오늘은 집이 유난히 조용해서요. 목소리 들으니까 좀 낫네요.' },
      { image: 'door', text: '그렇게 말하면서도 그녀는 돌아서지 않는다. 다음 말을 기다리는 눈이다.' },
    ],
  },
]

const CHAR_MS = 32
const VOICE_HOLD_MS = 600
const VOICE_START_TIMEOUT_MS = 4000 // 이 안에 소리가 안 나오면 글자만으로 진행
const readMs = (text) => 900 + text.length * 45

const NO_OUTLINE = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const KEEP = { wordBreak: 'keep-all', overflowWrap: 'break-word' }

const track = (event, params = {}) =>
  window.gtag?.('event', event, { landing: 'miso', character_id: String(MISO_CHARACTER_ID), ...params })

export default function MisoLanding() {
  const navigate = useNavigate()
  const location = useLocation()
  const token = useStore((s) => s.token)
  // 로그인 화면에서 되돌아오면 처음부터 다시 보지 않게 마지막 화면을 history 에 남긴다
  const doneChoice = CHOICES[location.state?.misoChoice] ? location.state.misoChoice : null

  const [phase, setPhase] = useState(doneChoice === null ? 'door' : 'end') // door → play → choice → reply → end
  const [choice, setChoice] = useState(doneChoice)
  const [idx, setIdx] = useState(doneChoice === null ? 0 : CHOICES[doneChoice].steps.length - 1)
  const [shown, setShown] = useState(0)
  const [voiceState, setVoiceState] = useState('none') // none | playing | ended
  const [muted, setMuted] = useState(false)
  const audioRef = useRef(null)

  const steps = choice === null ? INTRO : CHOICES[choice].steps
  const running = phase === 'play' || phase === 'reply'
  const step = phase === 'door' ? null : steps[idx]
  const chars = useMemo(() => (step ? [...step.text] : []), [step])
  const typing = running && shown < chars.length
  const visibleText = running ? chars.slice(0, shown).join('') : chars.join('')

  const getAudio = () => audioRef.current || (audioRef.current = new Audio())

  useEffect(() => {
    track('landing_view')
    Object.values(IMAGES).forEach((src) => { new Image().src = src })
    return () => audioRef.current?.pause()
  }, [])

  const advance = useCallback(() => {
    if (idx + 1 < steps.length) { setIdx(idx + 1); setShown(0); return }
    if (phase === 'play') { setPhase('choice'); return }
    setPhase('end')
    track('landing_complete', { choice_index: choice })
    navigate(location.pathname + location.search, { replace: true, state: { misoChoice: choice } })
  }, [idx, steps.length, phase, choice, navigate, location.pathname, location.search])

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
    audio.src = `${BASE}/${step.voice}.mp3`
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
  }, [running, step, muted])

  useEffect(() => {
    if (!running || !step) return
    if (!typing && voiceState === 'playing') return // 음성이 끝날 때까지 기다린다
    const timer = typing
      ? setTimeout(() => setShown((n) => n + 1), CHAR_MS)
      : setTimeout(advance, voiceState === 'ended' ? VOICE_HOLD_MS : readMs(step.text) / 2)
    return () => clearTimeout(timer)
  }, [running, step, shown, typing, voiceState, advance])

  const openDoor = () => {
    // 이 탭 안에서 재생해야 이후 대사도 자동으로 소리가 난다
    const audio = getAudio()
    audio.src = `${BASE}/unlock.mp3`
    audio.play().catch(() => {})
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
    setIdx(INTRO.length - 1)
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
    else navigate(`/characters/${MISO_CHARACTER_ID}`)
  }

  const image = step?.image || 'door'

  return (
    // 100dvh: 인앱 브라우저의 주소창·하단 바가 나타나도 버튼이 화면 안에 남는다 (미지원 브라우저는 h-full)
    <div className="miso-root absolute inset-x-0 top-0 h-full overflow-hidden bg-black text-white select-none" style={KEEP} onClick={tapScene}>
      <Helmet>
        <title>정미소 - 초인종이 울렸다 | Pesona</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <style>{`
        @keyframes miso-in { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
        @keyframes miso-zoom { from { transform: scale(1) } to { transform: scale(1.06) } }
        @supports (height: 100dvh) { .miso-root { height: 100dvh } }
        .miso-in { animation: miso-in .45s ease-out both }
        .miso-zoom { animation: miso-zoom 24s ease-out both; transform-origin: 50% 25% }
        @media (prefers-reduced-motion: reduce) { .miso-in, .miso-zoom { animation: none } }
      `}</style>

      <div className={`absolute inset-0 ${phase === 'door' ? '' : 'miso-zoom'}`}>
        {Object.entries(IMAGES).map(([key, src]) => (
          <img
            key={key}
            src={src}
            alt={key === image ? '현관문 앞에 서 있는 정미소' : ''}
            aria-hidden={key !== image}
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover object-top"
            style={{
              opacity: key === image ? 1 : 0,
              filter: phase === 'door' ? 'blur(22px) brightness(.28)' : 'none',
              transition: 'opacity .9s ease, filter 1.4s ease',
            }}
          />
        ))}
      </div>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,.35) 0%, transparent 18%, transparent 46%, rgba(0,0,0,.72) 70%, rgba(0,0,0,.94) 100%)' }}
      />

      {phase === 'door' ? (
        <div
          className="absolute inset-0 flex flex-col justify-end px-6"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 16px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 40px)' }}
        >
          <p className="miso-in text-sm text-gray-300" style={{ animationDelay: '.2s' }}>저녁 7시 반</p>
          <h1 className="miso-in mt-2 text-[28px] font-bold leading-snug" style={{ animationDelay: '.6s' }}>초인종이 울렸다.</h1>
          <p className="miso-in mt-3 text-base text-gray-200 leading-relaxed" style={{ animationDelay: '1.1s' }}>
            이 시간에 올 사람은 없는데.<br />인터폰 화면에 옆집 여자가 보인다.
          </p>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openDoor() }}
            className="miso-in mt-8 w-full rounded-2xl bg-indigo-600 py-4 text-base font-bold text-white"
            style={{ ...NO_OUTLINE, animationDelay: '1.4s' }}
          >
            문 열어주기
          </button>
          <p className="miso-in mt-3 text-center text-xs text-gray-300" style={{ animationDelay: '1.4s' }}>목소리가 나와요. 소리를 켜 주세요.</p>
        </div>
      ) : (
        <div
          className="absolute inset-x-0 bottom-0 px-5"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}
        >
          <div key={`${choice}-${idx}`} className="miso-in" aria-live="polite">
            {step.voice ? (
              <>
                <p className="mb-1.5 text-sm font-semibold text-amber-300" style={{ textShadow: '0 1px 4px rgba(0,0,0,.9)' }}>정미소</p>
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
            <div className="miso-in mt-5 flex flex-col gap-2.5">
              {CHOICES.map((c, i) => (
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
            <div className="miso-in mt-5">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); start() }}
                className="w-full rounded-2xl bg-indigo-600 py-4 text-base font-bold text-white"
                style={NO_OUTLINE}
              >
                정미소와 이어서 대화하기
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
