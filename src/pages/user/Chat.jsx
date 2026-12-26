import { Fragment, useEffect, useLayoutEffect, useState, useRef, useMemo, useCallback, memo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { josaAfter } from '../../lib/josa'
import { useReadSync } from '../../lib/useReadSync'
import { ensureAppUpToDate } from '../../lib/appUpdate'
import useStore from '../../store/useStore'
import GalleryBottomSheet from '../../components/GalleryBottomSheet'
import ReportModal from '../../components/ReportModal'
import OnboardingSpotlight from '../../components/OnboardingSpotlight'
import MaskIcon from '../../components/MaskIcon'
import CallSheet from '../../components/CallSheet'
import CallMemoryModal from '../../components/CallMemoryModal'
import CallModeModal from '../../components/CallModeModal'
import { ensureMicPermission } from '../../lib/microphone'
import { isArousedEmotion, pickFallbackEmotion } from '../../lib/emotionFallback'
import InsufficientMasksModal from '../../components/InsufficientMasksModal'
import MemoryModal from '../../components/MemoryModal'
import { getPushPermissionStatus, requestPushPermission } from '../../lib/push'
import { noteChatSend } from '../../lib/chatAds'
import useBackHandler from '../../hooks/useBackHandler'
import { formatChatTime } from '../../lib/timeFormat'
import CharacterStatusInfo from '../../components/CharacterStatusInfo'
import { isVideoUrl, SpriteMedia, CrossfadeMedia, SpriteSoundToggle } from '../../components/SpriteMedia'
import { trackVoiceAudio } from '../../lib/spriteSound'
import { createReplyPacer } from '../../lib/replyPacer'
import { REPLY_SPEEDS, getReplySpeed } from '../../lib/replySpeed'
import PrologueOverlay, { extractPrologue } from '../../components/PrologueOverlay'
// import AdBanner from '../../components/AdBanner'

// 채팅 사진 요청. 서버는 대화의 세이프티 설정과 무관하게 착의 일상 사진만 만든다.
const IMAGE_GEN_ENABLED = true
const SAVED_IMAGE_SHOW_MS = 3000
const IMAGE_JOB_MAX_MS = 5 * 60 * 1000 // 이 시간이 지나도 결과가 없으면 실패를 안내한다
const FEATURE_TIP_KEYS = { call: 'tip_call_update_20261226', memory: 'tip_memory_settings_20261226' }

// 이미지 생성 주의 문구 동의 — 기기에 유저별로 저장해 한번 동의하면 계속 체크된 상태로 연다
const imageGenAgreeKey = (userId) => `imageGenAgreed:${userId}`

function readImageGenAgreed(userId) {
  try {
    return localStorage.getItem(imageGenAgreeKey(userId)) === '1'
  } catch {
    return false
  }
}

function readImageJob(conversationId) {
  try {
    const job = JSON.parse(localStorage.getItem(`imageGen:${conversationId}`))
    // 시간이 지난 작업도 돌려준다 — 채팅방을 나갔다 와도 결과를 한 번 확인해 안내한다
    return job?.id ? job : null
  } catch {
    return null
  }
}

function writeImageJob(conversationId, job) {
  try {
    if (job) localStorage.setItem(`imageGen:${conversationId}`, JSON.stringify(job))
    else localStorage.removeItem(`imageGen:${conversationId}`)
  } catch {
    // 저장소를 못 쓰면 이 화면에 있는 동안만 안내한다
  }
}

function getImageUrl(filePath) {
  if (!filePath) return null
  if (filePath.startsWith('http')) return filePath
  return null
}

// 한글 음절(가-힣)을 자모 단계로 분해. 예: '상' → ['ㅅ', '사', '상'], '가' → ['ㄱ', '가'] (받침 없음)
const HANGUL_INITIALS = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ']
const HANGUL_SYL_BASE = 0xAC00
const HANGUL_SYL_END = 0xD7A3
function decomposeJamoStages(ch) {
  const code = ch.charCodeAt(0)
  if (code < HANGUL_SYL_BASE || code > HANGUL_SYL_END) return [ch]
  const offset = code - HANGUL_SYL_BASE
  const initial = Math.floor(offset / (21 * 28))
  const vowel = Math.floor((offset % (21 * 28)) / 28)
  const finalConsonant = offset % 28
  const stages = [HANGUL_INITIALS[initial]]
  // 초성 + 중성 (받침 없는 음절)
  stages.push(String.fromCharCode(HANGUL_SYL_BASE + initial * 21 * 28 + vowel * 28))
  // 받침까지 (있을 때만 한 단계 더)
  if (finalConsonant > 0) stages.push(ch)
  return stages
}
function getTypingStateAt(text, step) {
  let count = 0
  let prefix = ''
  for (const ch of text) {
    const stages = decomposeJamoStages(ch)
    for (const stage of stages) {
      if (count === step) return prefix + stage
      count++
    }
    prefix += ch
  }
  return text
}
function getTotalTypingSteps(text) {
  let total = 0
  for (const ch of text) total += decomposeJamoStages(ch).length
  return total
}

// 캐릭터: 《...》 = 행동 묘사. 유저: (...) = 행동 묘사. 같은 버블 안에서 흐릿한 색으로 표시.
function parseMessageSegments(content, role) {
  if (!content || typeof content !== 'string') return [{ type: 'text', value: content || '' }]
  const pattern = role === 'USER' ? /(\([^()\n]+\))/g : /(《[^》\n]+》)/g
  const parts = content.split(pattern).filter((p) => p !== '' && p != null)
  return parts.map((p) => {
    if (role === 'USER' && /^\(.+\)$/.test(p)) return { type: 'action', value: p.slice(1, -1) }
    if (role !== 'USER' && /^《.+》$/.test(p)) return { type: 'action', value: p.slice(1, -1) }
    return { type: 'text', value: p }
  })
}


function getCharacterOnlineStatus(activeHours) {
  if (!activeHours?.schedule) return 'free'
  const hour = new Date().getHours()
  const slot = activeHours.schedule.find((s) => {
    if (s.start < s.end) return hour >= s.start && hour < s.end
    return hour >= s.start || hour < s.end
  })
  return slot?.status || 'free'
}

// 자모 단위 타이프라이터 애니메이션 훅. shouldAnimate가 true로 전환된 시점에 활성화 → 끝까지 재생.
// shouldAnimate가 처음에 false였다가 나중에 true가 되어도 정상 발동 (딜레이 큐 시나리오 지원).
const TYPING_SPEED_MS = 18
function useJamoTypewriter(fullText, shouldAnimate) {
  const [active, setActive] = useState(shouldAnimate === true)
  const [step, setStep] = useState(0)

  // shouldAnimate가 true가 되는 순간 활성화 (한 번만, one-way)
  useEffect(() => {
    if (shouldAnimate && !active) {
      setActive(true)
      setStep(0)
    }
  }, [shouldAnimate, active])

  const totalSteps = useMemo(
    () => (active ? getTotalTypingSteps(fullText || '') : 0),
    [fullText, active],
  )

  useEffect(() => {
    if (!active) return
    if (step >= totalSteps) return
    const t = setTimeout(() => setStep((s) => s + 1), TYPING_SPEED_MS)
    return () => clearTimeout(t)
  }, [active, step, totalSteps])

  // shouldAnimate=true이지만 아직 active 전환 전 (한 프레임) → 빈 문자열로 깜빡임 방지
  if (shouldAnimate && !active) return ''
  if (active && step < totalSteps) return getTypingStateAt(fullText || '', step)
  return fullText || ''
}

// FULL 모드 전용 — 이미지가 비치는 반투명 말풍선 (비주얼 노벨 풍, 프로필은 이름 왼쪽에만).
// 캐릭터 본문: 검정 반투명, 캐릭터 이름: amber 강조, 행동 묘사(《》): 말풍선 밖 가운데 남색 박스.
// 유저 본문: 우측 인디고 반투명, 행동 묘사(())는 말풍선 안. NARRATION: 남색 박스 + 왼쪽 강조선. 글자 크기는 채팅 설정을 따른다(.chat-fs-*). GIFT/GENERATED_IMAGE는 기존 박스 유지.
// 통화를 마친 자리 표시 (서버가 NARRATION + kind 로 저장)
function CallEndedMark({ msg, t }) {
  return (
    <div className="flex justify-center !my-4">
      <span className="flex items-center gap-1.5 px-3 h-7 rounded-full bg-gray-900/70 border border-gray-700/50 text-gray-300 text-xs">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
        </svg>
        {t('chat.callEnded')}
        {msg.createdAt && <span className="text-gray-500">{formatChatTime(msg.createdAt)}</span>}
      </span>
    </div>
  )
}

// 메시지 길게 누르기 → "여기서부터 다시" 메뉴. 데스크톱은 우클릭(contextmenu).
// display: contents 라 말풍선 배치·간격(space-y)에는 영향이 없고 이벤트만 받는다.
// WebView 에서 길게 누르면 글자 선택·시스템 메뉴가 뜨므로 막고, 복사는 메뉴에서 제공한다.
function LongPressArea({ enabled, onLongPress, children }) {
  const timerRef = useRef(null)
  const startRef = useRef(null)
  const lastFiredRef = useRef(0)
  const touchFiredRef = useRef(false)
  useEffect(() => () => clearTimeout(timerRef.current), [])
  // enabled 가 바뀌어도 감싸는 div 는 그대로 둔다 — 빼고 넣으면 전송할 때마다 말풍선이 전부 다시 마운트된다.
  useEffect(() => { if (!enabled) clearTimeout(timerRef.current) }, [enabled])
  const clear = () => {
    clearTimeout(timerRef.current)
    timerRef.current = null
  }
  const fire = () => {
    // 터치 길게 누르기 뒤에 contextmenu 가 한 번 더 온다 — 방금 열었으면 무시한다.
    if (Date.now() - lastFiredRef.current < 800) return
    lastFiredRef.current = Date.now()
    try { navigator.vibrate?.(15) } catch (_) { /* 진동 미지원 */ }
    onLongPress()
  }
  return (
    <div
      style={enabled ? { display: 'contents', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } : { display: 'contents' }}
      onTouchStart={(e) => {
        if (!enabled) return
        const tch = e.touches[0]
        startRef.current = { x: tch.clientX, y: tch.clientY }
        touchFiredRef.current = false
        clear()
        timerRef.current = setTimeout(() => { timerRef.current = null; touchFiredRef.current = true; fire() }, 480)
      }}
      onTouchMove={(e) => {
        const tch = e.touches[0]
        const st = startRef.current
        if (st && (Math.abs(tch.clientX - st.x) > 10 || Math.abs(tch.clientY - st.y) > 10)) clear()
      }}
      onTouchEnd={(e) => {
        clear()
        // 메뉴를 연 뒤 손을 떼면서 생기는 클릭이 메뉴 배경(닫기)이나 재생 버튼을 누르지 않게 한다.
        if (touchFiredRef.current) { touchFiredRef.current = false; e.preventDefault() }
      }}
      onTouchCancel={clear}
      onContextMenu={(e) => {
        if (!enabled) return
        e.preventDefault()
        clear()
        fire()
      }}
    >
      {children}
    </div>
  )
}

// 같은 메시지 찾기 — 객체가 새로 만들어졌어도(오디오 붙이기 등) role + createdAt 으로 찾는다.
const indexOfMessage = (list, msg) =>
  list.findIndex((m) => m === msg || (msg?.createdAt && m.role === msg.role && m.createdAt === msg.createdAt))

const MessageLine = memo(function MessageLine({
  msg,
  msgIdx,
  isConsecutive,
  profileUrl,
  characterName,
  isLastChar,
  latestResponseAudios,
  isPlayingAll,
  isThisPlayingAudio,
  onLightbox,
  onPlayAudio,
  onStopAudio,
  onSetBackground,
  onPlayAll,
  onStopAll,
  onAppear,
  t,
}) {
  const isStreamingBubble = msg._streaming === true
  useEffect(() => {
    if (isStreamingBubble && onAppear) onAppear()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreamingBubble])

  // NARRATION(상황 설명): 남색 박스 + 왼쪽 강조선으로 대사와 구분.
  if (msg.kind === 'call_end') return <CallEndedMark msg={msg} t={t} />
  if (msg.role === 'NARRATION') {
    return (
      <p className="!my-4 chat-narration-box">
        {msg.content || ''}
      </p>
    )
  }

  // GIFT / GENERATED_IMAGE는 기존 박스 컴포넌트로 위임 (시각 요소가 박스로 묶이는 게 자연스러움).
  if (msg.role === 'GIFT' || msg.role === 'GENERATED_IMAGE') {
    return (
      <MessageBubble
        msg={msg}
        msgIdx={msgIdx}
        isConsecutive={isConsecutive}
        showTime={false}
        profileUrl={profileUrl}
        characterName={characterName}
        isLastChar={isLastChar}
        latestResponseAudios={latestResponseAudios}
        isPlayingAll={isPlayingAll}
        isThisPlayingAudio={isThisPlayingAudio}
        onLightbox={onLightbox}
        onPlayAudio={onPlayAudio}
        onStopAudio={onStopAudio}
        onSetBackground={onSetBackground}
        onPlayAll={onPlayAll}
        onStopAll={onStopAll}
        onAppear={onAppear}
        t={t}
      />
    )
  }

  if (msg.role !== 'CHARACTER' && msg.role !== 'USER') return null

  const segments = parseMessageSegments(msg.content || '', msg.role)
  const hasText = segments.some((s) => (s.value || '').trim().length > 0)
  const hasExtras = !!(msg.feedImage || (msg.role === 'CHARACTER' && msg.audioUrl))
  if (!hasText && !hasExtras) return null

  const isCharacter = msg.role === 'CHARACTER'
  const actionWrap = (val) => (isCharacter ? `《${val}》` : `(${val})`)
  const parts = segments.filter((seg) => (seg.value || '').trim())
  const lastTextIdx = parts.map((seg) => seg.type !== 'action').lastIndexOf(true)
  const audioButton = isCharacter && msg.audioUrl && (
    <button
      onClick={() => isThisPlayingAudio ? onStopAudio() : onPlayAudio(msg.audioUrl, msgIdx)}
      className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-full bg-black/40 hover:bg-black/60 transition-colors"
      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
    >
      {isThisPlayingAudio ? (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="white"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>
      ) : (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="white"><polygon points="5 3 19 12 5 21 5 3" /></svg>
      )}
    </button>
  )

  return (
    <div className={`${isConsecutive ? '!mt-2' : '!mt-4'} ${isCharacter ? 'text-left' : 'text-right'}`}>
      {isCharacter && !isConsecutive && (
        <div className="flex items-center gap-2 mb-1.5">
          {profileUrl && (
            <button
              type="button"
              onClick={() => onLightbox(profileUrl)}
              className="flex-shrink-0 w-8 h-8 rounded-full bg-gray-800 overflow-hidden"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              aria-label={characterName}
            >
              <img src={profileUrl} alt="" className="w-full h-full object-cover avatar-crop" />
            </button>
          )}
          <p className="min-w-0 truncate chat-fs-name chat-on-image text-amber-300 font-semibold">{characterName}</p>
        </div>
      )}
      {msg.feedImage && (
        <div className={`mb-1.5 ${isCharacter ? '' : 'inline-block'} rounded-xl overflow-hidden max-w-[60%]`}>
          <img src={msg.feedImage} alt="" className="w-full aspect-square object-cover" loading="lazy" />
        </div>
      )}
      {isCharacter ? (
        // 대사는 말풍선, 행동 묘사(《》)는 말풍선 밖 가운데 줄. 재생 버튼은 마지막 대사 옆에 한 번만.
        <div className="flex flex-col items-start gap-1.5">
          {parts.map((seg, i) =>
            seg.type === 'action' ? (
              <p key={i} className="my-0.5 chat-action-box">{actionWrap(seg.value)}</p>
            ) : (
              <div key={i} className="flex items-end gap-1.5 max-w-full">
                <p className="min-w-0 px-3.5 py-2 rounded-2xl rounded-tl-md bg-black/15 border border-white/10 chat-on-image chat-fs-body font-medium text-white leading-relaxed whitespace-pre-wrap break-words">{seg.value.trim()}</p>
                {i === lastTextIdx && audioButton}
              </div>
            ),
          )}
          {lastTextIdx === -1 && audioButton}
        </div>
      ) : hasText && (
        <div>
          <p className="inline-block max-w-[88%] px-3.5 py-2 rounded-2xl rounded-tr-md bg-indigo-600/30 border border-white/10 chat-on-image chat-fs-body font-medium text-white text-left leading-relaxed whitespace-pre-wrap break-words">
            {parts.map((seg, i) => (
              <Fragment key={i}>
                {i > 0 && (seg.type === 'action' || parts[i - 1].type === 'action') ? '\n' : ''}
                {seg.type === 'action' ? <span className="chat-fs-action font-normal text-indigo-100/85">{actionWrap(seg.value)}</span> : seg.value.trim()}
              </Fragment>
            ))}
          </p>
        </div>
      )}
      {isLastChar && latestResponseAudios.length >= 2 && (
        <button
          onClick={() => isPlayingAll ? onStopAll() : onPlayAll(latestResponseAudios)}
          className={`mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border transition-colors ${isPlayingAll ? 'bg-red-600/20 hover:bg-red-600/30 border-red-600/40' : 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-600/40'}`}
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill={isPlayingAll ? '#fca5a5' : '#6ee7b7'}>
            {isPlayingAll
              ? <><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></>
              : <polygon points="5 3 19 12 5 21 5 3" />}
          </svg>
          <span className={`text-[11px] font-medium ${isPlayingAll ? 'text-red-200' : 'text-emerald-200'}`}>
            {isPlayingAll ? t('chat.playAllStop', { defaultValue: '중지' }) : t('chat.playAll', { defaultValue: '전체 재생' })}
          </span>
        </button>
      )}
    </div>
  )
})

// 메시지 한 개를 렌더링하는 메모이즈된 컴포넌트.
// 부모(Chat) 리렌더에 의한 입력 lag를 차단하기 위해 React.memo로 감싸 불필요한 재렌더를 막는다.
const MessageBubble = memo(function MessageBubble({
  msg,
  msgIdx,
  isConsecutive,
  showTime,
  profileUrl,
  characterName,
  isLastChar,
  latestResponseAudios,
  isPlayingAll,
  isThisPlayingAudio,
  onLightbox,
  onPlayAudio,
  onStopAudio,
  onSetBackground,
  onPlayAll,
  onStopAll,
  onAppear,
  t,
}) {
  // 라이브 스트리밍: 서버가 delta 이벤트로 content를 점진적으로 갱신하므로 별도 자모 애니메이션 불필요.
  // 새 버블이 등장할 때 부모에게 알려 스크롤 따라가기.
  const isStreamingBubble = msg._streaming === true
  useEffect(() => {
    if (isStreamingBubble && onAppear) onAppear()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreamingBubble])

  const segments = useMemo(() => {
    if (msg.role !== 'CHARACTER' && msg.role !== 'USER') return null
    return parseMessageSegments(msg.content || '', msg.role)
  }, [msg.content, msg.role])

  if (msg.kind === 'call_end') return <CallEndedMark msg={msg} t={t} />
  if (msg.role === 'NARRATION') {
    return (
      <div className="flex justify-center my-4">
        <div className="bg-gray-900/70 backdrop-blur-sm border border-gray-700/50 rounded-xl px-4 py-2 max-w-[85%]">
          <p className="chat-fs-note text-gray-400 text-center italic leading-relaxed">{msg.content || ''}</p>
        </div>
      </div>
    )
  }

  if (msg.role === 'GIFT') {
    return (
      <div className="flex justify-center my-4">
        <div className="bg-pink-900/30 backdrop-blur-sm border border-pink-700/40 rounded-xl px-4 py-3 max-w-[85%] flex items-center gap-3">
          {msg.giftImageUrl && (
            <div className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 bg-gray-800">
              <img src={msg.giftImageUrl} alt={msg.giftName || ''} className="w-full h-full object-cover" />
            </div>
          )}
          <div className="text-xs text-pink-200 leading-relaxed">
            <span className="text-pink-300">🎁 </span>
            <span className="text-pink-100 font-medium">{msg.giftName || ''}</span>
            <span className="text-pink-300/80">{josaAfter(msg.giftName, t('chat2.giftSent'))}</span>
          </div>
        </div>
      </div>
    )
  }

  if (msg.role === 'GENERATED_IMAGE') {
    if (msg.status === 'PENDING' || msg.status === 'RETRYING' || !msg.content) {
      return (
        <div className="flex justify-center mt-3">
          <div className="max-w-[75%] rounded-2xl overflow-hidden bg-gray-800/60 flex flex-col items-center justify-center py-10 px-6">
            <div className="animate-spin w-8 h-8 border-2 border-purple-400 border-t-transparent rounded-full mb-3" />
            <span className="text-[13px] text-gray-400">{msg.status === 'RETRYING' ? t('chat.retryingImage') : t('chat.generatingImage')}</span>
          </div>
        </div>
      )
    }
    return (
      <div className="flex justify-center mt-3">
        <div className="max-w-[75%] rounded-2xl overflow-hidden relative" onClick={() => onLightbox(msg.content)}>
          <img src={msg.content} alt="" className="w-full object-cover cursor-pointer" loading="lazy" />
          <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 flex items-center justify-center">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              <line x1="11" y1="8" x2="11" y2="14" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); onSetBackground(msg.content) }}
            className="absolute bottom-2 right-2 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/60 text-white/80 hover:text-white text-[11px]"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            {t('gallery.changeBg')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex ${msg.role === 'USER' ? 'justify-end' : 'justify-start'} ${isConsecutive ? '' : 'mt-3'}`}>
      {msg.role === 'CHARACTER' && (
        <div className="w-7 flex-shrink-0 mr-2">
          {!isConsecutive ? (
            <div className="w-7 h-7 rounded-full bg-gray-800 overflow-hidden cursor-pointer" onClick={() => profileUrl && onLightbox(profileUrl)}>
              {profileUrl ? <img src={profileUrl} alt="" className="w-full h-full object-cover avatar-crop" /> : <div className="w-full h-full flex items-center justify-center text-gray-600 text-[10px]">?</div>}
            </div>
          ) : null}
        </div>
      )}
      <div className="max-w-[75%]">
        {msg.role === 'CHARACTER' && !isConsecutive && <p className="text-xs text-gray-400 mb-1 font-medium">{characterName}</p>}
        {msg.feedImage && (
          <div className="mb-1.5 rounded-2xl rounded-tr-none overflow-hidden">
            <img src={msg.feedImage} alt="" className="w-full aspect-square object-cover" loading="lazy" />
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <div className={`chat-fs-bubble leading-relaxed px-3.5 py-2.5 whitespace-pre-wrap ${msg.role === 'USER' ? 'bg-indigo-600 text-white rounded-2xl rounded-tr-none' : 'bg-gray-800/80 text-gray-100 rounded-2xl rounded-tl-none'}`}>
            {segments && segments.map((seg, i) => (
              <span key={i}>
                {i > 0 && '\n\n'}
                {seg.type === 'action' ? (
                  <span className={`italic ${msg.role === 'USER' ? 'text-indigo-200/70' : 'text-gray-400/80'}`}>
                    {seg.value}
                  </span>
                ) : (
                  seg.value
                )}
              </span>
            ))}
          </div>
          {msg.role === 'CHARACTER' && msg.audioUrl && (
            <button
              onClick={() => isThisPlayingAudio ? onStopAudio() : onPlayAudio(msg.audioUrl, msgIdx)}
              className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-full bg-gray-800/60 hover:bg-gray-700/60 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {isThisPlayingAudio ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="white"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="white"><polygon points="5 3 19 12 5 21 5 3" /></svg>
              )}
            </button>
          )}
        </div>
        {isLastChar && latestResponseAudios.length >= 2 && (
          <button
            onClick={() => isPlayingAll ? onStopAll() : onPlayAll(latestResponseAudios)}
            className={`mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border transition-colors ${isPlayingAll ? 'bg-red-600/20 hover:bg-red-600/30 border-red-600/40' : 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-600/40'}`}
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {isPlayingAll ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="#f87171"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
            )}
            <span className={`text-[10px] font-medium ${isPlayingAll ? 'text-red-400' : 'text-emerald-400'}`}>{isPlayingAll ? t('chat.playAllStop', { defaultValue: '중지' }) : t('chat.playAll', { defaultValue: '전체 재생' })}</span>
          </button>
        )}
        {showTime && <p className={`text-[10px] text-gray-600 mt-1 px-1 ${msg.role === 'USER' ? 'text-right' : ''}`}>{formatChatTime(msg.createdAt)}</p>}
        {msg.affinityUp && <p className="text-[11px] text-pink-400 mt-1 px-1">{t('chat.affinityUp', { name: characterName })}</p>}
      </div>
    </div>
  )
})

// 같은 메시지는 항상 같은 이미지를 고르도록 createdAt+index 시드로 후보 중 하나 선택.
function pickSeeded(candidates, msg, i) {
  if (candidates.length === 1) return candidates[0]
  const seed = String(msg.createdAt || '') + '|' + i
  let h = 0
  for (let s = 0; s < seed.length; s++) h = ((h << 5) - h + seed.charCodeAt(s)) | 0
  return candidates[Math.abs(h) % candidates.length]
}

// 흥분 장면 다시보기 — 장면 = 일반 → AROUSED_* 로 넘어간 CHARACTER 말풍선(start)부터, 감정이 다시 일반으로
// 돌아온 CHARACTER 말풍선 직전(end, exclusive)까지. 감정 없는 이어지는 말풍선은 직전 장면에 속한다.
// 유저·나레이션 말풍선은 비교에서 건너뜀. 끝나지 않은 장면은 end = messages.length.
function findArousedScenes(messages) {
  const scenes = []
  let cur = null
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (m?.role !== 'CHARACTER' || !m.emotion) continue
    const aroused = isArousedEmotion(m.emotion)
    if (aroused && !cur) cur = { start: i }
    else if (!aroused && cur) { scenes.push({ ...cur, end: i }); cur = null }
  }
  if (cur) scenes.push({ ...cur, end: messages.length })
  return scenes
}
// 음성 끝난 뒤 다음 말풍선까지 공백, 음성 없는 말풍선은 글자 수 비례(읽는 시간) 대기
const REPLAY_GAP_MS = 600
function replayReadMs(text) {
  const len = String(text || '').replace(/\s+/g, '').length
  return Math.min(8000, Math.max(2000, 1200 + len * 70))
}

