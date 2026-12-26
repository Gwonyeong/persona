import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useCall from '../hooks/useCall'
import useStore from '../store/useStore'
import CallBackdrop from './CallBackdrop'
import CharacterStatusInfo from './CharacterStatusInfo'
import MaskIcon from './MaskIcon'

const BUTTON_RESET = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

function PhaseLabel({ phase, t }) {
  switch (phase) {
    case 'connecting':
      return <span>{t('chat.call.connecting')}</span>
    case 'sending':
      return <span>{t('chat.call.thinking')}</span>
    case 'listening':
      return <span className="text-emerald-300">{t('chat.call.listening')}</span>
    case 'speaking':
      return <span className="text-indigo-300">{t('chat.call.speaking')}</span>
    default:
      return <span>{t('chat.call.ready')}</span>
  }
}

function PhoneIcon({ hangUp = false }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" transform={hangUp ? 'rotate(135 12 12)' : undefined} />
    </svg>
  )
}

function CallTimer({ since }) {
  const [now, setNow] = useState(since)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const sec = Math.max(0, Math.floor((now - since) / 1000))
  return <span className="tabular-nums">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span>
}

export default function CallSheet({ open, onClose, conversationId, character, currentStyle, profileUrl, characterStatus, affinity = 0, safetyMode = true, videoUnlockedImageIds, unlockingVideo = false, onUnlockVideo, onImageShown, callMode = 'continue' }) {
  const { t } = useTranslation()
  const [inputText, setInputText] = useState('')
  const [errorMsg, setErrorMsg] = useState(null)
  // 몰입 모드 — 우상단 X 클릭 시 true. 배경 sprite 만 남기고 모든 UI 숨김. 화면 탭하면 false 로 복귀.
  const [uiHidden, setUiHidden] = useState(false)

  // 채팅 상황을 이어받지 않는 통화
  const isSimple = callMode !== 'continue'

  // 지금 보이는 장면. 영상이 잠겨 있으면 그 자리에서 해금할 수 있다.
  const [shot, setShot] = useState(null) // { image, at }
  const handleShot = useCallback((image) => {
    setShot({ image, at: Date.now() })
    onImageShown?.(image)
  }, [onImageShown])

  const user = useStore((s) => s.user)
  const setUser = useStore((s) => s.setUser)
  const subscriptionTier = useStore((s) => s.subscription?.tier) || 'FREE'
  const canCallUnlimited = subscriptionTier === 'LIGHT' || user?.role === 'ADMIN'
  const remainingFreeCalls = user?.freeCallUses ?? 0
  const showFreeCallBadge = !canCallUnlimited && remainingFreeCalls > 0

  const {
    phase,
    transcript,
    aiText,
    aiEmotion,
    sessionHistory,
    connect,
    disconnect,
    sendText,
    mic,
    toggleMic,
    emotionBeat,
    connectedAt,
    rate,
    endingSoon,
  } = useCall({
    conversationId,
    callMode,
    onError: (err) => {
      const map = {
        INSUFFICIENT_MASKS: t('chat.call.errorInsufficientMasks'),
        CALL_IDLE: t('chat.call.endedIdle'),
        STT_FAILED: t('chat.call.errorInvalidAudio'),
      }
      setErrorMsg(map[err.code] || t('chat.call.errorRealtime'))
    },
    onUserSpeech: () => setErrorMsg(null),
    onCharged: ({ masks, freeCallUses }) => {
      const { user: current } = useStore.getState()
      if (current) setUser({ ...current, masks, freeCallUses })
    },
  })

  // 열릴 때 자동 연결, 닫힐 때 자동 종료
  useEffect(() => {
    if (open) {
      setErrorMsg(null)
      setUiHidden(false) // 이전 통화에서 숨김 상태였더라도 새 진입 시 항상 UI 노출
      connect()
    } else {
      // 어떤 경로로 닫히든 끊는다 — 연결만 돼 있어도 시간 요금이 나가고 마이크가 켜져 있다.
      disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  const canUnlockShot = !!shot?.image.videoFilePath && !videoUnlockedImageIds?.has(shot.image.id)
  const handleUnlockShot = async () => {
    // 누르는 순간 장면이 넘어갔으면 무시한다 — 보던 것과 다른 영상을 사게 하지 않는다.
    if (unlockingVideo || Date.now() - shot.at < 700) return
    setErrorMsg(null)
    if (await onUnlockVideo?.(shot.image) === 'failed') setErrorMsg(t('chat.videoUnlockFailed'))
  }

  const isConnecting = phase === 'connecting'
  const isEnded = phase === 'idle'
  const micOff = mic !== 'on'
  // 체험이 남아 있으면 서버가 마스크를 걷지 않는다. 비용 문구도 맞춰 바꾼다.
  let costLabel = null
  if (rate) {
    costLabel = showFreeCallBadge
      ? t('chat.call.costFreeTime', { seconds: remainingFreeCalls * rate.blockSeconds })
      : t('chat.call.costPerTime', { seconds: rate.blockSeconds, count: rate.blockCost })
  }
  const handleSend = () => {
    setErrorMsg(null)
    if (sendText(inputText)) setInputText('')
  }

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col bg-gray-950"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      onClick={() => { if (uiHidden) setUiHidden(false) }}
    >
      {/* 영상통화처럼 계속 바뀌는 배경 */}
      <CallBackdrop
        images={currentStyle?.images || []}
        emotion={aiEmotion}
        beat={emotionBeat}
        speaking={phase === 'speaking'}
        live={!isEnded}
        safetyMode={safetyMode}
        unlockedVideoIds={videoUnlockedImageIds}
        profileUrl={profileUrl}
        frozen={unlockingVideo}
        onShot={handleShot}
      />
      {/* 가독성 위해 위에 어두운 그라데이션 오버레이. UI 가 숨겨진 상태에선 sprite 가 깨끗하게 보이도록 함께 숨김. */}
      {!uiHidden && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'linear-gradient(to bottom, rgba(2,6,23,0.55) 0%, rgba(2,6,23,0.25) 35%, rgba(2,6,23,0.55) 70%, rgba(2,6,23,0.85) 100%)',
          }}
          aria-hidden="true"
        />
      )}

      {!uiHidden && (
      <div className="relative flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
            {t('chat.call.title', { name: character?.name || '' })}
          </span>
          <span className={`text-[10px] px-2 py-0.5 rounded-full ${isSimple ? 'bg-gray-700/70 text-gray-200' : 'bg-indigo-500/40 text-indigo-100'}`}>
            {t(isSimple ? 'chat.call.modeSeparate' : 'chat.call.modeContinue')}
          </span>
          {/* Safety mode 상태 표시 — 1:1 채팅의 토글과 동기화. 읽기 전용 (토글은 채팅 페이지에서). */}
          <span
            className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border ${safetyMode ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200' : 'bg-pink-500/15 border-pink-500/40 text-pink-200'}`}
            title={safetyMode ? t('safetyMode.tooltipOn') : t('safetyMode.tooltipOff')}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: safetyMode ? '#34d399' : '#f472b6' }} />
            {safetyMode ? 'Safety ON' : 'Safety OFF'}
          </span>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); setUiHidden(true) }}
          className="text-gray-100 hover:text-white text-xs drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
          style={BUTTON_RESET}
          aria-label={t('call.hideUi')}
          title={t('call.hideUiTitle')}
        >
          ✕
        </button>
      </div>
      )}

      {/* 채팅 상단과 같은 상태바 — 채팅 상황을 이어받지 않는 통화에서는 숨긴다 */}
      {!uiHidden && !isSimple && (
        <div className="relative flex-shrink-0 mx-3 px-4 py-3 rounded-2xl bg-gray-900/75 border border-gray-800/50">
          <CharacterStatusInfo status={characterStatus} activeHours={character?.activeHours} affinity={affinity} />
        </div>
      )}

      {!uiHidden && (
      <div className="relative flex-1 flex flex-col items-center justify-center px-6 gap-6">
        <div className="text-center">
          <p className="text-xl font-semibold text-white">{character?.name}</p>
          {!isSimple && characterStatus?.isExcited && (
            <p className="mt-1 inline-block text-[10px] font-medium text-red-200 bg-red-500/30 border border-red-500/40 rounded-full px-2 py-0.5">
              {t('chat.excitedTooltip')}
            </p>
          )}
          <p className="text-sm text-gray-300 mt-2">
            {isEnded ? t('chat.call.ended') : <PhaseLabel phase={phase} t={t} />}
            {connectedAt && <>{' · '}<CallTimer key={connectedAt} since={connectedAt} /></>}
          </p>
        </div>

        {/* 별도 transcript/aiText 표시는 아래의 sessionHistory 박스로 통합됨. 에러만 인라인 노출. */}
        {errorMsg && (
          <div className="text-xs text-red-300 text-center">{errorMsg}</div>
        )}
        {endingSoon && (
          <div className="text-xs text-amber-300 text-center">{t('chat.call.endingSoon')}</div>
        )}
      </div>
      )}

      {!uiHidden && (
      <div className="relative px-6 pb-6 flex flex-col items-center gap-4">
        {/* 통화 대화 기록 — 누적된 sessionHistory + 진행 중인 turn(transcript/aiText) 라이브 머지.
            턴이 끝나면 useCall 이 sessionHistory 로 옮기고 transcript/aiText 를 null 로 비우므로 중복 없음. */}
        {(() => {
          const merged = [...sessionHistory]
          if (transcript) merged.push({ role: 'user', content: transcript, live: true })
          if (aiText) merged.push({ role: 'assistant', content: aiText, live: true })
          if (merged.length === 0) return null
          const tail = merged.slice(-5)
          return (
            <div
              ref={(el) => { if (el) el.scrollTop = el.scrollHeight }}
              className="w-full max-w-sm bg-black/40 rounded-xl p-3 max-h-[180px] overflow-y-auto space-y-1.5 text-xs"
              style={{ WebkitOverflowScrolling: 'touch' }}
              onClick={(e) => e.stopPropagation()}
            >
              {tail.map((m, i) => {
                const isUser = m.role === 'user'
                const label = isUser ? t('call.labelMe') : (character?.name || t('call.labelCharacterFallback'))
                return (
                  <div key={i} className={`leading-snug ${m.live ? 'opacity-90' : ''}`}>
                    <span className={isUser ? 'text-emerald-300 font-medium mr-1.5' : 'text-pink-200 font-medium mr-1.5'}>
                      {label}
                    </span>
                    <span className="text-gray-100">{m.content}</span>
                  </div>
                )
              })}
            </div>
          )
        })()}

        {canUnlockShot && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleUnlockShot() }}
            disabled={unlockingVideo}
            className="flex items-center gap-1.5 h-9 px-4 rounded-full bg-pink-500/85 active:bg-pink-500 text-white text-xs font-semibold shadow-lg"
            style={BUTTON_RESET}
          >
            <MaskIcon />
            <span>10</span>
            <span>{unlockingVideo ? t('chat.processing') : t('chat.unlockAction')}</span>
          </button>
        )}

        {/* 마이크를 못 쓸 때만 글로 통화한다 */}
        {mic === 'blocked' && !isEnded && !isConnecting && (
          <div className="w-full max-w-sm flex flex-col gap-2">
            <p className="text-[11px] text-amber-200 text-center">{t('chat.call.micBlocked')}</p>
            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSend() }}
                placeholder={t('chat.call.inputPlaceholder')}
                className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white/15 text-white text-base placeholder-gray-400 border border-white/15"
                style={BUTTON_RESET}
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={!inputText.trim()}
                className="h-11 px-4 rounded-full bg-indigo-600 disabled:opacity-40 text-white text-sm font-semibold flex-shrink-0"
                style={BUTTON_RESET}
              >
                {t('chat.call.send')}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-6">
          {isEnded ? (
            <button
              onClick={(e) => { e.stopPropagation(); setErrorMsg(null); connect() }}
              className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg"
              style={BUTTON_RESET}
              aria-label={t('chat.call.start')}
            >
              <PhoneIcon />
            </button>
          ) : (
            <button
              onClick={(e) => { e.stopPropagation(); toggleMic() }}
              disabled={isConnecting}
              className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg disabled:opacity-40 ${micOff ? 'bg-white text-gray-900' : 'bg-white/20 text-white'}`}
              style={BUTTON_RESET}
              aria-label={t('chat.call.muteSelf')}
              aria-pressed={micOff}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" />
                {micOff && <line x1="3" y1="3" x2="21" y2="21" />}
              </svg>
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); onClose?.(disconnect()) }}
            className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg"
            style={BUTTON_RESET}
            aria-label={t('chat.call.end')}
          >
            <PhoneIcon hangUp />
          </button>
        </div>

        <p className="text-[11px] text-gray-500">
          {costLabel && <>{costLabel}{' · '}</>}
          {t(isSimple ? 'chat.call.separateNote' : 'chat.call.secured')}
        </p>
      </div>
      )}
    </div>
  )
}
