import { useEffect, useSyncExternalStore } from 'react'

// 표정(스프라이트) 영상 소리 — 앱 전역 단일 상태.
//
// - 대부분의 표정 영상은 업로드 시 오디오를 제거(-an)해 무음이다. 오디오를 살려 올린 영상만
//   Supabase 경로가 `-e25a.mp4` 로 끝난다(연말 가챠 사운드 팩, style 274~280).
// - 소리는 **확대 재생(라이트박스)에서만** 난다. 채팅 화면 스프라이트·썸네일은 항상 무음(allowSound 미지정).
// - 확대는 유저 탭으로 열리므로 기본값은 소리 켬. 브라우저가 소리 재생을 거부하면 무음으로 재생하고
//   전역 상태도 off 로 내려 🔊 버튼 표시와 맞춘다. 유저가 끄면 앱 실행 동안 off 유지.
// - 채팅 TTS 음성이 흐르는 동안엔 숨소리를 DUCK_VOLUME 으로 줄였다가 끝나면 복구한다.
//
// 상태 변경은 구독자에게 **동기로** 전달되고, 각 <video> 는 구독 콜백에서 el.muted 를 직접 바꾼다.
// 토글 클릭 핸들러의 call stack 안에서 unmute 가 일어나야 모바일 WebView 에서 확실히 허용된다.

export const DUCK_VOLUME = 0.2

const AUDIO_MARKER = /-e25a\.(mp4|webm|mov|m4v)$/i

export function hasSpriteAudio(url) {
  if (!url || typeof url !== 'string') return false
  return AUDIO_MARKER.test(url.split('?')[0])
}

let state = { enabled: true, ducked: false }
let duckCount = 0
const listeners = new Set()

function emit(next) {
  state = next
  listeners.forEach((fn) => fn(state))
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getSpriteSoundState() {
  return state
}

export function setSpriteSoundEnabled(enabled) {
  if (state.enabled === !!enabled) return
  emit({ ...state, enabled: !!enabled })
}

export function toggleSpriteSound() {
  setSpriteSoundEnabled(!state.enabled)
}

export function useSpriteSoundState() {
  return useSyncExternalStore(subscribe, getSpriteSoundState, getSpriteSoundState)
}

// TTS 등 음성 Audio 를 등록하면 재생 중인 동안 표정 영상 소리를 줄인다.
// pause/ended/error 중 무엇으로 끝나도 한 번만 해제된다.
export function trackVoiceAudio(audio) {
  if (!audio || audio.__spriteDuckTracked) return audio
  audio.__spriteDuckTracked = true
  let active = false
  const on = () => {
    if (active) return
    active = true
    duckCount += 1
    if (duckCount === 1) emit({ ...state, ducked: true })
  }
  const off = () => {
    if (!active) return
    active = false
    duckCount = Math.max(0, duckCount - 1)
    if (duckCount === 0) emit({ ...state, ducked: false })
  }
  audio.addEventListener('playing', on)
  audio.addEventListener('pause', off)
  audio.addEventListener('ended', off)
  audio.addEventListener('error', off)
  audio.addEventListener('emptied', off)
  return audio
}

// <video> ref 에 소리 정책을 적용한다.
// allowSound=false 인 자리(블러 미리보기·크로스페이드 퇴장 슬롯·다른 오버레이에 가려진 화면)는 항상 무음.
export function useSpriteVideoSound(videoRef, src, allowSound) {
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    const canSound = !!allowSound && hasSpriteAudio(src)

    const apply = (s) => {
      const wantSound = canSound && s.enabled
      el.volume = s.ducked ? DUCK_VOLUME : 1
      if (el.muted === !wantSound) return
      el.muted = !wantSound
      if (wantSound && el.paused) {
        // 소리 재생이 거부되면 무음으로라도 계속 돌리고, 토글 표시도 off 로 맞춘다.
        el.play().catch((err) => {
          // 슬라이드를 빨리 넘겨 pause 로 취소된 것 — 거부가 아니므로 소리 설정을 끄지 않는다.
          if (err?.name === 'AbortError') return
          el.muted = true
          el.play().catch(() => {})
          setSpriteSoundEnabled(false)
        })
      }
    }

    apply(state)
    if (!canSound) return
    const unsub = subscribe(apply)
    return () => {
      unsub()
      el.muted = true
    }
  }, [videoRef, src, allowSound])
}