export default function Chat() {
  const { id } = useParams()
  const { pingBurst } = useReadSync(id)
  const navigate = useNavigate()
  const [conversation, setConversation] = useState(null)
  const [situationCards, setSituationCards] = useState([])
  // 상황극 카드 목록 로드 — VN 진입 아이콘 노출 판단용 (있을 때만 아이콘 표시).
  useEffect(() => {
    const cid = conversation?.characterId
    if (!cid) return
    api.get(`/characters/${cid}/situation-cards`)
      .then(({ cards }) => setSituationCards(Array.isArray(cards) ? cards : []))
      .catch(() => setSituationCards([]))
  }, [conversation?.characterId])
  const [messages, setMessages] = useState([])
  // 첫 등장 프롤로그 연출 — 유저가 첫 메시지를 보내기 전까지 진입할 때마다 재생 (PrologueOverlay)
  const [prologue, setPrologue] = useState(null)
  // FULL 모드 채팅창 상단이 상단 overlay(상태 패널·액션 버튼)와 겹치지 않도록 overlay 하단 위치를 잰다
  const topOverlayRef = useRef(null)
  const [topOverlayBottom, setTopOverlayBottom] = useState(0)
  // 채팅 스타일 토글 상태 — { styles: [{id, unlocked, disabled, ...}], hasNewStyle: bool }
  const [chatStyles, setChatStyles] = useState(null)
  // 렌더 페이지네이션 — 처음엔 최근 PAGE_SIZE개만 DOM에 그려서 입력 lag 차단
  const PAGE_SIZE = 50
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const scrollContainerRef = useRef(null)
  const topSentinelRef = useRef(null)
  // 서버 히스토리 페이지네이션 — 초기엔 최근 PAGE_SIZE개만 받고, 위로 스크롤 시 이전 청크를 서버에서 로드.
  // windowStartRef = 현재 로드된 window의 raw 배열 절대 시작 인덱스(서버 before 커서로 사용).
  const [hasMoreBefore, setHasMoreBefore] = useState(false)
  const windowStartRef = useRef(0)
  const loadingOlderRef = useRef(false)
  // 이전 청크를 앞에 붙이면 스크롤 기준점이 통째로 밀린다. 붙이기 직전의 높이/위치를 담아두고
  // DOM 반영 직후(useLayoutEffect)에 보정한다. rAF 로 미루면 한 프레임 튀어 보인다.
  const scrollRestoreRef = useRef(null)
  // 위 보정과 하단 자동 스크롤이 같은 messages 변경에 동시에 걸린다. 이 플래그가 서 있으면
  // 하단 스크롤을 한 번 건너뛴다 — 없으면 과거 대화를 불러오자마자 맨 아래로 튕긴다.
  const skipAutoScrollRef = useRef(false)
  // 채팅창에 렌더되는 메시지 role — 초기 로드/이전 청크 로드에서 동일하게 필터링.
  // 이미지 생성으로 만든 것(generatedImageId)은 갤러리에서만 본다. 선물·프롤로그 이미지는 채팅에 그대로 나온다.
  const isRenderable = (m) =>
    ['CHARACTER', 'USER', 'GENERATED_IMAGE', 'NARRATION', 'GIFT'].includes(m.role) && !m.generatedImageId
  const [input, setInput] = useState('')
  const textareaRef = useRef(null)
  const [sending, setSending] = useState(false)
  const [showTyping, setShowTyping] = useState(false)
  const [currentEmotion, setCurrentEmotion] = useState('NEUTRAL')
  const [lightboxUrl, setLightboxUrl] = useState(null)
  const [showPushPrompt, setShowPushPrompt] = useState(false)
  // 본인인증 유도 모달: Safety ON 상태에서 유저가 성적 시도를 감지했을 때 (세션당 1회).
  const [showAdultVerifyPrompt, setShowAdultVerifyPrompt] = useState(false)
  // 마스크 부족 모달 — actionType: 'message' | 'image' | 'tts'
  const [insufficientMasksFor, setInsufficientMasksFor] = useState(null)
  const [showGallery, setShowGallery] = useState(false)
  const [attachedFeed, setAttachedFeed] = useState(null)
  // 여기서부터 다시 — 길게 누르기 메뉴 / 확인 창 / 수정 후 다시 보내기 대기 (서버 lib/chatRewind.js)
  const [rewindMenu, setRewindMenu] = useState(null) // { msg, regenerate, resend }
  const [rewindConfirm, setRewindConfirm] = useState(null) // { mode: 'regenerate' | 'resend', msg }
  const [resendDraft, setResendDraft] = useState(null) // { msg } — 입력창에 채워 두고, 보내면 이 메시지부터 지운다
  const [infoToast, setInfoToast] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  // 영상 언락 — Set of characterImageId (per-image, 1:1)
  const [videoUnlockedImageIds, setVideoUnlockedImageIds] = useState(new Set())
  const [unlockingVideo, setUnlockingVideo] = useState(false)
  // 본 이미지 marked 추적 — 중복 호출 방지 (per session)
  const markedSeenRef = useRef(new Set())
  // read polling burst 윈도우 종료 시각(ms). send() 호출 시 + 60초로 갱신.
  // heartbeat useEffect의 5초 interval이 이 값을 보고 그 동안만 read 호출.
  // 채팅방 전체 배경 — 유저가 갤러리에서 선택. AI가 덮어쓰지 않음.
  const [backgroundImage, setBackgroundImage] = useState(null)
  // 캐릭터 표정 sprite 뒤 backdrop — AI가 scene에 따라 자동 선택. 채팅방 배경과 독립.
  const [spriteBackgroundImage, setSpriteBackgroundImage] = useState(null)
  // 사진 생성은 채팅과 별개로 돈다 — 상단 안내만 띄우고 결과는 갤러리에 저장된다. 방을 나갔다 와도 이어서 확인한다.
  const [requestingImage, setRequestingImage] = useState(false)
  const [imageJob, setImageJob] = useState(null) // { id, conversationId, startedAt }
  const [savedImage, setSavedImage] = useState(null) // 방금 완성된 이미지 { url, loaded } — 상단에 잠깐 보여준다
  const generatingImage = requestingImage || !!imageJob
  const [showGalleryTooltip, setShowGalleryTooltip] = useState(false)
  const [galleryTooltipText, setGalleryTooltipText] = useState('')
  const [showImageGenModal, setShowImageGenModal] = useState(false)
  const [imageGenAgreed, setImageGenAgreed] = useState(false)
  const [showSelfieModal, setShowSelfieModal] = useState(false)
  const [previewFeedImages, setPreviewFeedImages] = useState([])
  const [characterStatus, setCharacterStatus] = useState(null)
  const [showStatusPanel, setShowStatusPanel] = useState(true)
  const [showInputButtons, setShowInputButtons] = useState(true)
  const [showReport, setShowReport] = useState(false)
  // 장기기억(LTM) 슬롯 — 책 버튼 색 결정에 used/count 사용. 모달이 갱신할 때마다 onUpdate로 반영.
  const [showMemoryModal, setShowMemoryModal] = useState(false)
  const [memorySnapshot, setMemorySnapshot] = useState(null) // { slot:{used,count,capReached} }
  const [showMemoryCapacityNotice, setShowMemoryCapacityNotice] = useState(false)
  const memoryCapacityNoticeShownRef = useRef(false)
  const memoryRefreshTimersRef = useRef([])
  const [showCallChooser, setShowCallChooser] = useState(false)
  // null 이면 통화 닫힘. 'continue' 채팅을 이어받는 통화 / 'separate' 채팅과 상관없는 통화.
  const [activeCallMode, setActiveCallMode] = useState(null)
  const [voiceMode, setVoiceMode] = useState(false)
  // Safety Mode: true=SFW 유지(기본), false=NSFW 허용. 인증된 유저만 OFF 가능.
  const [safetyMode, setSafetyMode] = useState(true)
  // 추천답변 {question, normal, sexual} — 유저 차례(마지막이 캐릭터 발화)일 때 마지막 버블 아래 노출
  const [suggestedReplies, setSuggestedReplies] = useState(null)
  // 채팅 설정의 추천답변 on/off (per conversation, 기본 ON)
  const [suggestedRepliesEnabled, setSuggestedRepliesEnabled] = useState(true)
  const [safetyConfirmVisible, setSafetyConfirmVisible] = useState(false)
  // 표정 sprite 출력 모드: 'FULL' | 'BUBBLE'(기본) | 'OFF'. 설정 페이지에서 변경.
  const [spriteMode, setSpriteMode] = useState('BUBBLE')
  // 자막 끄기 (FULL 모드 전용) — 대사 오버레이·검은 그라데이션만 숨기고 표정 이미지/영상·음성·입력창은 그대로.
  // 화면을 길게 누르는 동안만 대사를 잠깐 보여준다(captionPeek). 대화방별로 localStorage 에 기억.
  // 메시지 리스트는 언마운트하지 않고 opacity 로만 숨긴다 — 스크롤·스트리밍 상태가 끊기지 않게.
  const captionsKey = `pesona_captions_hidden_${id}`
  const [captionsHidden, setCaptionsHidden] = useState(() => {
    try { return localStorage.getItem(captionsKey) === '1' } catch { return false }
  })
  const [captionPeek, setCaptionPeek] = useState(false)
  const [showCaptionsHint, setShowCaptionsHint] = useState(false)
  const captionPeekTimerRef = useRef(null)
  // 같은 컴포넌트로 다른 대화방에 들어오면 그 방의 설정으로 다시 읽는다
  useEffect(() => {
    try { setCaptionsHidden(localStorage.getItem(captionsKey) === '1') } catch { setCaptionsHidden(false) }
    setCaptionPeek(false)
  }, [captionsKey])
  // 켤 때만 "길게 누르면 보인다" 안내를 잠깐 띄운다
  useEffect(() => {
    if (!showCaptionsHint) return
    const tid = setTimeout(() => setShowCaptionsHint(false), 2500)
    return () => clearTimeout(tid)
  }, [showCaptionsHint])
  useEffect(() => () => clearTimeout(captionPeekTimerRef.current), [])
  const toggleCaptions = useCallback(() => {
    const next = !captionsHidden
    try {
      if (next) localStorage.setItem(captionsKey, '1')
      else localStorage.removeItem(captionsKey)
    } catch { /* 저장 실패해도 이번 세션 동안은 유지 */ }
    setCaptionsHidden(next)
    setShowCaptionsHint(next)
    setCaptionPeek(false)
  }, [captionsHidden, captionsKey])
  const startCaptionPeek = useCallback(() => {
    clearTimeout(captionPeekTimerRef.current)
    captionPeekTimerRef.current = setTimeout(() => setCaptionPeek(true), 250)
  }, [])
  const endCaptionPeek = useCallback(() => {
    clearTimeout(captionPeekTimerRef.current)
    setCaptionPeek(false)
  }, [])
  const [chatModel, setChatModel] = useState('ADVANCED') // 'BASIC' (Mistral) | 'ADVANCED' (Grok 4.3)
  const [showModelSheet, setShowModelSheet] = useState(false)
  const [excitedTooltipVisible, setExcitedTooltipVisible] = useState(false)
  const prevExcitedRef = useRef(false)
  const voiceButtonRef = useRef(null)
  const excitedTooltipRef = useRef(null)
  const [generatingTTS, setGeneratingTTS] = useState(false)
  const [playingAudioIdx, setPlayingAudioIdx] = useState(null)
  const audioRef = useRef(null)
  const audioQueueRef = useRef([])
  const isPlayingQueueRef = useRef(false)
  // 전면 광고가 떠 있는 동안 true — 음성 재생을 광고가 닫힐 때까지 보류한다.
  const adBlockingRef = useRef(false)
  const playbackTimeoutRef = useRef(null)
  // 라이브 큐: 다음 애니메이션이 시작될 시각(ms 타임스탬프). 새 버블은 이 시각까지 대기.
  const nextAnimStartRef = useRef(0)
  const [isPlayingAll, setIsPlayingAll] = useState(false)
  const [errorToast, setErrorToast] = useState(null)
  const errorTimerRef = useRef(null)
  const pushPromptShownRef = useRef(false)
  const adultVerifyPromptShownRef = useRef(false)
  const messagesEndRef = useRef(null)
  // 추천 답변 박스는 입력 구역 안에 있어 그만큼 입력 구역이 높아진다. 높이를 재서 대화 구역 하단 여백에 더한다.
  const [suggestPanelH, setSuggestPanelH] = useState(0)
  const suggestPanelRef = useCallback((el) => {
    if (!el) return
    const measure = () => setSuggestPanelH(el.offsetHeight + 8) // 8 = 박스 아래 간격(mb-2)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      observer.disconnect()
      setSuggestPanelH(0)
    }
  }, [])
  // 박스가 나타날 때 맨 아래를 보고 있었으면 마지막 말풍선이 박스에 가리지 않게 같이 올린다.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current
    if (!el || !suggestPanelH) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < suggestPanelH + 80) el.scrollTop = el.scrollHeight
  }, [suggestPanelH])
  const initialLoadRef = useRef(true)
  const token = useStore((s) => s.token)
  const user = useStore((s) => s.user)
  const setUser = useStore((s) => s.setUser)
  const subscriptionTier = useStore((s) => s.subscription?.tier) || 'FREE'

  const canCallUnlimited = subscriptionTier === 'LIGHT' || user?.role === 'ADMIN'
  const remainingFreeCalls = user?.freeCallUses ?? 0
  // FREE 티어 한정 — 무료 횟수가 남아있을 때만 강조 (LIGHT/ADMIN은 의미 없음)
  const showFreeCallBadge = !canCallUnlimited && remainingFreeCalls > 0
  // 2026-12-26 업데이트 안내 — 채팅방에 들어오면 통화 버튼 → 기억 버튼 순으로 한 번씩 강조한다 (기기당 1회).
  // 목소리 없는 캐릭터 방에선 통화 안내를 건너뛰고, 다음에 목소리 있는 방에 들어오면 그때 보여 준다.
  const [featureTip, setFeatureTip] = useState(null) // null | 'call' | 'memory'
  const featureTipSeen = (key) => { try { return localStorage.getItem(FEATURE_TIP_KEYS[key]) === '1' } catch { return true } }
  const dismissFeatureTip = (key) => {
    try { localStorage.setItem(FEATURE_TIP_KEYS[key], '1') } catch { /* 저장 실패 시 이번 화면에서만 닫힘 */ }
    setFeatureTip(key === 'call' && !featureTipSeen('memory') ? 'memory' : null)
  }
  // 무료 보이스 채팅 잔여 횟수 — FREE 티어 한정, voiceWithChat 사용 시 +4 마스크 면제
  const remainingFreeVoiceUses = user?.freeVoiceUses ?? 0
  const canUseFreeVoice = subscriptionTier === 'FREE' && remainingFreeVoiceUses > 0
  const handleCallClick = async () => {
    // 통화 진입 전 Play Store 업데이트 체크 — 새 버전이 있으면 IMMEDIATE 풀스크린 업데이트 UI 트리거.
    // 유저가 업데이트를 수락하면 앱이 재시작되어 이 코드는 반환되지 않고, 거부/실패 시 UPDATE_REQUIRED throw.
    try {
      await ensureAppUpToDate()
    } catch (err) {
      if (err?.code === 'UPDATE_REQUIRED') {
        setErrorToast(t('chat.call.updateRequired'))
        if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
        errorTimerRef.current = setTimeout(() => setErrorToast(null), 4000)
        return
      }
      // 그 외 unexpected 에러는 차단하지 않고 통과
    }
    // 탭 직후(user activation)에 마이크 권한을 먼저 확보한다. 거절해도 글로 통화할 수 있다.
    await ensureMicPermission().catch(() => {})
    setShowCallChooser(true)
  }
  const { t } = useTranslation()

  // 캐릭터가 흥분 상태로 진입할 때 음성 버튼 위에 "목소리 켜보세요" 툴팁 표시. 빠져나오면 자동 닫힘.
  // 음성 턴의 ~80% 가 흥분 모드라 여기가 음성 전환의 핵심 지점. 이미 켜져 있거나 보이스 없는 캐릭터면 띄우지 않고,
  // 버튼이 접혀 있으면 안 보이므로 펼쳐준다 (FULL 모드는 상단 패널, 그 외는 입력창 액션 메뉴).
  useEffect(() => {
    const isExcited = !!characterStatus?.isExcited
    if (!prevExcitedRef.current && isExcited) {
      if (!voiceMode && conversation?.character?.voiceId) {
        if (spriteMode === 'FULL') setShowStatusPanel(true)
        else setShowInputButtons(true)
        setExcitedTooltipVisible(true)
      }
    } else if (prevExcitedRef.current && !isExcited) {
      setExcitedTooltipVisible(false)
    }
    prevExcitedRef.current = isExcited
  }, [characterStatus?.isExcited])

  // 툴팁이 떠 있는 동안 화면의 다른 부분을 터치하면 닫힘 (버튼·툴팁 자체 터치는 유지)
  useEffect(() => {
    if (!excitedTooltipVisible) return
    const handleOutside = (e) => {
      if (voiceButtonRef.current?.contains(e.target)) return
      if (excitedTooltipRef.current?.contains(e.target)) return
      setExcitedTooltipVisible(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('touchstart', handleOutside)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('touchstart', handleOutside)
    }
  }, [excitedTooltipVisible])

  // 페이지 이탈 시 사운드 재생 정리
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
      if (playbackTimeoutRef.current) {
        clearTimeout(playbackTimeoutRef.current)
        playbackTimeoutRef.current = null
      }
      audioQueueRef.current = []
      isPlayingQueueRef.current = false
    }
  }, [])

  // 렌더 페이지네이션 — 최근 visibleCount개만 DOM에 그림
  const visibleStart = Math.max(0, messages.length - visibleCount)
  const visibleMessages = useMemo(() => messages.slice(visibleStart), [messages, visibleStart])

  // 위로 스크롤 시 더 로드 (스크롤 위치 보존)
  // 1) 로드된 메시지 중 아직 안 그린 게 있으면 그것부터 노출(네트워크 X)
  // 2) 다 그렸는데 서버에 이전 청크가 더 있으면 서버에서 fetch해 앞에 prepend
  const loadMore = useCallback(async () => {
    const container = scrollContainerRef.current
    if (!container) return
    const markRestore = () => {
      scrollRestoreRef.current = { prevHeight: container.scrollHeight, prevTop: container.scrollTop }
    }

    if (visibleStart > 0) {
      markRestore()
      setVisibleCount((c) => Math.min(messages.length, c + PAGE_SIZE))
      return
    }

    if (!hasMoreBefore || loadingOlderRef.current) return
    loadingOlderRef.current = true
    try {
      const { conversation: conv } = await api.get(
        `/conversations/${id}/messages?limit=${PAGE_SIZE}&before=${windowStartRef.current}`
      )
      windowStartRef.current = conv.messageWindowStart ?? 0
      setHasMoreBefore(!!conv.hasMoreBefore)
      const older = (conv.messages || []).filter(isRenderable)
      if (older.length) {
        markRestore()
        skipAutoScrollRef.current = true
        setMessages((prev) => [...older, ...prev])
        setVisibleCount((c) => c + older.length)
      }
    } catch {
      // 이전 청크 로드 실패는 조용히 무시 (다음 스크롤에서 재시도)
    } finally {
      loadingOlderRef.current = false
    }
  }, [visibleStart, messages.length, hasMoreBefore, id])

  // 앞쪽에 메시지가 붙어 늘어난 높이만큼 스크롤을 내려, 보고 있던 메시지를 제자리에 붙잡아 둔다.
  useLayoutEffect(() => {
    const pending = scrollRestoreRef.current
    if (!pending) return
    scrollRestoreRef.current = null
    const container = scrollContainerRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight - pending.prevHeight + pending.prevTop
  }, [messages, visibleCount])

  useEffect(() => {
    // 로컬에 안 그린 게 남았거나(visibleStart>0), 서버에 이전 청크가 더 있으면 옵저버 부착.
    if (visibleStart === 0 && !hasMoreBefore) return
    const sentinel = topSentinelRef.current
    if (!sentinel) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) loadMore()
    }, { threshold: 0, root: scrollContainerRef.current, rootMargin: '200px 0px 0px 0px' })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [visibleStart, hasMoreBefore, loadMore])

  // 최근 응답의 마지막 CHARACTER 인덱스 + 해당 응답의 audioUrl 목록
  const { lastCharIdx, latestResponseAudios } = useMemo(() => {
    let lastUserIdx = -1
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'USER') { lastUserIdx = i; break }
    }
    let lastChar = -1
    const audios = []
    for (let i = lastUserIdx + 1; i < messages.length; i++) {
      if (messages[i].role === 'CHARACTER') {
        lastChar = i
        if (messages[i].audioUrl) audios.push(messages[i].audioUrl)
      }
    }
    return { lastCharIdx: lastChar, latestResponseAudios: audios }
  }, [messages])

  // 마지막 내 메시지 — 아래에 "수정" 버튼을 바로 보이게 단다 (예전 메시지는 길게 누르기).
  const lastUserIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'USER') return i
    return -1
  }, [messages])

  // 메시지별 "다시 받기"(캐릭터 응답) / "다시 보내기"(내 메시지) 가능 여부 — 서버 lib/chatRewind.js 와 같은 규칙.
  // 선제 메시지·통화 메시지·첫 메시지·선물·이미지에는 달지 않는다.
  const rewindableAt = useCallback((idx) => {
    const none = { regenerate: false, resend: false }
    const m = messages[idx]
    if (!m || !m.createdAt || m._streaming || m.kind || m.proactive) return none
    if (m.role === 'USER') return { regenerate: false, resend: true }
    if (m.role !== 'CHARACTER' && m.role !== 'NARRATION') return none
    for (let i = idx - 1; i >= 0; i--) {
      const prev = messages[i]
      if (prev.role === 'USER') return { regenerate: !prev.kind && !!prev.createdAt, resend: false }
      if ((prev.role !== 'CHARACTER' && prev.role !== 'NARRATION') || prev.kind || prev.proactive) return none
    }
    return none
  }, [messages])

  // 모달/오버레이 뒤로가기 처리
  useBackHandler(!!lightboxUrl, () => setLightboxUrl(null))
  useBackHandler(showPushPrompt, () => setShowPushPrompt(false))
  useBackHandler(showAdultVerifyPrompt, () => setShowAdultVerifyPrompt(false))
  useBackHandler(showGallery, () => setShowGallery(false))
  useBackHandler(showImageGenModal, () => setShowImageGenModal(false))
  useBackHandler(showSelfieModal, () => setShowSelfieModal(false))
  useBackHandler(showReport, () => setShowReport(false))
  useBackHandler(showModelSheet, () => setShowModelSheet(false))
  // 메뉴 → 확인 창은 한 흐름이라 뒤로가기 기록 하나를 같이 쓴다. 따로 걸면 메뉴가 닫히며 부르는
  // history.back() 의 popstate 가 방금 열린 확인 창까지 닫아 버린다.
  useBackHandler(!!rewindMenu || !!rewindConfirm, () => { setRewindMenu(null); setRewindConfirm(null) })

  const showError = (msg, duration = 3000) => {
    setErrorToast(msg)
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
    errorTimerRef.current = setTimeout(() => setErrorToast(null), duration)
  }

  // 통화 내용을 기억에 남길지 묻는 모달. 아직 답하지 않은 통화가 있는지는 서버가 안다
  // (통화 중 앱이 꺼졌어도 다음에 채팅방에 들어오면 묻는다).
  const [callMemory, setCallMemory] = useState(null) // { roomId, sessionId, status: 'ask' | 'saving' | 'failed' }
  const roomIdRef = useRef(id)
  useEffect(() => { roomIdRef.current = id }, [id])
  const checkCallMemory = useCallback(async () => {
    if (!id) return
    try {
      const { sessionId } = await api.get(`/conversations/${id}/call/memory`)
      setCallMemory(sessionId ? { roomId: id, sessionId, status: 'ask' } : null)
    } catch {
      // 확인에 실패하면 묻지 않는다 — 다음에 들어올 때 다시 확인한다.
    }
  }, [id])
  useEffect(() => { checkCallMemory() }, [checkCallMemory])

  const applyMemorySnapshot = useCallback((res) => {
    setMemorySnapshot(res)
    const notice = res?.capacityNotice
    if (!notice?.eventId || !notice?.occurredAt) return
    const today = new Date().toLocaleDateString('en-CA')
    const eventDay = new Date(notice.occurredAt).toLocaleDateString('en-CA')
    if (eventDay !== today) return
    const key = `pesona:memory-capacity-notice:${user?.id || 'user'}:${id}:${today}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, String(notice.eventId))
    } catch (_) {
      // WebView 저장소를 사용할 수 없어도 현재 세션에서는 한 번만 표시한다.
      if (memoryCapacityNoticeShownRef.current) return
    }
    memoryCapacityNoticeShownRef.current = true
    setShowMemoryCapacityNotice(true)
  }, [id, user?.id])

  const refreshMemorySnapshot = useCallback(() => {
    if (!id) return Promise.resolve()
    return api.get(`/memory/conversations/${id}`).then(applyMemorySnapshot).catch(() => {})
  }, [id, applyMemorySnapshot])

  const acceptCallMemory = async () => {
    const asked = callMemory
    setCallMemory({ ...asked, status: 'saving' })
    try {
      const { messages: added = [] } = await api.post(`/conversations/${asked.roomId}/call/memory`, { sessionId: asked.sessionId, accept: true })
      if (roomIdRef.current !== asked.roomId) return // 기다리는 사이 다른 채팅방으로 옮겼다
      setCallMemory((cur) => (cur?.sessionId === asked.sessionId ? null : cur))
      if (added.length) {
        // 통화 종료 표시와 통화 후 장면이 채팅에 이어진다
        setMessages((prev) => [...prev, ...added])
        const last = added.at(-1)
        if (last.emotion) setCurrentEmotion(last.emotion)
        setSuggestedReplies(last.suggestedReplies || null)
      }
      refreshMemorySnapshot()
    } catch {
      setCallMemory((cur) => (cur?.sessionId === asked.sessionId ? { ...asked, status: 'failed' } : cur))
    }
  }
  const declineCallMemory = () => {
    const asked = callMemory
    setCallMemory(null)
    api.post(`/conversations/${asked.roomId}/call/memory`, { sessionId: asked.sessionId, accept: false }).catch(() => {})
  }

  // 장기기억 슬롯 스냅샷 — 책 버튼 색 결정 + 당일 capacity 삭제 안내용.
  // 모달 열 때 한 번 더 fetch하므로 실패해도 색만 부정확 — 조용히 무시.
  useEffect(() => {
    if (!id) return
    refreshMemorySnapshot()
  }, [id, refreshMemorySnapshot])

  useEffect(() => () => {
    memoryRefreshTimersRef.current.forEach(clearTimeout)
    memoryRefreshTimersRef.current = []
  }, [])

  useEffect(() => {
    initialLoadRef.current = true
    setResendDraft(null)
    api.get(`/conversations/${id}/messages?limit=${PAGE_SIZE}`).then(({ conversation: conv, seenRecords }) => {
      setConversation(conv)
      // 히스토리 페이지네이션 상태 초기화 — 이전 청크 로드용 커서/플래그.
      windowStartRef.current = conv.messageWindowStart ?? 0
      setHasMoreBefore(!!conv.hasMoreBefore)
      // 채팅 스타일 on/off 상태 — 표정 매칭 풀 + 신규 인디케이터에 사용
      if (conv?.characterId) {
        api
          .get(`/chat-styles/${conv.characterId}`)
          .then((data) => setChatStyles(data))
          .catch(() => setChatStyles(null))
      }
      if (seenRecords) {
        const unlockedIds = new Set(
          seenRecords.filter((r) => r.videoUnlockedAt).map((r) => r.characterImageId)
        )
        setVideoUnlockedImageIds(unlockedIds)
        // 이미 본 이미지는 markedSeen에 미리 채워서 중복 호출 방지
        seenRecords.forEach((r) => markedSeenRef.current.add(r.characterImageId))
      }
      setBackgroundImage(conv.backgroundImage || null)
      setSpriteBackgroundImage(conv.spriteBackgroundImage || null)
      if (conv.characterStatus) setCharacterStatus(conv.characterStatus)
      setVoiceMode(!!conv.voiceMode)
      setSafetyMode(conv.safetyMode !== false)
      setSuggestedRepliesEnabled(conv.suggestedRepliesEnabled !== false)
      setSpriteMode(['FULL', 'BUBBLE', 'BACKGROUND', 'OFF'].includes(conv.spriteMode) ? conv.spriteMode : 'BUBBLE')
      setChatModel(conv.chatModel === 'BASIC' ? 'BASIC' : 'ADVANCED')
      setMessages(conv.messages.filter(isRenderable))
      setPrologue(extractPrologue(conv.messages, { hasMoreBefore: !!conv.hasMoreBefore }))
      const lastCharMsg = [...conv.messages].reverse().find((m) => m.role === 'CHARACTER')
      if (lastCharMsg?.emotion) setCurrentEmotion(lastCharMsg.emotion)
      // 추천답변: 대화의 마지막 발화가 캐릭터일 때(=유저 차례)만 그 메시지의 suggestedReplies 노출
      const visibleTail = conv.messages.filter(isRenderable).pop()
      setSuggestedReplies(visibleTail?.role === 'CHARACTER' ? (visibleTail.suggestedReplies || null) : null)
      // 초기 로드 시 즉시 맨 아래로
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
        initialLoadRef.current = false
      })
    })
  }, [id, token, reloadKey])

  useEffect(() => {
    const el = topOverlayRef.current
    if (!el) return
    const measure = () => setTopOverlayBottom(el.offsetTop + el.offsetHeight)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [conversation])

  // 읽음 동기화는 useReadSync 로 일원화 (진입 1회 + 전송당 burst + 퇴장 keepalive).
  // 기존엔 5초 고정 간격으로 60초를 훑어 전송당 12회였다 — 실측에서 이 호출이 전체
  // invocations의 29.3%로 최대 항목이라 backoff 로 5회로 줄였다.

  useEffect(() => {
    // 이전 청크 prepend 로 인한 변경이면 하단으로 끌어내리지 않는다 (위치 보정은 useLayoutEffect 담당).
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false
      return
    }
    if (!initialLoadRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, showTyping])

  // 키보드 열림/닫힘은 index.html의 interactive-widget=resizes-content + 100dvh로 처리됨.
  // visualViewport 리스너는 키보드 애니메이션 종료 후 최신 메시지가 보이도록 스크롤만 담당.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const handleResize = () => {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      })
    }
    vv.addEventListener('resize', handleResize)
    return () => {
      vv.removeEventListener('resize', handleResize)
    }
  }, [])

  const playFromQueue = useCallback(() => {
    // 전면 광고가 떠 있는 동안에는 어떤 경로로도 재생을 시작하지 않는다
    // (큐의 1초 간격 타이머가 광고 중에 만료되어 다음 버블이 터지는 것까지 막는다).
    if (adBlockingRef.current) return
    if (isPlayingQueueRef.current) return
    if (audioQueueRef.current.length === 0) {
      setIsPlayingAll(false)
      return
    }
    const url = audioQueueRef.current.shift()
    isPlayingQueueRef.current = true
    const audio = trackVoiceAudio(new Audio(url))
    audioRef.current = audio
    const onDone = () => {
      audioRef.current = null
      // 다음 버블 재생 전 1초 공백 — 타임아웃 ID 추적해 중지 시 취소 가능
      playbackTimeoutRef.current = setTimeout(() => {
        playbackTimeoutRef.current = null
        isPlayingQueueRef.current = false
        playFromQueue()
      }, 1000)
    }
    audio.onended = onDone
    audio.onerror = onDone
    audio.play().catch(onDone)
  }, [])

  const stopAllPlayback = useCallback(() => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    if (playbackTimeoutRef.current) { clearTimeout(playbackTimeoutRef.current); playbackTimeoutRef.current = null }
    audioQueueRef.current = []
    isPlayingQueueRef.current = false
    setIsPlayingAll(false)
  }, [])

  const pacerRef = useRef(null)
  // 방을 나가거나 다른 방으로 옮기면 남은 글자 전개를 멈춘다 (답변은 이미 서버에 저장돼 있다).
  useEffect(() => () => {
    if (!pacerRef.current) return
    pacerRef.current.cancel()
    pacerRef.current = null
    setShowTyping(false)
    setSending(false)
  }, [id])

  // ── 흥분 장면 다시보기 (replay) ─────────────────────────────────────────────
  // 일반 → AROUSED_* 로 넘어간 첫 CHARACTER 말풍선부터 끝까지, 말풍선마다 배경을 그 시점 sprite(해금 영상 우선)로
  // 바꾸면서 음성을 이어 재생한다. 음성이 없는 말풍선은 글자 수에 비례한 시간만큼 머문 뒤 넘어간다.
  // replayIdx 가 null 이 아니면 재생 중 — 배경 sprite 는 latest 대신 resolveSpriteAt(replayIdx) 를 쓴다.
  const [replayIdx, setReplayIdx] = useState(null)
  const [replayProgress, setReplayProgress] = useState(null) // { step, total }
  const replayTokenRef = useRef(0)
  const replayTimerRef = useRef(null)
  const replayAudioRef = useRef(null)

  const stopReplay = useCallback(() => {
    replayTokenRef.current += 1
    clearTimeout(replayTimerRef.current)
    replayTimerRef.current = null
    if (replayAudioRef.current) {
      replayAudioRef.current.pause()
      if (audioRef.current === replayAudioRef.current) audioRef.current = null
      replayAudioRef.current = null
    }
    setReplayIdx(null)
    setReplayProgress(null)
  }, [])

  useEffect(() => () => {
    replayTokenRef.current += 1
    clearTimeout(replayTimerRef.current)
    replayAudioRef.current?.pause()
  }, [])
  // 다른 대화방으로 넘어가면 재생 중단
  useEffect(() => { stopReplay() }, [id, stopReplay])
  // 재생 중인 말풍선을 화면에 맞춘다 (자막을 꺼 둔 상태여도 길게 눌러 보면 그 위치)
  useEffect(() => {
    if (replayIdx == null) return
    const el = scrollContainerRef.current?.querySelector('[data-replay-anchor]')
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [replayIdx])

  const playAllLatestAudios = useCallback((urls) => {
    stopReplay()
    stopAllPlayback()
    setPlayingAudioIdx(null)
    audioQueueRef.current = [...urls]
    setIsPlayingAll(true)
    playFromQueue()
  }, [stopAllPlayback, playFromQueue, stopReplay])

  const startReplay = useCallback((fromIdx, toIdx) => {
    stopReplay()
    stopAllPlayback()
    setPlayingAudioIdx(null)
    const token = replayTokenRef.current
    // 대상: 장면 [fromIdx, toIdx) 안의 CHARACTER 말풍선만 (유저·나레이션·이미지·선물은 건너뜀 — 나레이션은 sprite 를
    // 바꾸지 않고 음성도 없어 몰입 화면에선 빈 화면 대기만 된다). 시작 시점 스냅샷.
    const snapshot = messages
    const steps = []
    const end = Math.min(toIdx ?? snapshot.length, snapshot.length) // 장면 끝(exclusive)
    for (let i = fromIdx; i < end; i++) {
      if (snapshot[i]?.role === 'CHARACTER') steps.push(i)
    }
    if (steps.length === 0) return
    let k = 0
    const next = () => {
      if (replayTokenRef.current !== token) return
      if (k >= steps.length) {
        setReplayIdx(null)
        setReplayProgress(null)
        return
      }
      const i = steps[k]
      k += 1
      const m = snapshot[i]
      setReplayIdx(i)
      setReplayProgress({ step: k, total: steps.length })
      const advance = (ms) => {
        if (replayTokenRef.current !== token) return
        replayTimerRef.current = setTimeout(next, ms)
      }
      if (m.audioUrl) {
        const audio = trackVoiceAudio(new Audio(m.audioUrl))
        replayAudioRef.current = audio
        audioRef.current = audio
        let finished = false
        const done = () => {
          if (finished) return
          finished = true
          if (replayAudioRef.current === audio) replayAudioRef.current = null
          if (audioRef.current === audio) audioRef.current = null
          advance(REPLAY_GAP_MS)
        }
        audio.onended = done
        audio.onerror = done
        audio.play().catch(done)
      } else {
        advance(replayReadMs(m.content))
      }
    }
    next()
  }, [messages, stopReplay, stopAllPlayback])

  // overrideText가 문자열이면 그 텍스트를 즉시 전송(추천답변 클릭 등). 아니면 입력창(input) 값 전송.
  // (onClick={send}로 이벤트가 넘어오는 경우도 문자열이 아니므로 input 경로로 처리됨)
  const send = async (overrideText) => {
    if (sending) return
    const text = (typeof overrideText === 'string' ? overrideText : input).trim()
    if (!text) return
    // 수정 후 다시 보내기 — 고른 내 메시지부터 뒤를 화면에서 먼저 지운다. 실패하면 되돌린다.
    // (추천답변 클릭처럼 overrideText 로 보내는 경우에는 대기 중이던 다시 보내기를 쓰지 않는다)
    const draft = typeof overrideText === 'string' ? null : resendDraft
    let rewindCtx = null
    if (draft) {
      const cut = indexOfMessage(messages, draft.msg)
      if (cut < 0) {
        setResendDraft(null)
        showError(t('chat.rewindStale'))
        return
      }
      rewindCtx = { mode: 'resend', msg: draft.msg, restoreMessages: messages }
      setResendDraft(null)
      setMessages((prev) => {
        const i = indexOfMessage(prev, draft.msg)
        return i >= 0 ? prev.slice(0, i) : prev
      })
    }
    stopReplay()
    const feedToSend = attachedFeed
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = ''
    setSuggestedReplies(null)
    setSending(true)
    // read burst 시작 — 응답 스트림 + 후속 메시지 도착 동안 unread 동기화.
    pingBurst()
    setAttachedFeed(null)
    setShowGalleryTooltip(false)
    const feedImage = feedToSend?.images?.[0]?.filePath || null
    const tempUserMsg = { id: Date.now(), role: 'USER', content: text, feedImage }
    setMessages((prev) => [...prev, tempUserMsg])

    setShowTyping(true)
    const confirmedUserMsg = { role: 'USER', content: text, createdAt: new Date().toISOString(), feedImage }
    const body = { content: text, chatModel }
    if (feedToSend) body.feedPostId = feedToSend.id
    if (voiceMode && character?.voiceId) body.voiceWithChat = true
    if (rewindCtx) {
      body.rewind = { mode: 'resend', target: { role: 'USER', createdAt: rewindCtx.msg.createdAt, content: rewindCtx.msg.content || '' } }
    }

    // 무료 요금제: N번째 전송이면 지금 전면 광고를 띄운다.
    // 응답 생성·TTS 는 광고 뒤에서 그대로 진행되고, 음성 재생만 광고가 닫힐 때까지 미룬다
    // (광고 소리와 캐릭터 음성이 겹치면 이미 지불한 음성 턴을 날린다).
    const adClosed = noteChatSend()
    if (adClosed) {
      adBlockingRef.current = true
      // 직전 턴 음성이나 '전체 재생'이 흐르는 중일 수 있다 — 광고가 덮는 동안 멈춰 둔다.
      const pausedAudio = audioRef.current && !audioRef.current.paused ? audioRef.current : null
      pausedAudio?.pause()
      adClosed.finally(() => {
        adBlockingRef.current = false
        if (pausedAudio && audioRef.current === pausedAudio) {
          pausedAudio.play().catch(() => {})
        } else {
          playFromQueue()
        }
      })
    }

    await performStreamRound({ body, text, tempUserMsg, confirmedUserMsg, retriesLeft: 1, rewindCtx })
  }

  // 캐릭터 응답 다시 받기 — 그 응답(과 이후 대화)을 지우고 직전 내 메시지로 다시 생성한다.
  // 과금·음성·환불은 일반 전송과 같다. 지우기는 서버가 새 응답을 저장할 때 한 번에 한다.
  const regenerate = async (msg) => {
    if (sending) return
    const list = messages
    const idx = indexOfMessage(list, msg)
    if (idx < 0) { showError(t('chat.rewindStale')); return }
    let u = -1
    for (let i = idx - 1; i >= 0; i--) {
      if (list[i].role === 'USER') { u = i; break }
    }
    if (u < 0) return
    const userMsg = list[u]
    stopReplay()
    stopAllPlayback()
    setResendDraft(null)
    setSuggestedReplies(null)
    setSending(true)
    pingBurst()
    setMessages(list.slice(0, u + 1))
    setShowTyping(true)
    const body = {
      content: userMsg.content,
      chatModel,
      rewind: { mode: 'regenerate', target: { role: msg.role, createdAt: msg.createdAt, content: msg.content || '' } },
    }
    if (voiceMode && character?.voiceId) body.voiceWithChat = true
    await performStreamRound({
      body,
      text: userMsg.content,
      // 화면에 새 유저 말풍선을 만들지 않는다 — 이미 있는 내 메시지를 그대로 쓴다.
      tempUserMsg: { id: `rewind-${Date.now()}` },
      confirmedUserMsg: userMsg,
      retriesLeft: 1,
      rewindCtx: { mode: 'regenerate', msg, restoreMessages: list },
    })
  }

  const confirmRewind = () => {
    const c = rewindConfirm
    setRewindConfirm(null)
    if (!c) return
    if (c.mode === 'regenerate') {
      regenerate(c.msg)
      return
    }
    // 다시 보내기 — 내용을 고칠 수 있게 입력창에 채운다. 보낼 때 이 메시지부터 지운다.
    setResendDraft({ msg: c.msg })
    setInput((c.msg.content || '').slice(0, 300))
    setSuggestedReplies(null)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 116) + 'px'
      el.focus()
    })
  }

  const cancelResend = () => {
    setResendDraft(null)
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = ''
  }

  const copyMessageText = async (text) => {
    const value = text || ''
    try {
      await navigator.clipboard.writeText(value)
    } catch (_) {
      // WebView 에서 clipboard API 가 막혀 있으면 임시 textarea 로 복사한다.
      const ta = document.createElement('textarea')
      ta.value = value
      ta.setAttribute('readonly', '')
      ta.style.position = 'absolute'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch (_e) { /* 복사 실패 — 조용히 넘어간다 */ }
      ta.remove()
    }
    setInfoToast(t('chat.rewindCopied'))
    setTimeout(() => setInfoToast(null), 1500)
  }

  // 한 라운드의 스트리밍 요청. mid-stream 실패 시 자기 자신을 재호출하여 자동 재시도.
  const performStreamRound = async ({ body, text, tempUserMsg, confirmedUserMsg, retriesLeft, rewindCtx = null }) => {
    // 새 라운드마다 fresh roundId — 이전 라운드의 잔여 버블과 섞이지 않게.
    const roundId = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    // 다시 받기/다시 보내기가 최종 실패하면 지웠던 대화를 화면에 되돌린다 (서버는 아무것도 지우지 않았다).
    const restoreRewind = () => {
      if (!rewindCtx) return
      setMessages(rewindCtx.restoreMessages)
      if (rewindCtx.mode === 'resend') setResendDraft({ msg: rewindCtx.msg })
    }

    // 음성은 해당 버블이 화면에 나오기 시작할 때 재생한다.
    let startedCharacters = 0
    let waitingAudios = []
    const releaseAudios = () => {
      const ready = waitingAudios.filter((a) => a.characterIndex < startedCharacters)
      if (ready.length === 0) return
      waitingAudios = waitingAudios.filter((a) => a.characterIndex >= startedCharacters)
      audioQueueRef.current.push(...ready.map((a) => a.audioUrl))
      playFromQueue()
    }

    // 받은 글을 바로 뿌리지 않고 읽기 좋은 속도로 보여준다. 같은 idx 는 기존 버블의 content 를 갱신한다.
    const showBubble = ({ idx, role, content, complete }) => {
      setMessages((prev) => {
        // 1) tempUserMsg → confirmedUserMsg 보장
        const base = prev.some((m) => m.id === tempUserMsg.id)
          ? [...prev.filter((m) => m.id !== tempUserMsg.id), confirmedUserMsg]
          : prev
        // 2) 같은 round + idx 의 기존 버블 찾아 갱신, 없으면 추가
        const existingI = base.findIndex(
          (m) => m._round === roundId && m._streamIdx === idx,
        )
        if (existingI >= 0) {
          const updated = [...base]
          updated[existingI] = {
            ...updated[existingI],
            role,
            content,
            _streaming: !complete,
          }
          return updated
        }
        return [
          ...base,
          {
            role,
            content,
            _round: roundId,
            _streamIdx: idx,
            _streaming: !complete,
          },
        ]
      })
    }
    pacerRef.current?.cancel()
    const pacer = createReplyPacer({
      speed: REPLY_SPEEDS[getReplySpeed()],
      onShow: showBubble,
      onTyping: setShowTyping,
      onCharacterStart: (n) => { startedCharacters = n + 1; releaseAudios() },
    })
    pacerRef.current = pacer

    // 실패 시 호출 — 이번 라운드 버블 제거 + 재시도 또는 에러 표시.
    const handleRoundFailure = (data) => {
      pacer.cancel()
      stopAllPlayback()
      setMessages((prev) => prev.filter((m) => m._round !== roundId))
      // 콘텐츠 차단은 모델이 거부한 결정적 실패다. 자동 재시도해도 똑같이 막히므로
      // 즉시 멈추고 이유를 알려준다 — 안내가 없으면 유저가 같은 내용을 계속 재전송한다.
      if (data?.code === 'CONTENT_BLOCKED') {
        setShowTyping(false)
        setSending(false)
        restoreRewind()
        if (rewindCtx?.mode === 'resend') setInput(text)
        showError(t('chat.errorContentBlocked'), 6000)
        return
      }
      if (retriesLeft > 0) {
        // 자동 재시도. typing indicator는 유지하여 유저에게 응답 진행 인상.
        setShowTyping(true)
        performStreamRound({ body, text, tempUserMsg, confirmedUserMsg, retriesLeft: retriesLeft - 1, rewindCtx })
      } else {
        setShowTyping(false)
        setSending(false)
        restoreRewind()
        if (rewindCtx?.mode === 'resend') setInput(text)
        showError(data?.refunded ? t('chat.errorRefunded') : t('chat.errorSend'))
      }
    }

    try {
      await api.stream(`/conversations/${id}/messages`, body, (event, data) => {
        switch (event) {
          case 'delta': {
            pacer.push(data)
            break
          }
          case 'audio': {
            // 서버 TTS 도착 — 해당 버블이 이미 나왔으면 바로, 아니면 나올 때 큐에 넣어 순차 재생
            // 광고 표시 중이면 playFromQueue 가 자체적으로 보류한다 (닫힌 뒤 이어서 재생).
            waitingAudios.push(data)
            releaseAudios()
            break
          }
          case 'voice_unavailable': {
            // 일부 음성만 실패한 경우에도 성공한 음성은 재생하고 환불 결과를 알린다.
            const message = data?.partial
              ? `${t('chat.voicePartiallyUnavailable')}${data.refundedMasks > 0 ? ` ${t('chat.voiceSurchargeRefunded')}` : ''}`
              : t('chat.voiceUnavailable')
            showError(message, 5000)
            if (data?.masks != null) setUser({ ...user, masks: data.masks })
            break
          }
          case 'done': {
            const { responseMessages } = data
            const rawCharMsgs = responseMessages.filter((m) => m.role === 'CHARACTER' || m.role === 'NARRATION')
            // 무료 보이스 사용 시 잔여 횟수 동기화 (서버 진실) — 글자가 다 나오기 전에 방을 나가도 반영되게 먼저 한다.
            if (data.consumedFreeVoice && typeof data.freeVoiceUses === 'number' && user) {
              setUser({ ...user, freeVoiceUses: data.freeVoiceUses })
            }
            pacer.finish(rawCharMsgs, () => {
              // 호감도가 오른 경우 마지막 캐릭터 메시지에 affinityUp 부착할 인덱스
              let lastCharIdxInCharMsgs = -1
              for (let i = rawCharMsgs.length - 1; i >= 0; i--) {
                if (rawCharMsgs[i].role === 'CHARACTER') { lastCharIdxInCharMsgs = i; break }
              }
              setMessages((prev) => {
                const base = prev.filter((m) => m.id !== tempUserMsg.id)
                const hasUser = base.some((m) => m === confirmedUserMsg || (m.role === 'USER' && m.content === text && m.createdAt === confirmedUserMsg.createdAt))
                const withUser = hasUser ? base : [...base, confirmedUserMsg]
                // delta로 적재된 라운드 버블에 메타데이터 병합 (_streamIdx 매칭)
                // 최종 답변에 없는 버블(서버가 걸러낸 상태값 등)은 화면에서도 지운다.
                const merged = withUser.filter((m) => !(m._round === roundId && typeof m._streamIdx === 'number' && !rawCharMsgs[m._streamIdx])).map((m) => {
                  if (m._round === roundId && typeof m._streamIdx === 'number') {
                    const final = rawCharMsgs[m._streamIdx]
                    const isLast = m._streamIdx === lastCharIdxInCharMsgs
                    return {
                      ...m,
                      role: final.role,
                      content: final.content, // delta 누락분 보정 (서버 권위)
                      emotion: final.emotion,
                      createdAt: final.createdAt,
                      audioUrl: final.audioUrl,
                      _streaming: false,
                      ...(isLast && data.affinityChange > 0 ? { affinityUp: true } : {}),
                    }
                  }
                  return m
                })
                // 라운드에 등록된 _streamIdx 들의 집합
                const seenIdx = new Set(
                  merged
                    .filter((m) => m._round === roundId && typeof m._streamIdx === 'number')
                    .map((m) => m._streamIdx),
                )
                // 스트리밍 누락분 (delta 실패 등) — 서버 응답에만 있는 메시지를 끝에 추가
                for (let i = 0; i < rawCharMsgs.length; i++) {
                  if (seenIdx.has(i)) continue
                  const final = rawCharMsgs[i]
                  const isLast = i === lastCharIdxInCharMsgs
                  merged.push({
                    ...final,
                    _round: roundId,
                    _streamIdx: i,
                    _streaming: false,
                    ...(isLast && data.affinityChange > 0 ? { affinityUp: true } : {}),
                  })
                }
                // 화면의 내 메시지 시각을 서버에 저장된 값으로 맞춘다 — "다시 보내기"가 이 시각으로 메시지를 찾는다.
                if (data.userMessageCreatedAt) {
                  for (let i = merged.length - 1; i >= 0; i--) {
                    const m = merged[i]
                    if (m === confirmedUserMsg || (m.role === 'USER' && m.content === text && m.createdAt === confirmedUserMsg.createdAt)) {
                      merged[i] = { ...m, createdAt: data.userMessageCreatedAt }
                      break
                    }
                  }
                }
                return merged
              })
              const lastCharMsg = rawCharMsgs[rawCharMsgs.length - 1]
              if (lastCharMsg?.emotion) setCurrentEmotion(lastCharMsg.emotion)
              setSuggestedReplies(data.suggestedReplies || null)
              setShowTyping(false)
              setSending(false)
              window.gtag?.('event', 'chat_message', { conversation_id: id })
              // 마이페이지에서 직접 알림을 끈 유저에게는 다시 권하지 않는다.
              if (!pushPromptShownRef.current && token && user?.pushEnabled !== false) {
                getPushPermissionStatus().then((status) => {
                  if (status === 'default') {
                    pushPromptShownRef.current = true
                    setShowPushPrompt(true)
                  }
                })
              }
              // Safety ON 상태에서 유저가 성적 시도 → 세이프티 모드를 끌 수 있음을 안내 (세션당 1회).
              // 인증 여부와 무관하게 노출. 인증 상태에 따라 CTA만 분기 (모달 UI에서 처리).
              if (
                data.userNsfwAttempt === true
                && !adultVerifyPromptShownRef.current
              ) {
                adultVerifyPromptShownRef.current = true
                setShowAdultVerifyPrompt(true)
                window.gtag?.('event', 'nsfw_attempt_detected', {
                  conversation_id: id,
                  adult_verified: user?.adultVerified ? 1 : 0,
                })
              }
              if (data.affinity !== undefined) {
                setConversation((prev) => ({ ...prev, affinity: data.affinity }))
              }
              if (data.characterStatus) {
                setCharacterStatus(data.characterStatus)
              }
              // AI가 선택한 배경은 표정 sprite의 backdrop으로만 사용 — 채팅방 자체 배경(backgroundImage)은 건드리지 않음
              if (data.spriteBackgroundImage !== undefined) {
                setSpriteBackgroundImage(data.spriteBackgroundImage)
              }
              // 기억 추출은 응답 저장 뒤 비동기로 끝난다. 잠시 뒤 슬롯/삭제 이벤트를 갱신한다.
              memoryRefreshTimersRef.current.forEach(clearTimeout)
              memoryRefreshTimersRef.current = [4000, 12000].map((delay) =>
                setTimeout(refreshMemorySnapshot, delay),
              )
            })
            break
          }
          case 'error':
            console.error('Stream error:', data)
            handleRoundFailure(data)
            break
        }
      })
    } catch (error) {
      pacer.cancel()
      console.error(error)
      // 미성년 성적 콘텐츠 검열 차단 — 재시도/환불 안내 대신 명확한 검열 메시지.
      // 되감을 메시지를 서버에서 못 찾음 — 다른 기기에서 대화가 바뀌었다. 화면을 되돌리고 새로 불러온다.
      if (rewindCtx && error.data?.code?.startsWith?.('REWIND_')) {
        setShowTyping(false)
        setSending(false)
        restoreRewind()
        setResendDraft(null)
        showError(t('chat.rewindStale'))
        setReloadKey((k) => k + 1)
        return
      }
      if (error.data?.error === 'MINOR_CONTENT_BLOCKED' || error.message === 'MINOR_CONTENT_BLOCKED') {
        setMessages((prev) => prev.filter((m) => m._round !== roundId && m.id !== tempUserMsg.id))
        restoreRewind()
        setShowTyping(false)
        setSending(false)
        showError(error.data?.warned ? t('chat.minorBlockedWarned') : t('chat.minorBlocked'), 5000)
        return
      }
      // Insufficient masks — 작성 메시지 보존 + in-context 결제 모달 노출
      if (error.message?.includes('Insufficient masks')) {
        setMessages((prev) => prev.filter((m) => m._round !== roundId && m.id !== tempUserMsg.id))
        restoreRewind()
        setShowTyping(false)
        setSending(false)
        // 다시 받기는 내 메시지를 다시 쓰는 것이라 입력창에 넣지 않는다.
        if (rewindCtx?.mode !== 'regenerate') setInput(text)
        window.gtag?.('event', 'mask_depleted', { conversation_id: id })
        setInsufficientMasksFor('message')
        return
      }
      handleRoundFailure({ refunded: true, code: error?.data?.code })
    }
  }

  useEffect(() => {
    setImageJob(readImageJob(id))
    setSavedImage(null)
  }, [id])

  useEffect(() => {
    if (!imageJob) return
    const { id: imageId, conversationId, startedAt } = imageJob
    let stopped = false
    const finish = () => {
      stopped = true
      clearInterval(poll)
      writeImageJob(conversationId, null)
      setImageJob(null)
    }
    const check = async () => {
      let status = null
      let filePath = null
      try {
        const { generatedImage: img } = await api.get(`/conversations/${conversationId}/generated-images/${imageId}/status`)
        status = img.status
        filePath = img.filePath
      } catch {
        // 일시적인 조회 실패는 다음 주기에 다시 확인
      }
      if (stopped) return
      if (status === 'COMPLETED') {
        finish()
        setSavedImage({ url: filePath, loaded: false })
      } else if (status === 'FAILED') {
        finish()
        showError(t('chat.errorImageGen'))
      } else if (Date.now() - startedAt > IMAGE_JOB_MAX_MS) {
        finish()
        showError(t('chat.imageGenTimeout'), 6000)
      }
    }
    const poll = setInterval(check, 3000)
    check()
    return () => {
      stopped = true
      clearInterval(poll)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageJob])

  useEffect(() => {
    if (!savedImage) return
    // 이미지가 실제로 보인 순간부터 3초. 못 불러오면 10초 뒤 내린다.
    const timer = setTimeout(() => setSavedImage(null), savedImage.loaded ? SAVED_IMAGE_SHOW_MS : 10000)
    return () => clearTimeout(timer)
  }, [savedImage])

  const toggleImageGenAgreed = () => {
    const next = !imageGenAgreed
    setImageGenAgreed(next)
    try {
      if (next) localStorage.setItem(imageGenAgreeKey(user?.id), '1')
      else localStorage.removeItem(imageGenAgreeKey(user?.id))
    } catch {
      // 저장소를 못 쓰면 다음에 다시 체크한다
    }
  }

  const handleGenerateImage = async ({ selfie } = {}) => {
    if (generatingImage || sending || !token) return
    setShowImageGenModal(false)
    setSavedImage(null)
    setRequestingImage(true)
    try {
      const { generatedImage } = await api.post(`/conversations/${id}/generate-image`, { selfie: !!selfie })
      const job = { id: generatedImage.id, conversationId: id, startedAt: Date.now() }
      writeImageJob(id, job)
      setImageJob(job)
    } catch (error) {
      console.error('Image generation error:', error)
      if (error.message?.includes('Insufficient masks')) {
        setInsufficientMasksFor('image')
      } else {
        showError(t('chat.errorImageGen'))
      }
    } finally {
      setRequestingImage(false)
    }
  }

  const handleGenerateTTS = async () => {
    if (generatingTTS || !token || !character?.voiceId) return
    // 마지막 CHARACTER 메시지 찾기 (나레이션 제외)
    let targetIdx = -1
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'CHARACTER') {
        // 나레이션(애스터리스크만)이 아닌 실제 대사가 있는지 확인
        const dialogue = messages[i].content?.replace(/\*[^*]+\*/g, '').trim()
        if (dialogue) { targetIdx = i; break }
      }
    }
    if (targetIdx === -1) return

    // 이미 audioUrl이 있으면 바로 재생
    if (messages[targetIdx].audioUrl) {
      playAudio(messages[targetIdx].audioUrl, targetIdx)
      return
    }

    // 원본 messages 배열에서의 인덱스 계산 (필터링된 messages와 conversation.messages 매핑)
    // Chat.jsx에서 messages는 필터링된 배열이므로, conversation.messages에서 해당 메시지의 실제 인덱스를 찾아야 함
    setGeneratingTTS(true)
    try {
      const convMessages = (await api.get(`/conversations/${id}/messages`)).conversation.messages
      // 필터링된 targetIdx의 메시지와 매칭되는 원본 인덱스
      const targetMsg = messages[targetIdx]
      let realIdx = -1
      // createdAt + content로 매칭
      for (let i = convMessages.length - 1; i >= 0; i--) {
        if (convMessages[i].role === 'CHARACTER' && convMessages[i].content === targetMsg.content && convMessages[i].createdAt === targetMsg.createdAt) {
          realIdx = i
          break
        }
      }
      if (realIdx === -1) {
        showError(t('chat.errorTTS'))
        setGeneratingTTS(false)
        return
      }

      const { audioUrl } = await api.post(`/conversations/${id}/generate-tts`, { messageIndex: realIdx })
      setMessages((prev) => prev.map((m, i) => i === targetIdx ? { ...m, audioUrl } : m))
      playAudio(audioUrl, targetIdx)
    } catch (error) {
      console.error('TTS error:', error)
      if (error.message?.includes('Insufficient masks')) {
        setInsufficientMasksFor('tts')
      } else {
        showError(t('chat.errorTTS'))
      }
    } finally {
      setGeneratingTTS(false)
    }
  }

  const playAudio = useCallback((url, idx) => {
    stopReplay()
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
    }
    const audio = trackVoiceAudio(new Audio(url))
    audioRef.current = audio
    setPlayingAudioIdx(idx)
    audio.onended = () => { setPlayingAudioIdx(null); audioRef.current = null }
    audio.onerror = () => { setPlayingAudioIdx(null); audioRef.current = null }
    audio.play().catch(() => { setPlayingAudioIdx(null); audioRef.current = null })
  }, [stopReplay])

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
    }
    setPlayingAudioIdx(null)
  }, [])

  // setBackgroundImage 호출하는 안정화된 핸들러 (MessageBubble용)
  const handleSetBackground = useCallback((imageUrl) => {
    api.put(`/conversations/${id}/background`, { backgroundImage: imageUrl })
      .then(() => setBackgroundImage(imageUrl))
      .catch(() => {})
  }, [id])

  // 순차 등장 시 새 버블이 보이게 자동 스크롤
  const handleBubbleAppear = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  // 입력창 커서 위치에 () 삽입. 선택 영역이 있으면 그 영역을 (괄호로) 감쌈.
  const handleInsertParens = useCallback(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    const start = textarea.selectionStart ?? input.length
    const end = textarea.selectionEnd ?? start
    const before = input.slice(0, start)
    const middle = input.slice(start, end)
    const after = input.slice(end)
    const newValue = `${before}(${middle})${after}`
    if (newValue.length > 300) return
    setInput(newValue)
    requestAnimationFrame(() => {
      textarea.focus()
      // 선택 영역이 있으면 닫는 괄호 다음, 없으면 괄호 안쪽에 커서 위치
      const cursorPos = end === start ? start + 1 : end + 1
      textarea.setSelectionRange(cursorPos, cursorPos)
      textarea.style.height = 'auto'
      textarea.style.height = Math.min(textarea.scrollHeight, 116) + 'px'
    })
  }, [input])

  // 추천답변 칩 클릭 → 입력창 채우기(편집 후 전송). 즉시 전송하지 않음.
  // 채팅 투어 (early return 위에 hook 호출 — Rules of Hooks)
  const tourActive = !!user && !user.onboardingState?.chatTour
  // 업데이트 안내는 첫 채팅 투어가 끝난 유저에게만 (투어 말풍선과 겹치지 않게)
  useEffect(() => {
    if (!conversation || tourActive || featureTip) return
    if (conversation.character?.voiceId && !featureTipSeen('call')) setFeatureTip('call')
    else if (!featureTipSeen('memory')) setFeatureTip('memory')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.id, tourActive])
  const tourSteps = useMemo(() => [
    { page: 'chatTour', key: 'affinity', target: '[data-onboarding-target="affinity"]', caption: t('chatTour.affinity', { name: user?.name || '' }) },
    { page: 'chatTour', key: 'voice', target: '[data-onboarding-target="voice-btn"]', caption: t('chatTour.voice') },
    ...(IMAGE_GEN_ENABLED ? [{ page: 'chatTour', key: 'imageGen', target: '[data-onboarding-target="image-gen-btn"]', caption: t('chatTour.imageGen') }] : []),
    { page: 'chatTour', key: 'gallery', target: '[data-onboarding-target="gallery-btn"]', caption: t('chatTour.gallery') },
    {
      page: 'chatTour', key: 'galleryTabs',
      target: '[data-onboarding-target="gallery-tabs"]',
      caption: t('chatTour.galleryTabs'),
      onEnter: () => setShowGallery(true),
      enterDelay: 380,
    },
    {
      page: 'chatTour', key: 'attachFeed',
      target: '[data-onboarding-target="attach-feed"]',
      caption: t('chatTour.attachFeed'),
      onEnter: () => {
        const firstFeed = document.querySelector('[data-onboarding-target="first-feed"]')
        if (firstFeed) firstFeed.click()
      },
      enterDelay: 100,
    },
    { page: 'chatTour', key: 'changeBg', target: '[data-onboarding-target="change-bg"]', caption: t('chatTour.changeBg') },
  ], [user?.name, t])

  // 최신 캐릭터 메시지에 대응하는 CharacterImage 객체 — 이미지 row만 (standalone 영상 row 제외).
  // 영상은 같은 row의 videoFilePath 필드로 따라옴 (이미지↔영상 1:1).
  // 랜덤 선택 로직과 동일한 seed를 써서 이미지와 영상이 항상 같은 row를 가리킴.
  // early return 전에 호출해야 hook order 안정.
  // resolveSpriteAt(upto) — messages[0..upto] 중 가장 최근 CHARACTER 메시지 기준. 흥분 장면 다시보기(replay)가
  // 과거 말풍선 시점의 sprite 를 그대로 재현할 때도 같은 규칙(같은 seed)을 써야 해서 함수로 뺐다.
  // allowAroused=false (Safety ON 의 현재 장면) 면 흥분 이미지는 정확 매칭·대체 어느 쪽으로도 고르지 않는다.
  const resolveSpriteAt = useMemo(() => (upto, allowAroused = true) => {
    if (!conversation) return null
    const ch = conversation.character
    if (!ch) return null
    const usable = (img) => !isVideoUrl(img.filePath) && (allowAroused || !isArousedEmotion(img.emotion))
    // 활성 스타일 풀 — chatStyles.styles 중 disabled=false.
    // chatStyles 미로딩/실패 시엔 DEFAULT 스타일만 폴백(미구매 GACHA/SHOP 스프라이트 노출 방지).
    const activeStyleIds = chatStyles?.styles
      ? new Set(chatStyles.styles.filter((s) => !s.disabled).map((s) => s.id))
      : null
    const activeStyles = activeStyleIds
      ? (ch.styles || []).filter((s) => activeStyleIds.has(s.id))
      : (ch.styles || []).filter((s) => !s.unlockMode || s.unlockMode === 'DEFAULT')
    if (!activeStyles.length) return null
    for (let i = Math.min(upto, messages.length - 1); i >= 0; i--) {
      const msg = messages[i]
      if (msg.role !== 'CHARACTER' || !msg.emotion) continue
      // 활성 스타일들의 emotion 이미지 후보 합집합 — 영상 row 제외
      const candidates = activeStyles.flatMap((style) =>
        (style.images || [])
          .filter((img) => img.emotion === msg.emotion && usable(img))
          .map((img) => ({ ...img, styleId: style.id })),
      )
      if (candidates.length === 0) continue
      return pickSeeded(candidates, msg, i)
    }
    // 매칭되는 메시지가 하나도 없으면(예: 첫 메시지 emotion이 SHY인데 SHY 이미지 미등록)
    // 최신 캐릭터 메시지 기준으로 서버와 같은 규칙의 fallback emotion을 적용 — 진입 직후 빈 화면 방지.
    // 서버는 대화 턴마다 fallback을 박지만 대화 생성 시 첫 메시지엔 적용하지 않는다.
    for (let i = Math.min(upto, messages.length - 1); i >= 0; i--) {
      const msg = messages[i]
      if (msg.role !== 'CHARACTER' || !msg.emotion) continue
      const pool = activeStyles.flatMap((style) =>
        (style.images || [])
          .filter(usable)
          .map((img) => ({ ...img, styleId: style.id })),
      )
      // 일반 표정이 한 장도 없는 캐릭터 — 빈 화면 대신 프로필 이미지 (id 없음 → seen 기록·영상 해금 대상 아님)
      if (!pool.length) return ch.profileImage && !isVideoUrl(ch.profileImage) ? { id: null, filePath: ch.profileImage } : null
      const fallback = pickFallbackEmotion(msg.emotion, [...new Set(pool.map((img) => img.emotion))])
      const candidates = pool.filter((img) => img.emotion === fallback)
      return candidates.length ? pickSeeded(candidates, msg, i) : null
    }
    return null
  }, [messages, conversation, chatStyles])
  const latestCharacterSprite = useMemo(
    () => resolveSpriteAt(messages.length - 1, safetyMode === false),
    [resolveSpriteAt, messages.length, safetyMode],
  )

  const latestCharacterSpriteUrl = latestCharacterSprite?.filePath ?? null

  // 이미지가 노출되면 갤러리에 수집 (세션 내 중복 방지). 통화 배경도 같은 규칙을 쓴다.
  const markImageSeen = useCallback((img) => {
    const imgId = img?.id
    if (!imgId || markedSeenRef.current.has(imgId)) return
    markedSeenRef.current.add(imgId)
    api.post(`/conversations/${id}/mark-image-seen`, { characterImageId: imgId }).catch(() => {
      // 실패 시 다음 번 재시도 가능하게 markedSeen에서 제거
      markedSeenRef.current.delete(imgId)
    })
  }, [id])
  useEffect(() => {
    markImageSeen({ id: latestCharacterSprite?.id })
  }, [latestCharacterSprite?.id, markImageSeen])

  // 선택된 이미지에 영상이 있고 해금됐는지 — per-image (1:1)
  // 다시보기 중이면 그 말풍선 시점의 sprite, 아니면 최신. (mark-seen·해금 버튼은 최신 기준 그대로)
  const replaySprite = useMemo(
    () => (replayIdx == null ? null : resolveSpriteAt(replayIdx)),
    [replayIdx, resolveSpriteAt],
  )
  const displaySprite = replayIdx != null ? (replaySprite || latestCharacterSprite) : latestCharacterSprite
  const hasEmotionVideo = !!displaySprite?.videoFilePath
  const isCurrentVideoUnlocked = hasEmotionVideo
    ? videoUnlockedImageIds.has(displaySprite.id)
    : false

  const activeSpriteUrl = (isCurrentVideoUnlocked && hasEmotionVideo)
    ? displaySprite.videoFilePath
    : (displaySprite?.filePath ?? null)

  // 미해금 영상 오버레이 필요 여부 — sprite 이미지는 그대로 두고 그 위에 별도 블러 영상 레이어 + CTA.
  // 다시보기 중엔 해금 바를 띄우지 않는다(해금은 최신 sprite 기준이라 재생 중 장면과 어긋남).
  const bubbleNeedsUnlock = replayIdx == null && hasEmotionVideo && !isCurrentVideoUnlocked
  // 재생 중 장면의 영상 미해금 여부 — 몰입 화면 하단의 작은 해금 버튼용
  const replayNeedsUnlock = replayIdx != null && hasEmotionVideo && !isCurrentVideoUnlocked
  const arousedScenes = useMemo(() => findArousedScenes(messages), [messages])
  const arousedSceneByStart = useMemo(() => new Map(arousedScenes.map((sc, n) => [sc.start, { ...sc, n: n + 1 }])), [arousedScenes])
  // 지금 흥분 모드인지 — 마지막 장면이 아직 안 끝났으면(end = messages.length). 이때만 액션 행에 필름 버튼.
  const inArousedMode = arousedScenes.length > 0 && arousedScenes[arousedScenes.length - 1].end === messages.length
  const [showScenePicker, setShowScenePicker] = useState(false)
  const playScene = (sc) => { setShowScenePicker(false); startReplay(sc.start, sc.end) }

  // 반환값: 'ok' | 'insufficient' | 'failed' (통화 시트가 토스트를 가려서 결과를 직접 표시한다)
  // target 미지정 = 최신 sprite. 흥분 장면 재생 중엔 그 장면의 sprite 를 넘긴다.
  const handleUnlockEmotionVideo = async (target = latestCharacterSprite) => {
    if (!target?.videoFilePath || unlockingVideo) return
    setUnlockingVideo(true)
    try {
      const res = await api.post(`/conversations/${id}/unlock-image-video`, {
        characterImageId: target.id,
      })
      setVideoUnlockedImageIds((prev) => new Set([...prev, target.id]))
      if (res.masks !== undefined) setUser({ ...user, masks: res.masks })
      return 'ok'
    } catch (err) {
      // 서버는 마스크 부족 시 402 { error: 'Insufficient masks' } 반환 → api.js가 err.message에 담는다.
      // (다른 소비 핸들러(message/image/tts)와 동일한 판정 방식)
      if (err.message?.includes('Insufficient masks')) {
        setInsufficientMasksFor('emotionVideo')
        return 'insufficient'
      } else {
        console.error('Unlock emotion video error:', err)
        showError(t('chat.errorVideoUnlock', { defaultValue: t('chat.videoUnlockFailed') }))
        return 'failed'
      }
    } finally {
      setUnlockingVideo(false)
    }
  }

  if (!conversation) {
    return <div className="flex items-center justify-center h-screen text-gray-400">{t('common.loading')}</div>
  }

  const { character } = conversation
  const currentStyle = character.styles.find((s) => s.id === conversation.currentStyleId) || character.styles[0]
  // 프로필 썸네일도 이미지 row만 (standalone 영상 row 제외)
  const profileImg = character.styles?.[0]?.images?.find((i) => i.emotion === 'NEUTRAL' && !isVideoUrl(i.filePath))
  const profileUrl = getImageUrl(character.profileImage) || getImageUrl(profileImg?.filePath)
  const onlineStatus = getCharacterOnlineStatus(character.activeHours)

  const completeTour = () => {
    setUser({
      ...user,
      onboardingState: { ...(user.onboardingState || {}), chatTour: true },
    })
    api.patch('/auth/onboarding', { key: 'chatTour' }).catch(() => {})
  }

  // 채팅 모델 변경 버튼 — FULL(전체 배경) 모드는 상단 설정 버튼 아래, 그 외 모드는 입력창 액션 메뉴 안
  const modelButton = (
    <button
      onClick={() => setShowModelSheet(true)}
      disabled={!token}
      className={`h-7 px-2 rounded-full text-[10px] font-semibold flex items-center gap-0.5 shadow transition-colors whitespace-nowrap flex-shrink-0 bg-gray-800/80 hover:bg-gray-700/80 ${
        chatModel === 'ADVANCED'
          ? 'ring-1 ring-amber-400 text-amber-300'
          : 'text-white'
      } disabled:opacity-40`}
      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
      aria-label={t('chat.modelSelectorTitle')}
      data-onboarding-target="model-btn"
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
      {chatModel === 'ADVANCED' ? t('chat.modelAdvanced') : t('chat.modelBasic')}
    </button>
  )

  // 음성 버튼 — FULL(전체 배경) 모드는 상단 채팅 모델 버튼 왼쪽, 그 외 모드는 입력창 액션 메뉴 안 (역시 모델 버튼 왼쪽)
  const voiceButton = (character.voiceId || tourActive) && (
    <div className="relative">
      {excitedTooltipVisible && characterStatus?.isExcited && (
        <div
          ref={excitedTooltipRef}
          onClick={() => voiceButtonRef.current?.click()}
          className={`absolute right-0 px-3 py-2 bg-red-600 text-white text-xs font-semibold rounded-lg shadow-lg whitespace-nowrap animate-slide-up z-30 cursor-pointer ${
            spriteMode === 'FULL' ? 'top-full mt-2' : 'bottom-full mb-2'
          }`}
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('chat.excitedVoiceTooltip')}
          <div className={`absolute right-4 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent ${
            spriteMode === 'FULL' ? 'bottom-full border-b-[6px] border-b-red-600' : 'top-full border-t-[6px] border-t-red-600'
          }`} />
        </div>
      )}
      <button
        ref={voiceButtonRef}
        onClick={() => {
          if (tourActive && !character.voiceId) return
          setExcitedTooltipVisible(false)
          setVoiceMode((v) => {
            const next = !v
            api.patch(`/conversations/${id}/voice-mode`, { enabled: next }).catch(() => {})
            return next
          })
        }}
        disabled={!token || (tourActive && !character.voiceId)}
        className={`relative h-7 pl-2 pr-2.5 rounded-full flex items-center gap-1 shadow transition-colors whitespace-nowrap ${
          voiceMode
            ? 'bg-emerald-600/90 hover:bg-emerald-500/90 text-white'
            : 'bg-gray-800/80 hover:bg-gray-700/80 text-white'
        } ${
          characterStatus?.isExcited && !voiceMode
            ? 'ring-2 ring-red-400 animate-pulse'
            : characterStatus?.isExcited
              ? 'ring-2 ring-red-400'
              : voiceMode
                ? 'ring-1 ring-emerald-300'
                : canUseFreeVoice
                  ? 'ring-2 ring-emerald-400'
                  : 'ring-1 ring-white/25'
        } disabled:opacity-40`}
        aria-pressed={voiceMode}
        aria-label={voiceMode ? t('chat.voiceBtnOn') : t('chat.voiceBtnOff')}
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        data-onboarding-target="voice-btn"
      >
        {/* 꺼진 상태도 '음소거(✕)'가 아니라 '켤 수 있는 음성'으로 읽히게 — 파동 1줄 + 라벨 + 추가요금 */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          {voiceMode && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
        </svg>
        <span className="text-[11px] font-semibold leading-none">
          {voiceMode ? t('chat.voiceBtnOn') : t('chat.voiceBtnOff')}
        </span>
        {canUseFreeVoice ? (
          <span className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-full bg-emerald-300 text-emerald-900">
            {t('chat.voiceBtnFree', { count: remainingFreeVoiceUses })}
          </span>
        ) : (
          <span className={`text-[10px] font-bold leading-none flex items-center gap-px ${voiceMode ? 'text-emerald-200' : 'text-gray-300'}`}>
            +4<MaskIcon className="text-[10px]" />
          </span>
        )}
      </button>
    </div>
  )

  // 이미지 생성 버튼 — 모든 모드에서 음성 버튼 바로 오른쪽
  const imageGenButton = IMAGE_GEN_ENABLED && (
    <button
      onClick={() => {
        setImageGenAgreed(readImageGenAgreed(user?.id))
        setShowImageGenModal(true)
        api.get(`/characters/${conversation.characterId}`).then(({ character: c }) => {
          const allImages = (c.feedPosts || []).flatMap((p) => (p.images || []).map((img) => img.filePath)).filter(Boolean)
          const shuffled = allImages.sort(() => Math.random() - 0.5)
          setPreviewFeedImages(shuffled.slice(0, 3))
        }).catch(() => {})
      }}
      disabled={generatingImage || sending || !token}
      className="w-7 h-7 rounded-full bg-gray-800/80 hover:bg-gray-700/80 disabled:opacity-40 flex items-center justify-center shadow transition-colors"
      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
      aria-label={t('chat.imageGenTitle', { name: character.name })}
      data-onboarding-target="image-gen-btn"
    >
      {generatingImage ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" className="animate-spin">
          <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeDashoffset="12" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m15.364-6.364l-2.121 2.121M8.757 15.243l-2.121 2.121m12.728 0l-2.121-2.121M8.757 8.757L6.636 6.636" />
        </svg>
      )}
    </button>
  )

  // FULL 모드 세로 배치 — 상단 overlay(상태 패널·액션 버튼) → 해금 바 → 채팅창 순으로 절대 겹치지 않게.
  // 기본은 채팅창 40% 지점 시작 + 해금 바는 그 바로 위. 상단 overlay 가 길게 내려오는 기기/상태에선
  // 해금 바가 overlay 아래로, 채팅창은 다시 그 아래로 밀린다. (채팅창 pt-10 = 40px 그라데이션 여백)
  const UNLOCK_BAR_H = 44
  const FULL_GAP = 8
  const unlockBarTop = `max(calc(40% - ${UNLOCK_BAR_H + FULL_GAP}px), ${topOverlayBottom + FULL_GAP}px)`
  const fullChatTop = bubbleNeedsUnlock
    ? `max(40%, ${topOverlayBottom + FULL_GAP + UNLOCK_BAR_H + FULL_GAP - 40}px)`
    : `max(40%, ${Math.max(0, topOverlayBottom + FULL_GAP - 40)}px)`

  // 추가 기능 토글 + 펼침 메뉴 — FULL 외 모드에서 입력창 위 별도 행 (FULL 모드는 같은 버튼들이 상단에 있다)
  const actionMenu = (
    <div className="ml-auto relative h-8 flex items-center justify-end pointer-events-auto">
      <button
        onClick={() => setShowInputButtons(true)}
        className={`w-8 h-8 rounded-full bg-gray-900/75 border border-gray-800/50 flex items-center justify-center text-gray-300 hover:text-white hover:bg-gray-800/80 transition-opacity duration-200 ${
          showInputButtons ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        aria-label={t('chat2.actionMenuOpen')}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
        </svg>
      </button>
      <div className={`absolute right-0 top-0 bg-gray-900/75 border border-gray-800/50 rounded-full pl-1.5 pr-0.5 py-0.5 flex items-center gap-1.5 origin-right transition-all duration-300 ease-out ${
        showInputButtons ? 'opacity-100 scale-x-100 pointer-events-auto' : 'opacity-0 scale-x-0 pointer-events-none'
      }`}>
      {voiceButton}
      {imageGenButton}
      {modelButton}
      <button
        onClick={() => setShowInputButtons(false)}
        className="w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:text-white hover:bg-gray-700/50 transition-colors"
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        aria-label={t('chat2.actionMenuClose')}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
      </div>
    </div>
  )

  // 추천 답변 — 입력창 바로 위, 문장마다 좌우로 꽉 찬 박스 하나씩. 직접 쓰는 중에도 유지하고, 자막을 끄면 숨긴다.
  const suggestions = [
    suggestedReplies?.question && { key: 'question', text: `💬 ${suggestedReplies.question}`, onClick: () => send(suggestedReplies.question) },
    suggestedReplies?.normal && { key: 'normal', text: suggestedReplies.normal, onClick: () => send(suggestedReplies.normal) },
    safetyMode
      ? { key: 'locked', locked: true, onClick: () => setShowAdultVerifyPrompt(true) }
      : suggestedReplies?.sexual && { key: 'sexual', sexual: true, text: suggestedReplies.sexual, onClick: () => send(suggestedReplies.sexual) },
  ].filter(Boolean)
  const showSuggestions = suggestedRepliesEnabled && suggestedReplies && suggestions.length > 0 && !sending && !(spriteMode === 'FULL' && captionsHidden)

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1)
    } else {
      navigate('/chats', { replace: true })
    }
  }

  return (
    <div className="absolute inset-0 bg-gray-950 z-20">
      <header className="absolute top-0 left-0 right-0 z-30 flex items-center gap-2 px-4 py-1.5 border-b border-gray-800/30 bg-gray-900/30" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 6px)' }}>
        <button onClick={handleBack} className="text-gray-400 hover:text-white" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <button
          onClick={() => navigate(`/characters/${conversation.characterId}`)}
          className="flex items-center gap-2 flex-1 min-w-0"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <div className="relative flex-shrink-0">
            <div className="w-8 h-8 rounded-full bg-gray-800 overflow-hidden">
              {profileUrl ? <img src={profileUrl} alt="" className="w-full h-full object-cover avatar-crop" /> : <div className="w-full h-full flex items-center justify-center text-gray-600 text-xs">?</div>}
            </div>
            {onlineStatus === 'free' && <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-green-500 rounded-full border-2 border-gray-900" />}
          </div>
          <div className="min-w-0 flex-1 text-left">
            <span className="font-semibold text-sm text-white block truncate">{character.name}</span>
            {onlineStatus === 'free' && <p className="text-[10px] text-green-400 truncate">{t('chat.online')}</p>}
          </div>
        </button>
        <button
          onClick={() => {
            if (!user?.adultVerified) {
              navigate('/adult-verify')
              return
            }
            if (safetyMode) {
              setSafetyConfirmVisible(true)
            } else {
              setSafetyMode(true)
              api.patch(`/conversations/${id}/safety-mode`, { enabled: true }).catch(() => {})
            }
          }}
          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
            !user?.adultVerified
              ? 'text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/20'
              : safetyMode
                ? 'text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/20'
                : 'text-pink-300 bg-pink-500/15 hover:bg-pink-500/20'
          }`}
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          title={!user?.adultVerified ? t('safetyMode.verifyRequired') : safetyMode ? t('safetyMode.tooltipOn') : t('safetyMode.tooltipOff')}
        >
          {!user?.adultVerified ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L4 5v6c0 5 3.5 9.5 8 11 4.5-1.5 8-6 8-11V5l-8-3z" />
            </svg>
          )}
          <span>{safetyMode ? 'Safety ON' : 'Safety OFF'}</span>
        </button>
        <button
          onClick={() => setShowReport(true)}
          className="text-gray-500 hover:text-red-400 transition-colors ml-1"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          title={t('report.title')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </button>
        {spriteMode === 'FULL' && (
          <button
            onClick={toggleCaptions}
            className={`flex items-center justify-center h-6 px-1.5 rounded-md text-[10px] font-bold leading-none border transition-colors ${
              captionsHidden
                ? 'text-gray-500 border-gray-600 bg-transparent'
                : 'text-white border-gray-300/70 bg-white/10'
            }`}
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            aria-pressed={!captionsHidden}
            aria-label={captionsHidden ? t('chat.captionsShow') : t('chat.captionsHide')}
            title={captionsHidden ? t('chat.captionsShow') : t('chat.captionsHide')}
          >
            <span className={captionsHidden ? 'line-through' : ''}>{t('chat.captionsLabel')}</span>
          </button>
        )}
        <button
          onClick={() => setShowStatusPanel(v => !v)}
          className="text-gray-400 hover:text-white transition-colors"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          aria-label={showStatusPanel ? t('chat.panelCollapse') : t('chat.panelExpand')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {showStatusPanel ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
          </svg>
        </button>
      </header>

      <div className="absolute inset-0">
        {/* BACKGROUND 모드: sprite + spriteBackgroundImage 합성 레이어 (블러 처리 가능, 크로스페이드) */}
        {spriteMode === 'BACKGROUND' && activeSpriteUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {spriteBackgroundImage && (
              <CrossfadeMedia
                src={spriteBackgroundImage}
                className="absolute inset-0 w-full h-full object-cover"
                style={{ filter: 'blur(2px)' }}
              />
            )}
            <CrossfadeMedia
              src={activeSpriteUrl}
              variant="sprite"
              className="absolute inset-0 w-full h-full object-cover object-bottom"
            />
            <div className="absolute inset-0 bg-black/45" />
          </div>
        )}
        {/* FULL 모드: sprite를 화면 상단부 배경으로 깔고, 메시지는 하단 박스에서 스크롤.
            sprite 영역 = 화면 위 40%, 메시지 박스 = 하단 60% (2026-11-04 58%→40%로 확장).
            미해금 영상이 있으면 배경 자체를 블러 영상으로 깔고 해금 버튼만 박스 바로 위 우측에 띄운다.
            해금 시 src는 같은 영상 그대로라 레이어 교체 없이 블러만 걷힌다. */}
        {spriteMode === 'FULL' && activeSpriteUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {spriteBackgroundImage && (
              <CrossfadeMedia
                src={spriteBackgroundImage}
                className="absolute inset-0 w-full h-full object-cover"
                style={{ filter: 'blur(2px)' }}
              />
            )}
            <CrossfadeMedia
              src={bubbleNeedsUnlock ? latestCharacterSprite.videoFilePath : activeSpriteUrl}
              variant="sprite"
              className="absolute inset-0 w-full h-full object-cover object-top"
              // 화면 전체 크기라 카드용 blur(8px)로는 비친다 — 세게 + 가장자리 번짐 숨기려 살짝 확대
              style={bubbleNeedsUnlock ? { filter: 'blur(24px)', transform: 'scale(1.1)' } : undefined}
            />
            {/* 미해금 영상 해금 바 — 메시지 박스 바로 위, 가로 전체 */}
            {bubbleNeedsUnlock && (
              <button
                type="button"
                className="absolute left-8 right-8 bg-black/75 backdrop-blur-sm border border-white/20 rounded-xl flex items-center justify-center gap-2 shadow-lg pointer-events-auto z-30"
                style={{ top: unlockBarTop, height: UNLOCK_BAR_H, outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                onClick={(e) => { e.stopPropagation(); if (!unlockingVideo) handleUnlockEmotionVideo() }}
              >
                <span className="flex items-center gap-1 text-white text-sm font-bold leading-none">
                  <MaskIcon style={{ width: '1em', height: '1em' }} />
                  <span>10</span>
                </span>
                <span className="text-white/90 text-sm font-medium leading-none">
                  {unlockingVideo ? t('chat.processing') : t('chat.unlockAction')}
                </span>
              </button>
            )}
          </div>
        )}
        {/* 상단 overlay — 상태 panel(접기 가능) + 액션 버튼 행 (항상 표시) */}
        <div ref={topOverlayRef} className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: 'calc(env(safe-area-inset-top) + 44px)' }}>
          {/* 사진 생성 안내 — 패널을 접어도 상단에 남는다 */}
          {generatingImage ? (
            <div role="status" className="mx-3 mt-2 px-4 py-2 rounded-2xl bg-gray-900/75 border border-gray-800/50 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg animate-slide-down">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin flex-shrink-0" />
              {t('chat.imageGenerating')}
            </div>
          ) : savedImage && (
            // 아래 패널·버튼을 밀어내지 않게 위에 겹쳐 띄운다
            <button
              onClick={() => { setSavedImage(null); navigate(`/collection/${conversation.characterId}`) }}
              className="absolute top-2 left-3 right-3 z-30 p-3 rounded-2xl bg-gray-900/95 border border-gray-800/50 text-white flex items-center gap-4 text-left shadow-xl animate-slide-down pointer-events-auto"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              <img
                src={savedImage.url}
                alt=""
                onLoad={() => setSavedImage((prev) => prev && !prev.loaded ? { ...prev, loaded: true } : prev)}
                className="w-32 aspect-[9/16] rounded-xl object-cover bg-black/30 flex-shrink-0"
              />
              <span className="min-w-0" style={{ wordBreak: 'keep-all' }}>
                <span className="block text-sm font-bold">{t('chat.imageDone')}</span>
                <span className="block mt-1 text-xs text-white/80">{t('chat.imageDoneGallery')}</span>
              </span>
            </button>
          )}
          {showStatusPanel && (
            <div className="bg-gray-900/75 border border-gray-800/50 rounded-2xl mx-3 mt-2 px-4 pt-3 pb-3 animate-slide-down pointer-events-auto" onClick={(e) => e.stopPropagation()}>
              <CharacterStatusInfo status={characterStatus} activeHours={character.activeHours} affinity={conversation.affinity ?? 0} />
            </div>
          )}

          {/* 액션 버튼 — status panel과 함께 토글 */}
          {showStatusPanel && (
          <div className="flex flex-wrap gap-2 justify-end px-3 pt-2 pointer-events-auto">
            {inArousedMode && (
              <button
                onClick={() => (arousedScenes.length > 1 ? setShowScenePicker(true) : playScene(arousedScenes[0]))}
                className="w-11 h-11 rounded-full bg-pink-500/25 hover:bg-pink-500/35 border border-pink-400/60 flex items-center justify-center shadow-lg transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                aria-label={t('chat.replayImmersive')}
                title={t('chat.replayImmersive')}
              >
                {/* 영화 필름 */}
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M7 3v18" /><path d="M17 3v18" />
                  <path d="M3 7.5h4" /><path d="M3 12h18" /><path d="M3 16.5h4" />
                  <path d="M17 7.5h4" /><path d="M17 16.5h4" />
                </svg>
              </button>
            )}
            {situationCards.length > 0 && (
              <button
                onClick={() => navigate(`/chats/${id}/situations?c=${character.id}`)}
                className="w-11 h-11 rounded-full bg-gray-800/80 hover:bg-gray-700/80 border border-gray-700/50 flex items-center justify-center shadow-lg transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                aria-label={t('situationCards.button', { defaultValue: '상황극' })}
                title={t('situationCards.button', { defaultValue: '상황극' })}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="5" width="14" height="16" rx="2" />
                  <path d="M8 3h11a2 2 0 0 1 2 2v13" />
                </svg>
              </button>
            )}
            {character.voiceId && (
              <div className="relative">
              {featureTip === 'call' && (
                <button
                  onClick={() => dismissFeatureTip('call')}
                  className="absolute top-full right-0 mt-2 w-max max-w-[220px] rounded-xl bg-emerald-50 px-3 py-2 text-left text-xs font-semibold text-emerald-950 shadow-xl animate-fade-in z-30"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent', wordBreak: 'keep-all' }}
                >
                  {t('chat.featureTip.call')}
                  <span className="block mt-0.5 text-[10px] font-normal text-emerald-800">{t('chat.featureTip.tapToClose')}</span>
                  <span className="absolute bottom-full right-4 h-0 w-0 border-l-[6px] border-r-[6px] border-b-[6px] border-l-transparent border-r-transparent border-b-emerald-50" />
                </button>
              )}
              <button
                onClick={() => { if (featureTip === 'call') dismissFeatureTip('call'); handleCallClick() }}
                className={`relative w-11 h-11 rounded-full bg-gray-800/80 hover:bg-gray-700/80 border border-gray-700/50 flex items-center justify-center shadow-lg transition-colors ${
                  featureTip === 'call' ? 'ring-2 ring-emerald-300 animate-pulse' : showFreeCallBadge ? 'ring-2 ring-emerald-400' : ''
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                aria-label={t('chat.call.start')}
                title={t('chat.call.start')}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={showFreeCallBadge ? '#6ee7b7' : 'white'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                {showFreeCallBadge && (
                  <span className="absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-300 text-emerald-900 text-[10px] font-bold flex items-center justify-center shadow">
                    {remainingFreeCalls}
                  </span>
                )}
              </button>
              </div>
            )}
            {(() => {
              const isMemoryFull =
                memorySnapshot?.slot && memorySnapshot.slot.used >= memorySnapshot.slot.count
              return (
                <div className="relative">
                  {featureTip === 'memory' && !showMemoryCapacityNotice && (
                    <button
                      onClick={() => dismissFeatureTip('memory')}
                      className="absolute top-full right-0 mt-2 w-max max-w-[220px] rounded-xl bg-emerald-50 px-3 py-2 text-left text-xs font-semibold text-emerald-950 shadow-xl animate-fade-in z-30"
                      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent', wordBreak: 'keep-all' }}
                    >
                      {t('chat.featureTip.memory')}
                      <span className="block mt-0.5 text-[10px] font-normal text-emerald-800">{t('chat.featureTip.tapToClose')}</span>
                      <span className="absolute bottom-full right-4 h-0 w-0 border-l-[6px] border-r-[6px] border-b-[6px] border-l-transparent border-r-transparent border-b-emerald-50" />
                    </button>
                  )}
                  {showMemoryCapacityNotice && (
                    <button
                      onClick={() => {
                        setShowMemoryCapacityNotice(false)
                        setShowMemoryModal(true)
                      }}
                      className="absolute bottom-full right-0 mb-2 w-max max-w-[220px] rounded-xl border border-amber-300/50 bg-amber-50 px-3 py-2 text-left text-xs font-semibold text-amber-950 shadow-xl animate-fade-in"
                      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                    >
                      {t('memory.capacityNotice')}
                      <span className="block mt-0.5 text-[10px] font-normal text-amber-800">{t('memory.capacityNoticeHint')}</span>
                      <span className="absolute top-full right-4 h-0 w-0 border-l-[6px] border-r-[6px] border-t-[6px] border-l-transparent border-r-transparent border-t-amber-50" />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (featureTip === 'memory') dismissFeatureTip('memory')
                      setShowMemoryCapacityNotice(false)
                      setShowMemoryModal(true)
                    }}
                    className={`w-11 h-11 rounded-full bg-gray-800/80 hover:bg-gray-700/80 border border-gray-700/50 flex items-center justify-center shadow-lg transition-colors ${
                      showMemoryCapacityNotice ? 'ring-2 ring-amber-300 animate-pulse' : featureTip === 'memory' ? 'ring-2 ring-emerald-300 animate-pulse' : isMemoryFull ? 'ring-2 ring-amber-400' : ''
                    }`}
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                    aria-label={t('memory.button')}
                    title={t('memory.button')}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={isMemoryFull || showMemoryCapacityNotice ? '#fcd34d' : 'white'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                    </svg>
                  </button>
                </div>
              )
            })()}
            <div className="relative">
              {showGalleryTooltip && (
                <div className="absolute top-full right-0 mt-2 whitespace-nowrap pointer-events-none animate-fade-in z-30">
                  <div className="relative bg-white text-gray-900 text-xs font-medium px-3 py-1.5 rounded-lg shadow-lg">
                    {galleryTooltipText}
                    <div className="absolute bottom-full right-4 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[6px] border-b-white" />
                  </div>
                </div>
              )}
              <button
                onClick={() => { navigate(`/collection/${conversation.characterId}`); setShowGalleryTooltip(false) }}
                className="relative w-11 h-11 rounded-full bg-gray-800/80 hover:bg-gray-700/80 border border-gray-700/50 flex items-center justify-center shadow-lg transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                data-onboarding-target="gallery-btn"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <polyline points="21 15 16 10 5 21" />
                </svg>
              </button>
            </div>
            {/* 채팅 설정 페이지 진입 — 새 스타일 보유 시 emerald 보더 + 툴팁.
                FULL 모드에선 채팅 모델 버튼이 설정 버튼 바로 아래에 붙는다 (툴팁은 그 아래). */}
            <div className="relative flex flex-col items-center gap-1.5">
              <button
                onClick={() => navigate(`/chats/${id}/settings`)}
                className={`w-11 h-11 rounded-full bg-gray-800/80 hover:bg-gray-700/80 flex items-center justify-center shadow-lg transition-colors border-2 ${
                  chatStyles?.hasNewStyle
                    ? 'border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                    : 'border-gray-700/50'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                aria-label={t('chatSettings.title')}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
              {spriteMode === 'FULL' && (
                <div className="relative">
                  <div className="absolute right-full top-0 mr-1.5 flex items-center gap-1.5">{voiceButton}{imageGenButton}</div>
                  {modelButton}
                </div>
              )}
              {chatStyles?.hasNewStyle && (
                <div className="absolute right-0 top-full mt-1.5 px-2.5 py-1 rounded-md bg-emerald-500 text-emerald-950 text-[10px] font-bold whitespace-nowrap shadow-lg pointer-events-none">
                  새 스타일! 설정에서 적용해보세요
                  <div className="absolute -top-1 right-3 w-2 h-2 rotate-45 bg-emerald-500" />
                </div>
              )}
            </div>
          </div>
          )}
        </div>

      {/* 자막 끄기 상태의 길게-누르기 레이어 — 누르고 있는 동안만 대사를 보여준다.
          sprite 배경(z 없음) 위, 채팅창(z-10)·상단 overlay(z-20)·입력바(z-30) 아래. */}
      {spriteMode === 'FULL' && captionsHidden && (
        <div
          className="absolute inset-0 z-[5]"
          style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', WebkitTapHighlightColor: 'transparent' }}
          onPointerDown={startCaptionPeek}
          onPointerUp={endCaptionPeek}
          onPointerCancel={endCaptionPeek}
          onPointerLeave={endCaptionPeek}
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
      {/* 흥분 장면 다시보기 = 몰입 모드. 대화방 UI(헤더·패널·말풍선·입력창)를 전부 덮고 그 시점 sprite(해금 영상 우선)만
          화면 가득. sprite 표시 방식(FULL/BUBBLE/BACKGROUND)과 무관하게 같은 화면. 하단에 현재 말풍선 자막. */}
      {replayIdx != null && replayProgress && (() => {
        const cur = messages[replayIdx]
        const raw = String(cur?.content || '')
        // 《행동 묘사》 는 지문(나레이션)이라 빼고 대사만. 대사가 하나도 없는 말풍선은 자막을 띄우지 않는다.
        const subtitle = cur?.role === 'CHARACTER' ? raw.replace(/《[^》]*》/g, ' ').replace(/\s+/g, ' ').trim() : ''
        const stopEvt = (e) => e.stopPropagation()
        return (
          <div
            className="absolute inset-0 z-[45] bg-black overflow-hidden"
            style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', WebkitTapHighlightColor: 'transparent' }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {spriteBackgroundImage && (
              <CrossfadeMedia
                src={spriteBackgroundImage}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                style={{ filter: 'blur(2px)' }}
              />
            )}
            {activeSpriteUrl && (
              <CrossfadeMedia
                src={activeSpriteUrl}
                variant="sprite"
                className="absolute inset-0 w-full h-full object-cover object-top pointer-events-none"
              />
            )}
            <button
              type="button"
              onPointerDown={stopEvt}
              onClick={stopReplay}
              className="absolute right-3 w-9 h-9 rounded-full bg-black/40 flex items-center justify-center text-white/80 active:bg-black/60"
              style={{ top: 'calc(env(safe-area-inset-top) + 10px)', outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              aria-label={t('chat.replayStop')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
            <div className="absolute left-0 right-0 bottom-0 h-48 pointer-events-none" style={{ background: 'linear-gradient(to bottom, transparent, rgba(0,0,0,0.55))' }} />
            <div className="absolute left-0 right-0 flex flex-col items-center gap-2.5 pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 20px)' }}>
              {/* 현재 재생 중인 말풍선 자막 — 《행동 묘사》는 빼고 대사만(대사가 없으면 원문), 나레이션은 흐리게 */}
              {subtitle && (
                <p
                  key={replayIdx}
                  className="px-5 max-w-full text-center text-[13px] leading-snug line-clamp-3 animate-fade-in text-white"
                  style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.6)' }}
                >
                  {subtitle}
                </p>
              )}
              {/* 이 장면 영상이 있는데 아직 안 열었으면 작게 해금 버튼 — 열리면 배경이 바로 영상으로 바뀐다 */}
              {replayNeedsUnlock && (
                <button
                  type="button"
                  onPointerDown={stopEvt}
                  onClick={() => { if (!unlockingVideo) handleUnlockEmotionVideo(displaySprite) }}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-full bg-pink-500/85 active:bg-pink-500 text-white text-xs font-semibold pointer-events-auto shadow-lg"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <MaskIcon style={{ width: '1em', height: '1em' }} />
                  <span>10</span>
                  <span className="opacity-90">{unlockingVideo ? t('chat.processing') : t('chat.unlockAction')}</span>
                </button>
              )}
              <div className="flex items-center gap-2 pl-3 pr-1 h-9 rounded-full bg-black/60 border border-pink-400/40 text-white text-xs pointer-events-auto" onPointerDown={stopEvt}>
                <span className="w-1.5 h-1.5 rounded-full bg-pink-400 animate-pulse" />
                <span>{t('chat.replayPlaying', { step: replayProgress.step, total: replayProgress.total })}</span>
                <button
                  type="button"
                  onClick={stopReplay}
                  className="h-7 px-3 rounded-full bg-white/15 active:bg-white/25 text-white text-xs font-semibold"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  {t('chat.replayStop')}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
      {spriteMode === 'FULL' && captionsHidden && showCaptionsHint && replayIdx == null && (
        <div className="absolute left-0 right-0 z-[25] flex justify-center pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 72px)' }}>
          <span className="px-3 py-1.5 rounded-full bg-black/70 text-white text-xs animate-fade-in">{t('chat.captionsHiddenHint')}</span>
        </div>
      )}
      <div
        ref={scrollContainerRef}
        className={
          spriteMode === 'FULL'
            ? 'absolute left-0 right-0 bottom-0 z-10 overflow-auto px-4 pt-10 space-y-1'
            : 'relative z-10 h-full overflow-auto px-4 space-y-2'
        }
        style={(() => {
          if (spriteMode === 'FULL') {
            // 하단 여백 = 입력바(~52px) + 여유. 미니 버튼 행은 FULL 모드에서 입력바 안으로 들어가 그만큼 채팅이 내려온다.
            const fadeMask = `linear-gradient(to bottom, black 0%, black calc(100% - env(safe-area-inset-bottom) - ${suggestPanelH + 77}px), transparent calc(100% - env(safe-area-inset-bottom) - ${suggestPanelH + 52}px))`
            // 자막 끄기 — 대사·그라데이션을 통째로 투명하게. 터치는 아래 길게-누르기 레이어로 넘긴다.
            const captionsOff = captionsHidden && !captionPeek
            return {
              opacity: captionsOff ? 0 : 1,
              // 잠깐 보기 중에도 터치는 계속 레이어가 받아야 손을 뗄 때 다시 숨는다
              pointerEvents: captionsHidden ? 'none' : undefined,
              transition: 'opacity 150ms ease',
              top: fullChatTop, // 상단 overlay·해금 바와 겹치지 않는 시작점 (위 fullChatTop 참고)
              paddingBottom: `calc(env(safe-area-inset-bottom) + ${suggestPanelH + 72}px)`,
              backgroundImage: 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.55) 30%, rgba(0,0,0,0.85) 60%, rgba(0,0,0,0.95) 100%)',
              maskImage: fadeMask,
              WebkitMaskImage: fadeMask,
            }
          }
          const base = {
            paddingTop: 'calc(env(safe-area-inset-top) + 48px)',
            paddingBottom: `calc(env(safe-area-inset-bottom) + ${suggestPanelH + 100}px)`,
          }
          // BACKGROUND 모드는 별도 레이어로 처리. 갤러리 배경(기본)만 여기서 그림.
          if (spriteMode !== 'BACKGROUND' && backgroundImage) {
            return {
              ...base,
              backgroundImage: `linear-gradient(rgba(0,0,0,0.45), rgba(0,0,0,0.45)), url(${backgroundImage})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          }
          return base
        })()}
      >
        {/* 페이지네이션: 진짜 첫 메시지까지 왔을 때만 인트로 카드, 그 외엔 sentinel로 위로 스크롤 시 추가 로드.
            hasMoreBefore 를 빼먹으면 초기 로드(서버가 limit=PAGE_SIZE 로 잘라 주므로 visibleStart 는 항상 0)에서
            sentinel 이 아예 렌더되지 않아 옵저버가 붙지 못하고, 이전 청크를 영영 못 불러온다. 아래 옵저버 effect 의
            bail 조건과 반드시 같은 식을 써야 한다. */}
        {visibleStart === 0 && !hasMoreBefore ? (
          profileUrl && (
            <div className="flex justify-start mt-3">
              <div className="w-7 flex-shrink-0 mr-2">
                <div className="w-7 h-7 rounded-full bg-gray-800 overflow-hidden cursor-pointer" onClick={() => setLightboxUrl(profileUrl)}>
                  <img src={profileUrl} alt="" className="w-full h-full object-cover avatar-crop" />
                </div>
              </div>
              <div className="max-w-[75%]">
                <p className="text-xs text-gray-400 mb-1 font-medium">{character.name}</p>
                <div
                  className="rounded-2xl rounded-tl-none overflow-hidden bg-gray-800/80 cursor-pointer"
                  onClick={() => setLightboxUrl(profileUrl)}
                >
                  {/* 원본 비율 그대로 — 로딩 전에만 9:16 자리를 잡아 화면 밀림을 막는다 */}
                  <img src={profileUrl} alt="" className="block w-48 h-auto" style={{ aspectRatio: 'auto 9 / 16' }} />
                </div>
              </div>
            </div>
          )
        ) : (
          <div ref={topSentinelRef} className="flex justify-center py-2">
            <div className="text-[11px] text-gray-500">{t('chat.loadingMore', { defaultValue: '이전 대화 불러오는 중...' })}</div>
          </div>
        )}
        {visibleMessages.map((msg, i) => {
          const idx = visibleStart + i
          const prevMsg = messages[idx - 1]
          const nextMsg = messages[idx + 1]
          const isConsecutive = prevMsg?.role === msg.role
          const showTime = msg.createdAt && (
            !nextMsg || nextMsg.role !== msg.role || nextMsg.role === 'NARRATION' || nextMsg.role === 'GENERATED_IMAGE' ||
            formatChatTime(msg.createdAt) !== formatChatTime(nextMsg.createdAt)
          )
          const MessageComponent = spriteMode === 'FULL' ? MessageLine : MessageBubble
          const rw = sending ? { regenerate: false, resend: false } : rewindableAt(idx)
          return (
            <Fragment key={msg.id || idx}>
              {arousedSceneByStart.has(idx) && (
                <div className="flex justify-center py-1.5">
                  <button
                    type="button"
                    onClick={() => (replayIdx != null ? stopReplay() : playScene(arousedSceneByStart.get(idx)))}
                    className="flex items-center gap-1.5 pl-2.5 pr-3 h-7 rounded-full bg-pink-500/20 border border-pink-400/50 text-pink-100 text-[11px] font-semibold active:bg-pink-500/35"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    {replayIdx != null ? (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
                    ) : (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4" /></svg>
                    )}
                    <span>{arousedScenes.length > 1 ? t('chat.arousedSceneN', { n: arousedSceneByStart.get(idx).n }) : t('chat.arousedEntry')}</span>
                    <span className="text-pink-300/80">·</span>
                    <span>{replayIdx != null ? t('chat.replayStop') : t('chat.replayStart')}</span>
                  </button>
                </div>
              )}
              {replayIdx === idx && <div data-replay-anchor="" className="h-0" />}
              <LongPressArea
                enabled={!sending && (rw.regenerate || rw.resend)}
                onLongPress={() => setRewindMenu({ msg, ...rw })}
              >
              <MessageComponent
                msg={msg}
                msgIdx={idx}
                isConsecutive={isConsecutive}
                showTime={showTime}
                profileUrl={profileUrl}
                characterName={character.name}
                isLastChar={idx === lastCharIdx}
                latestResponseAudios={latestResponseAudios}
                isPlayingAll={isPlayingAll}
                isThisPlayingAudio={playingAudioIdx === idx}
                onLightbox={setLightboxUrl}
                onPlayAudio={playAudio}
                onStopAudio={stopAudio}
                onSetBackground={handleSetBackground}
                onPlayAll={playAllLatestAudios}
                onStopAll={stopAllPlayback}
                onAppear={handleBubbleAppear}
                t={t}
              />
              </LongPressArea>
              {idx === lastUserIdx && rw.resend && !resendDraft && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setRewindConfirm({ mode: 'resend', msg })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/30 border border-white/15 text-white/80 hover:text-white text-[11px] font-medium"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                    {t('chat.rewindEdit')}
                  </button>
                </div>
              )}
              {idx === lastCharIdx && rw.regenerate && (
                <div className={spriteMode === 'FULL' ? '' : 'pl-9'}>
                  <button
                    type="button"
                    onClick={() => setRewindConfirm({ mode: 'regenerate', msg })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/30 border border-white/15 text-white/80 hover:text-white text-[11px] font-medium"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
                    {t('chat.rewindRegenerate')}
                  </button>
                </div>
              )}
            </Fragment>
          )
        })}
        {/* FULL 모드 sprite/영상 카드는 메시지 컨테이너 밖 배경 레이어로 옮겨짐 (line 1406~). */}
        {showTyping && (
          <div className="flex justify-start mt-3">
            <div className="w-7 flex-shrink-0 mr-2">
              <div className="w-7 h-7 rounded-full bg-gray-800 overflow-hidden">
                {profileUrl ? <img src={profileUrl} alt="" className="w-full h-full object-cover avatar-crop" /> : <div className="w-full h-full flex items-center justify-center text-gray-600 text-[10px]">?</div>}
              </div>
            </div>
            <div className="bg-gray-800/80 rounded-2xl rounded-tl-none px-4 py-3">
              <div className="flex gap-1">
                <span className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}
        {/* 텍스트 스트림 완료 후 done 이벤트 대기 — 마지막 버블 아래 작은 스피너 */}
        {sending && !showTyping && !messages.some((m) => m._streaming) && (
          <div className="flex justify-start mt-1.5 ml-9 items-center gap-1.5 text-gray-500">
            <svg width="14" height="14" viewBox="0 0 24 24" className="animate-spin">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" fill="none" strokeDasharray="42 100" strokeLinecap="round" />
            </svg>
            <span className="text-[10px]">{t('chat.finalizing', { defaultValue: '응답 마무리 중...' })}</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>
      </div>

      {/* 부모 wrapper 자체를 pointer-events-none — sprite/미니버튼 행의 빈 좌측 영역이 채팅 스크롤 터치를 가로채지 않도록.
          실제 인터랙티브 자식(sprite 박스, 미니버튼 행, 입력바)에만 pointer-events-auto 적용. */}
      <div className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none">
        {/* 표정 sprite 고정 표시 (BUBBLE 모드) — 미니 버튼 행 위 우측 (크로스페이드).
            미해금 영상이 있으면 sprite 카드 위에 별도 영상 카드를 쌓아 표시. */}
        {spriteMode === 'BUBBLE' && activeSpriteUrl && (
          <div className="flex justify-end px-3 mb-1.5">
            <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
              {/* 미해금 영상 카드 — sprite 카드 위에 별도 표시 */}
              {bubbleNeedsUnlock && (
                <div
                  className="relative w-16 rounded-2xl overflow-hidden bg-gray-800/80 border border-gray-700/50 shadow-lg cursor-pointer"
                  style={{ aspectRatio: '9 / 16' }}
                  onClick={() => { if (!unlockingVideo) handleUnlockEmotionVideo() }}
                >
                  <CrossfadeMedia
                    src={latestCharacterSprite.videoFilePath}
                    variant="sprite"
                    className="absolute inset-0 w-full h-full object-cover object-bottom blur"
                  />
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="bg-black/75 backdrop-blur-sm border border-white/20 rounded-lg px-2 py-1 flex flex-col items-center shadow-lg">
                      <div className="flex items-center gap-0.5 text-white text-[11px] font-bold leading-none">
                        <MaskIcon style={{ width: '0.9em', height: '0.9em' }} />
                        <span>10</span>
                      </div>
                      <span className="text-white/90 text-[9px] font-medium mt-0.5 leading-none">
                        {unlockingVideo ? t('chat.processing') : t('chat.unlockAction')}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* 표정 sprite 카드 — 깔끔하게 (영상 카드와 분리) */}
              <div
                className="relative w-16 rounded-2xl overflow-hidden bg-gray-800/80 border border-gray-700/50 shadow-lg cursor-pointer"
                style={{ aspectRatio: '9 / 16' }}
                onClick={() => setLightboxUrl({ url: activeSpriteUrl, bgUrl: spriteBackgroundImage })}
              >
                {spriteBackgroundImage && (
                  <CrossfadeMedia
                    src={spriteBackgroundImage}
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ filter: 'blur(2px)' }}
                  />
                )}
                <CrossfadeMedia
                  src={activeSpriteUrl}
                  variant="sprite"
                  className="absolute inset-0 w-full h-full object-cover object-bottom"
                />
              </div>
            </div>
          </div>
        )}
        {/* 추가 기능 미니 버튼 행 — 채팅 영역 바로 위에 독립 배치.
            FULL 모드는 버튼이 전부 상단에 있어 이 행이 없다. */}
        {spriteMode !== 'FULL' && (
          <div className="flex items-center gap-2 px-3 mb-1.5">
            {actionMenu}
          </div>
        )}
        <div className="px-3 py-1.5 border-t border-gray-800/30 bg-gray-900/30 pointer-events-auto" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 6px)' }}>
          {showSuggestions && (
            <div ref={suggestPanelRef} data-suggest-panel="" className="mb-2 w-full flex flex-col gap-1.5">
              {suggestions.map(({ key, text, onClick, sexual, locked }) => (
                <button
                  key={key}
                  type="button"
                  onClick={onClick}
                  title={locked ? t('chat.suggestedSexualLocked', { defaultValue: '성인 모드에서 잠금 해제' }) : undefined}
                  className={`relative block w-full rounded-xl border overflow-hidden px-4 py-2.5 text-left text-[13px] leading-snug transition-colors ${
                    sexual || locked ? 'bg-rose-950/90 border-rose-700/60 text-rose-200 active:bg-rose-900' : 'bg-gray-800/90 border-gray-700 text-gray-100 active:bg-gray-700'
                  }`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}
                >
                  {locked ? (
                    <>
                      <span className="blur-[3px] select-none opacity-80">{t('chat.blurredHint')}</span>
                      <span className="absolute inset-0 flex items-center justify-center">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                      </span>
                    </>
                  ) : (
                    <span className="line-clamp-2">{text}</span>
                  )}
                </button>
              ))}
            </div>
          )}
          {attachedFeed && (
            <div className="mb-2 flex items-center gap-2 bg-gray-800 rounded-xl px-3 py-2">
              <img
                src={attachedFeed.images?.[0]?.filePath}
                alt=""
                className="w-10 h-10 rounded-lg object-cover flex-shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-indigo-400 font-medium">{t('chat.feedAttached')}</p>
                <p className="text-xs text-gray-400 truncate">{attachedFeed.caption || t('chat.feedPost')}</p>
              </div>
              <button
                onClick={() => setAttachedFeed(null)}
                className="text-gray-500 hover:text-white flex-shrink-0"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          )}
          {resendDraft && (
            <div className="mb-2 flex items-center gap-2 bg-gray-900 border border-amber-400/40 rounded-xl px-3 py-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fcd34d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-amber-300 font-medium">{t('chat.rewindResendBanner')}</p>
                <p className="text-[11px] text-gray-400 truncate">{t('chat.rewindResendBannerHint')}</p>
              </div>
              <button
                onClick={cancelResend}
                className="text-gray-500 hover:text-white flex-shrink-0"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                aria-label={t('common.cancel', { defaultValue: '취소' })}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          )}
          <div className="flex gap-2 items-end">
            <textarea ref={textareaRef} value={input} maxLength={300} onChange={(e) => { setInput(e.target.value.slice(0, 300)); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 116) + 'px' }} placeholder={t('chat.inputPlaceholder')} rows={1} className="flex-1 h-10 bg-gray-800 border border-gray-700 rounded-xl px-4 py-2 text-sm text-white placeholder-gray-500 focus:border-indigo-500 focus:outline-none resize-none" />
            <button
              onClick={handleInsertParens}
              type="button"
              title={t('chat.insertActionParens', { defaultValue: '행동 묘사 ( ) 추가' })}
              className="w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-full bg-gray-800 border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              <span className="text-[15px] font-mono leading-none">( )</span>
            </button>
            <button onClick={send} disabled={!input.trim() || sending} className="relative w-10 h-10 flex-shrink-0 flex items-center justify-center bg-indigo-600 text-white rounded-xl hover:bg-indigo-500 disabled:opacity-30 transition-colors" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
              {(() => {
                const voiceActive = voiceMode && character?.voiceId
                // 서버 computeChatMaskCost와 일치
                const voiceSurcharge = voiceActive && !canUseFreeVoice ? 4 : 0
                const cost = (chatModel === 'ADVANCED' ? 3 : 1) + voiceSurcharge
                return (
                  <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-[10px] font-bold leading-none flex items-center gap-px bg-black/60 px-1 py-0.5 rounded">
                      -{cost}<MaskIcon className="text-[11px]" />
                    </span>
                  </span>
                )
              })()}
            </button>
          </div>
        </div>
      </div>
      {/* 흥분 장면 고르기 — 필름 버튼에서 장면이 2개 이상일 때. 최신 장면이 위. */}
      {showScenePicker && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setShowScenePicker(false)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-5 animate-slide-up" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <p className="text-white font-semibold text-center mb-4">{t('chat.scenePickerTitle')}</p>
            <div className="flex flex-col gap-2 max-h-[55vh] overflow-auto">
              {arousedScenes.map((sc, n) => ({ sc, n: n + 1 })).reverse().map(({ sc, n }) => {
                const lines = []
                for (let i = sc.start; i < sc.end; i++) if (messages[i]?.role === 'CHARACTER') lines.push(messages[i])
                const preview = lines.map((m) => String(m.content || '').replace(/《[^》]*》/g, ' ').replace(/\s+/g, ' ').trim()).find(Boolean) || ''
                const thumb = resolveSpriteAt(sc.start)?.filePath
                const ongoing = sc.end === messages.length
                return (
                  <button
                    key={sc.start}
                    type="button"
                    onClick={() => playScene(sc)}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-gray-800/80 border border-gray-700/60 active:bg-gray-700/80 text-left"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <div className="w-11 h-14 rounded-lg overflow-hidden bg-gray-700 flex-shrink-0">
                      {thumb && <img src={thumb} alt="" className="w-full h-full object-cover object-top" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white font-semibold">
                        {t('chat.arousedSceneN', { n })}
                        {ongoing && <span className="ml-1.5 text-[10px] text-pink-300 font-medium">{t('chat.sceneOngoing')}</span>}
                      </p>
                      <p className="text-xs text-gray-400 truncate">{preview}</p>
                      <p className="text-[10px] text-gray-500 mt-0.5">{t('chat.sceneLineCount', { count: lines.length })}</p>
                    </div>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="text-pink-300 flex-shrink-0"><polygon points="6 4 20 12 6 20 6 4" /></svg>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
      {showModelSheet && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setShowModelSheet(false)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-5 animate-slide-up" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <p className="text-white font-semibold text-center mb-1">{t('chat.modelSelectorTitle')}</p>
            <p className="text-gray-400 text-xs text-center mb-4">{t('chat.modelSelectorDesc')}</p>
            <div className="flex flex-col gap-2">
              {[
                { key: 'BASIC', label: t('chat.modelBasic'), desc: t('chat.modelBasicDesc'), cost: 1 },
                { key: 'ADVANCED', label: t('chat.modelAdvanced'), desc: t('chat.modelAdvancedDesc'), cost: 3 },
              ].map((opt) => {
                const selected = chatModel === opt.key
                const costLabel = t('chat.maskCostLabel', { count: opt.cost })
                return (
                  <button
                    key={opt.key}
                    onClick={() => { setChatModel(opt.key); setShowModelSheet(false) }}
                    className={`text-left px-4 py-3 rounded-xl border transition-colors ${
                      selected
                        ? (opt.key === 'ADVANCED'
                          ? 'bg-amber-600/20 border-amber-500'
                          : 'bg-indigo-600/20 border-indigo-500')
                        : 'bg-gray-800 border-gray-700 hover:border-gray-500'
                    }`}
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-sm font-semibold ${selected ? 'text-white' : 'text-gray-200'}`}>{opt.label}</span>
                      <span className={`text-xs font-medium flex items-center gap-1 ${opt.key === 'ADVANCED' ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {costLabel}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400">{opt.desc}</p>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
      {showImageGenModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 px-6" onClick={() => { setShowImageGenModal(false); setPreviewFeedImages([]) }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-sm bg-gray-900 border border-gray-700 rounded-2xl p-5 shadow-2xl animate-fade-in" style={{ wordBreak: 'keep-all' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-12 h-12 rounded-full bg-purple-600/20 flex items-center justify-center">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </div>
            </div>
            <p className="text-white font-semibold text-center mb-1">{t('chat.imageGenTitle', { name: character.name })}</p>
            <p className="text-gray-400 text-sm text-center mb-3">
              {t('chat.imageGenDesc', { name: character.name })}
              <br />
              <span className="text-purple-400 font-medium">{t('chat.imageGenCost', { count: 8 })}</span>
            </p>
            {previewFeedImages.length > 0 && (
              <div className="flex gap-2 justify-center mb-5">
                {previewFeedImages.map((url, i) => (
                  <div key={i} className="w-20 h-28 rounded-xl overflow-hidden bg-gray-800">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              role="checkbox"
              aria-checked={imageGenAgreed}
              onClick={toggleImageGenAgreed}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 mb-4 rounded-lg bg-gray-800/70 border border-gray-700 text-left"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              <span className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors ${imageGenAgreed ? 'bg-purple-600 border-purple-600' : 'border-gray-500'}`}>
                {imageGenAgreed && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </span>
              <span className="text-[13px] text-gray-200 leading-snug">{t('chat.imageGenCaution')}</span>
            </button>
            <div className="flex gap-2">
              <button
                onClick={() => { setShowImageGenModal(false); setPreviewFeedImages([]) }}
                className="flex-1 py-2.5 text-sm text-gray-400 bg-gray-800 rounded-xl"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={handleGenerateImage}
                disabled={!imageGenAgreed}
                className="flex-1 py-2.5 text-sm text-white bg-purple-600 rounded-xl font-semibold disabled:opacity-40"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('chat.imageGenRequest')}
              </button>
            </div>
          </div>
        </div>
      )}
      {showSelfieModal && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setShowSelfieModal(false)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-5 animate-slide-up" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <div className="flex justify-center mb-3">
              <div className="w-12 h-12 rounded-full bg-pink-600/20 flex items-center justify-center">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f472b6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </div>
            </div>
            <p className="text-white font-semibold text-center mb-1">{t('chat.selfieTitle', { name: character.name })}</p>
            <p className="text-gray-400 text-sm text-center mb-3">
              {t('chat.selfieDesc')}
              <br />
              <span className="text-pink-400 font-medium">{t('chat.imageGenCost', { count: 8 })}</span>
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowSelfieModal(false)}
                className="flex-1 py-2.5 text-sm text-gray-400 bg-gray-800 rounded-xl"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={() => { setShowSelfieModal(false); handleGenerateImage({ selfie: true }) }}
                className="flex-1 py-2.5 text-sm text-white bg-pink-600 rounded-xl font-semibold"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('chat.imageGenRequest')}
              </button>
            </div>
          </div>
        </div>
      )}
      {showPushPrompt && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setShowPushPrompt(false)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-5 animate-slide-up" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <p className="text-white font-semibold text-center mb-1">{t('chat.pushTitle', { name: character.name })}</p>
            <p className="text-gray-400 text-sm text-center mb-5">{t('chat.pushDesc')}</p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowPushPrompt(false)}
                className="flex-1 py-2.5 text-sm text-gray-400 bg-gray-800 rounded-xl"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('chat.pushLater')}
              </button>
              <button
                onClick={async () => {
                  await requestPushPermission()
                  setShowPushPrompt(false)
                }}
                className="flex-1 py-2.5 text-sm text-white bg-indigo-600 rounded-xl font-semibold"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('chat.pushEnable')}
              </button>
            </div>
          </div>
        </div>
      )}
      {showAdultVerifyPrompt && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setShowAdultVerifyPrompt(false)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-5 animate-slide-up" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <p className="text-white font-semibold text-center mb-1">{t('chat.safetyHintTitle')}</p>
            <p className="text-gray-400 text-sm text-center mb-5 whitespace-pre-line">
              {user?.adultVerified ? t('chat.safetyHintDescVerified') : t('chat.safetyHintDescUnverified')}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowAdultVerifyPrompt(false)}
                className="flex-1 py-2.5 text-sm text-gray-400 bg-gray-800 rounded-xl"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('chat.safetyHintLater')}
              </button>
              <button
                onClick={() => {
                  setShowAdultVerifyPrompt(false)
                  if (user?.adultVerified) {
                    window.gtag?.('event', 'nsfw_attempt_turnoff_cta', { conversation_id: id })
                    setSafetyConfirmVisible(true)
                  } else {
                    window.gtag?.('event', 'nsfw_attempt_verify_cta', { conversation_id: id })
                    navigate('/adult-verify')
                  }
                }}
                className="flex-1 py-2.5 text-sm text-white bg-pink-600 rounded-xl font-semibold"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {user?.adultVerified ? t('chat.safetyHintCtaTurnOff') : t('chat.safetyHintCtaVerify')}
              </button>
            </div>
          </div>
        </div>
      )}
      {showReport && (
        <ReportModal
          targetType="CONVERSATION"
          targetId={conversation.id}
          onClose={() => setShowReport(false)}
        />
      )}
      <MemoryModal
        open={showMemoryModal}
        conversationId={conversation.id}
        characterName={character?.name}
        onClose={() => setShowMemoryModal(false)}
        onUpdate={applyMemorySnapshot}
      />
      {showGallery && (
        <GalleryBottomSheet
          characterId={conversation.characterId}
          characterName={character.name}
          conversationId={conversation.id}
          onClose={() => setShowGallery(false)}
          onAttachFeed={(feed) => setAttachedFeed(feed)}
          onBackgroundChange={(url) => setBackgroundImage(url)}
          onGiftSent={({ message, thanksMessages = [], imageBubble, affinity }) => {
            // 선물 GIFT 버블 → 캐릭터 감사 인사 → (있다면) 이미지 버블 순으로 append
            setMessages((prev) => [
              ...prev,
              message,
              ...thanksMessages,
              ...(imageBubble ? [imageBubble] : []),
            ])

            // 호감도 반영
            if (typeof affinity === 'number') {
              setConversation((prev) => prev ? { ...prev, affinity } : prev)
            }

            // 이미지 버블이 추가됐다면 갤러리 버튼 툴팁 노출
            if (imageBubble) {
              setGalleryTooltipText('선물 이미지가 추가됐어요!')
              setShowGalleryTooltip(true)
              setTimeout(() => setShowGalleryTooltip(false), 5000)
            }
          }}
          onOutfitApplied={({ messages: appliedMessages = [], characterStatus: newStatus }) => {
            // 캐릭터 반응 메시지 append + characterStatus(복장 텍스트) 갱신
            setMessages((prev) => [...prev, ...appliedMessages])
            if (newStatus && typeof newStatus === 'object') {
              setCharacterStatus(newStatus)
              setConversation((prev) => prev ? { ...prev, characterStatus: newStatus } : prev)
            }
          }}
        />
      )}
      {lightboxUrl && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80" onClick={() => setLightboxUrl(null)}>
          {typeof lightboxUrl === 'object' ? (
            // 표정 sprite 합성 — bg + 투명 sprite 겹쳐 출력. 9:16 비율 유지, sprite는 하단 정렬.
            <div
              className="relative rounded-lg overflow-hidden bg-gray-900"
              style={{ aspectRatio: '9 / 16', height: '90vh', maxWidth: '90vw' }}
            >
              {lightboxUrl.bgUrl && (
                <img src={lightboxUrl.bgUrl} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'blur(2px)' }} />
              )}
              <SpriteMedia
                src={lightboxUrl.url}
                allowSound
                className="absolute inset-0 w-full h-full object-cover object-bottom"
              />
              {/* 사운드 팩 영상(-e25a)은 확대 재생에서만 소리 — 채팅 화면 스프라이트는 항상 무음 */}
              <SpriteSoundToggle src={lightboxUrl.url} size={40} className="absolute top-3 right-3" />
            </div>
          ) : isVideoUrl(lightboxUrl) ? (
            <video
              src={lightboxUrl}
              className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg"
              autoPlay
              loop
              muted
              playsInline
              controls
            />
          ) : (
            <img src={lightboxUrl} alt="" className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg" />
          )}
        </div>
      )}
      {prologue && (
        <PrologueOverlay
          steps={prologue.steps}
          fallbackImage={latestCharacterSpriteUrl}
          characterName={character.name}
          onDone={() => setPrologue(null)}
        />
      )}
      <OnboardingSpotlight
        active={tourActive && !prologue}
        steps={tourSteps}
        onComplete={completeTour}
      />

      {errorToast && (
        <div className="absolute top-16 left-4 right-4 z-50 flex justify-center" style={{ pointerEvents: 'none' }}>
          <div
            className="bg-red-600/90 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg backdrop-blur-sm"
            style={{ pointerEvents: 'auto' }}
            onClick={() => setErrorToast(null)}
          >
            {errorToast}
          </div>
        </div>
      )}
      <CallSheet
        open={!!activeCallMode}
        onClose={(ended) => {
          setActiveCallMode(null)
          Promise.resolve(ended).then(checkCallMemory)
          // 통화 종료 후 freeCallUses 최신화 (서버 진실)
          if (token) api.get('/auth/me').then(({ user: u }) => setUser(u)).catch(() => {})
        }}
        conversationId={conversation?.id}
        character={character}
        currentStyle={currentStyle}
        profileUrl={profileUrl}
        characterStatus={characterStatus}
        affinity={conversation?.affinity ?? 0}
        safetyMode={safetyMode}
        videoUnlockedImageIds={videoUnlockedImageIds}
        unlockingVideo={unlockingVideo}
        onUnlockVideo={handleUnlockEmotionVideo}
        onImageShown={markImageSeen}
        callMode={activeCallMode || 'continue'}
      />

      <CallMemoryModal
        open={!!callMemory && callMemory.roomId === id && !activeCallMode}
        characterName={character?.name}
        status={callMemory?.status}
        onAccept={acceptCallMemory}
        onDecline={declineCallMemory}
      />

      <InsufficientMasksModal
        open={!!insufficientMasksFor}
        onClose={() => setInsufficientMasksFor(null)}
        currentStyle={currentStyle}
        spriteBackgroundImage={spriteBackgroundImage}
        profileUrl={profileUrl}
      />

      {/* 여기서부터 다시 — 길게 누르기 메뉴 */}
      {rewindMenu && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50" onClick={() => setRewindMenu(null)}>
          <div className="w-full max-w-lg bg-gray-900 border-t border-gray-700 rounded-t-2xl p-4 animate-slide-up" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 bg-gray-700 rounded-full" />
            </div>
            <p className="text-xs text-gray-400 line-clamp-2 whitespace-pre-wrap mb-3 px-1">{rewindMenu.msg.content || ''}</p>
            <div className="flex flex-col gap-2">
              {[
                rewindMenu.regenerate && { key: 'regenerate', label: t('chat.rewindRegenerate'), desc: t('chat.rewindRegenerateDesc'), onClick: () => setRewindConfirm({ mode: 'regenerate', msg: rewindMenu.msg }) },
                rewindMenu.resend && { key: 'resend', label: t('chat.rewindResend'), desc: t('chat.rewindResendDesc'), onClick: () => setRewindConfirm({ mode: 'resend', msg: rewindMenu.msg }) },
                { key: 'copy', label: t('chat.rewindCopy'), onClick: () => copyMessageText(rewindMenu.msg.content) },
              ].filter(Boolean).map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => { setRewindMenu(null); opt.onClick() }}
                  className="text-left px-4 py-3 rounded-xl bg-gray-800 border border-gray-700 hover:border-gray-500 transition-colors"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <span className="block text-sm font-semibold text-gray-100">{opt.label}</span>
                  {opt.desc && <span className="block text-xs text-gray-400 mt-0.5">{opt.desc}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 여기서부터 다시 — 확인 다이얼로그 (이후 대화 삭제, 되돌릴 수 없음) */}
      {rewindConfirm && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-6" onClick={() => setRewindConfirm(null)}>
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-5 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <p className="text-white font-semibold text-center mb-2">
              {rewindConfirm.mode === 'regenerate' ? t('chat.rewindConfirmRegenerateTitle') : t('chat.rewindConfirmResendTitle')}
            </p>
            <p className="text-sm text-gray-300 text-center whitespace-pre-line mb-3">{t('chat.rewindConfirmBody')}</p>
            {(() => {
              // 서버 computeChatMaskCost 와 같은 계산 — 일반 전송과 같은 요금이다.
              const voiceActive = voiceMode && character?.voiceId
              const cost = (chatModel === 'ADVANCED' ? 3 : 1) + (voiceActive && !canUseFreeVoice ? 4 : 0)
              return (
                <p className="text-xs text-gray-400 text-center mb-5 flex items-center justify-center gap-1">
                  {rewindConfirm.mode === 'regenerate' ? t('chat.rewindCostRegenerate') : t('chat.rewindCostResend')}
                  <span className="inline-flex items-center gap-px font-semibold text-gray-200">-{cost}<MaskIcon style={{ width: '1em', height: '1em' }} /></span>
                </p>
              )
            })()}
            <div className="flex gap-2 w-full">
              <button
                onClick={() => setRewindConfirm(null)}
                className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm font-medium rounded-xl transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('common.cancel', { defaultValue: '취소' })}
              </button>
              <button
                onClick={confirmRewind}
                className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {rewindConfirm.mode === 'regenerate' ? t('chat.rewindRegenerate') : t('chat.rewindResendConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {infoToast && (
        <div className="absolute top-16 left-4 right-4 z-50 flex justify-center" style={{ pointerEvents: 'none' }}>
          <div className="bg-gray-800/95 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg">{infoToast}</div>
        </div>
      )}

      {/* Safety Mode OFF 확인 다이얼로그 */}
      {safetyConfirmVisible && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-6" onClick={() => setSafetyConfirmVisible(false)}>
          <div
            className="bg-gray-900 border border-pink-700/40 rounded-2xl p-5 w-full max-w-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-pink-600/20 border border-pink-500/40 flex items-center justify-center mb-3">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f472b6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <p className="text-sm text-gray-300 whitespace-pre-line mb-5">{t('safetyMode.confirmOff')}</p>
              <div className="flex gap-2 w-full">
                <button
                  onClick={() => setSafetyConfirmVisible(false)}
                  className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm font-medium rounded-xl transition-colors"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  {t('common.cancel', { defaultValue: '취소' })}
                </button>
                <button
                  onClick={async () => {
                    setSafetyConfirmVisible(false)
                    setSafetyMode(false)
                    try {
                      await api.patch(`/conversations/${id}/safety-mode`, { enabled: false })
                    } catch (err) {
                      // 실패 시 ON으로 되돌리고 인증 필요면 인증 페이지로 유도
                      setSafetyMode(true)
                      if (err?.data?.error === 'ADULT_VERIFICATION_REQUIRED') navigate('/adult-verify')
                    }
                  }}
                  className="flex-1 px-4 py-2.5 bg-pink-600 hover:bg-pink-500 text-white text-sm font-semibold rounded-xl transition-colors"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  Safety OFF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


      <CallModeModal
        open={showCallChooser}
        onSelect={(mode) => { setShowCallChooser(false); setActiveCallMode(mode) }}
        onClose={() => setShowCallChooser(false)}
      />
    </div>
  )
}
