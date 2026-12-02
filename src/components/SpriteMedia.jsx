import { useEffect, useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { hasSpriteAudio, toggleSpriteSound, useSpriteSoundState, useSpriteVideoSound } from '../lib/spriteSound'

// sprite URL이 비디오인지 판별. Supabase 업로드 시 원본 확장자가 보존됨 (sprites/.../EMOTION_uid.mp4).
export function isVideoUrl(url) {
  if (!url || typeof url !== 'string') return false
  const clean = url.split('?')[0].toLowerCase()
  return clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov') || clean.endsWith('.m4v')
}

// 표정 영상 <video>. 기본 음소거 자동재생/루프.
// allowSound=true(확대 재생 자리에서만) 이고 오디오가 있는 영상(-e25a)이면 전역 🔊 상태를 따라 소리가 난다.
export function SpriteVideo({ src, allowSound = false, ...rest }) {
  const ref = useRef(null)
  useSpriteVideoSound(ref, src, allowSound)
  return (
    <video
      ref={ref}
      src={src}
      autoPlay
      loop
      muted
      playsInline
      preload="metadata"
      {...rest}
    />
  )
}

// 비디오면 <video>, 이미지면 <img>. sprite는 음소거 자동재생/루프.
// 비율 무관하게 하단 정렬 (object-bottom) — 1:1 이미지 등도 9:16 프레임 하단에 붙어 출력됨.
export function SpriteMedia({ src, className = '', allowSound = false }) {
  if (isVideoUrl(src)) {
    return <SpriteVideo src={src} className={className} allowSound={allowSound} />
  }
  return <img src={src} alt="" className={className} loading="lazy" />
}

// 소리 있는 표정 영상일 때만 뜨는 🔊 토글. 상태는 앱 전역(spriteSound.js) 공유.
export function SpriteSoundToggle({ src, className = '', style, size = 32 }) {
  const { t } = useTranslation()
  const { enabled } = useSpriteSoundState()
  if (!hasSpriteAudio(src)) return null
  const label = enabled ? t('sprite.soundOff', { defaultValue: '소리 끄기' }) : t('sprite.soundOn', { defaultValue: '소리 켜기' })
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); toggleSpriteSound() }}
      className={`rounded-full bg-black/60 border border-white/20 backdrop-blur-sm flex items-center justify-center text-white shadow-lg pointer-events-auto ${className}`}
      style={{ width: size, height: size, outline: 'none', WebkitTapHighlightColor: 'transparent', ...style }}
      aria-label={label}
      aria-pressed={enabled}
      title={label}
    >
      <svg width={Math.round(size * 0.5)} height={Math.round(size * 0.5)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
        {enabled ? (
          <>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </>
        ) : (
          <>
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </>
        )}
      </svg>
    </button>
  )
}

// CallSheet 패턴 — 두 슬롯(A, B)에 이전/현재 URL을 번갈아 두고 opacity 토글로 크로스페이드.
// `src` 변경 시 inactive 슬롯에 새 URL을 넣고 active 토글 → 옛 슬롯은 1→0, 새 슬롯은 0→1.
// variant: 'img' (정적 img) | 'sprite' (video URL 처리 포함)
// allowSound: 활성 슬롯의 영상만 소리 허용(퇴장 중인 슬롯은 항상 무음).
export function CrossfadeMedia({ src, className = '', style, fadeMs = 500, variant = 'img', allowSound = false }) {
  const [layers, setLayers] = useState({ A: null, B: null })
  const [activeSlot, setActiveSlot] = useState('A')
  const lastSrcRef = useRef(null)

  useEffect(() => {
    if (!src) return
    if (lastSrcRef.current === src) return
    lastSrcRef.current = src
    setActiveSlot((prev) => {
      const next = prev === 'A' ? 'B' : 'A'
      setLayers((prevLayers) => ({ ...prevLayers, [next]: src }))
      return next
    })
  }, [src])

  const renderSlot = (slot) => {
    const url = layers[slot]
    const slotStyle = {
      ...style,
      opacity: url && activeSlot === slot ? 1 : 0,
      transition: `opacity ${fadeMs}ms ease-in-out`,
      visibility: url ? 'visible' : 'hidden',
    }
    if (!url) {
      return <div key={slot} className={className} style={slotStyle} aria-hidden="true" />
    }
    if (variant === 'sprite' && isVideoUrl(url)) {
      return (
        <SpriteVideo
          key={slot}
          src={url}
          className={className}
          style={slotStyle}
          allowSound={allowSound && activeSlot === slot}
          aria-hidden="true"
        />
      )
    }
    return (
      <img
        key={slot}
        src={url}
        alt=""
        className={className}
        style={slotStyle}
        loading="lazy"
        draggable={false}
        aria-hidden="true"
      />
    )
  }

  return (
    <>
      {renderSlot('A')}
      {renderSlot('B')}
    </>
  )
}
