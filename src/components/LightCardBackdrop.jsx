import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { resizedImageUrl } from '../lib/imageUrl'

// 마스크 상점 LIGHT 카드 배경 캐릭터 — 이 ID 하나만 바꾸면 된다.
// 상점은 비로그인·SAFE ON·미인증·Play 심사 화면에도 보이므로 반드시 SFW 기본 프로필 캐릭터만.
// 후보(2026-12-11, CharacterStat 유저 메시지 상위 16명 중 노출 적은 기본 프로필): 81 한지유 · 176 미나세 리오 · 144 송다연
// 사용자 선택(2026-12-11): 144 송다연, '너무 은은하다' 피드백으로 존재감을 올림
export const LIGHT_CARD_CHARACTER_ID = 144

// 세션 안에서 한 번만 조회 (상점 재진입 때 다시 받지 않는다)
const cache = new Map()

// 프로필은 토큰 없이 받는다 — 로그인 유저는 마스크 패스 프로필 보상이 profileImage 를 덮어써서 SFW 가 보장되지 않는다.
function loadProfile(id) {
  if (!cache.has(id)) {
    cache.set(id, api.getAnonymous(`/characters/${id}`)
      .then((data) => (data.character || data)?.profileImage || null)
      .catch(() => { cache.delete(id); return null }))
  }
  return cache.get(id)
}

// 마스크 충전 상품 3행 배경 — 행마다 다른 캐릭터의 눈 높이만, 가격 왼쪽에 살짝. 순서 = 30 / 120 / 450개.
// eye·face = 원본 이미지에서 눈의 세로 위치 / 얼굴 중심의 가로 위치(0~1), scale = 행 높이 대비 이미지 높이(얼굴이 작은 프로필일수록 크게).
// 눈은 행 가운데, 얼굴 중심은 가격 왼쪽(오른쪽 끝에서 FACE_ANCHOR_PX)에 오게 맞춘다. 같은 SFW 기본 프로필 규칙.
export const CHARGE_ROW_CHARACTERS = [
  { id: 81, eye: 0.35, face: 0.5, scale: 3 }, // 한지유
  { id: 176, eye: 0.21, face: 0.36, scale: 4.6 }, // 미나세 리오
  { id: 175, eye: 0.28, face: 0.36, scale: 4.2 }, // 권소은
]
const FACE_ANCHOR_PX = 125

function useAnonymousProfile(characterId) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let cancelled = false
    if (characterId) loadProfile(characterId).then((url) => { if (!cancelled) setSrc(url) })
    return () => { cancelled = true }
  }, [characterId])
  return src
}

// bg = 행 배경색 — 선택 행(#1C1730)과 기본 행(#111827)의 그라데이션 색을 맞춘다
export function ChargeRowBackdrop({ character, bg }) {
  const src = useAnonymousProfile(character?.id)
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  const rgb = bg === '#1C1730' ? '28,23,48' : '17,24,39'
  // 이미지 자체의 좌우 끝이 행 안에서 선으로 보이지 않게, 얼굴 중심 기준으로 양옆을 페이드
  const f = character.face * 100
  const edgeMask = `linear-gradient(90deg, transparent ${f - 32}%, #000 ${f - 14}%, #000 ${f + 14}%, transparent ${f + 32}%)`
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <img
        src={resizedImageUrl(src, 240, 70)}
        alt=""
        draggable={false}
        decoding="async"
        loading="lazy"
        onError={() => setFailed(true)}
        className="absolute w-auto max-w-none"
        style={{
          height: `${character.scale * 100}%`,
          top: `calc(50% - ${character.scale * character.eye * 100}%)`,
          left: `calc(100% - ${FACE_ANCHOR_PX}px)`,
          transform: `translateX(-${character.face * 100}%)`,
          opacity: 0.6,
          filter: 'saturate(0.9)',
          WebkitMaskImage: edgeMask,
          maskImage: edgeMask,
        }}
      />
      {/* 수량·배지 쪽은 행 배경색으로 덮고, 가격 쪽은 살짝만 어둡게 */}
      <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, rgb(${rgb}) 0%, rgb(${rgb}) 38%, rgba(${rgb},0) 58%, rgba(${rgb},0) 72%, rgba(${rgb},0.7) 100%)` }} />
    </div>
  )
}

export default function LightCardBackdrop({ characterId = LIGHT_CARD_CHARACTER_ID }) {
  const [src, setSrc] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadProfile(characterId).then((url) => { if (!cancelled) setSrc(url) })
    return () => { cancelled = true }
  }, [characterId])

  if (!src || failed) return null
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {/* 오른쪽 상반신 — 리사이즈 경로(280 CSS px)로 egress 절감. 얼굴이 잘리지 않게 위쪽 기준 */}
      <img
        src={resizedImageUrl(src, 280, 75)}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => setFailed(true)}
        className="absolute inset-y-0 right-0 h-full w-[62%] object-cover"
        style={{ objectPosition: '50% 8%', opacity: 0.62, filter: 'saturate(0.92)' }}
      />
      {/* 왼쪽(텍스트 쪽)만 어둡게 — 이미지 왼쪽 끝(38%)까지 완전히 덮어 경계선이 안 보이게, 오른쪽 20% 는 그대로 */}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, #1C1730 0%, #1C1730 40%, rgba(28,23,48,0.8) 50%, rgba(28,23,48,0.25) 66%, rgba(28,23,48,0) 80%)' }} />
      {/* 하단 버튼 영역만 살짝 — 버튼 테두리·글자가 이미지에 묻히지 않게 */}
      <div className="absolute inset-x-0 bottom-0 h-[30%]" style={{ background: 'linear-gradient(0deg, rgba(28,23,48,0.85) 20%, rgba(28,23,48,0) 100%)' }} />
    </div>
  )
}
