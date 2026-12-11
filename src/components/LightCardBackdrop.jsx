import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { resizedImageUrl } from '../lib/imageUrl'

// 마스크 상점 LIGHT 카드 배경 캐릭터 — 이 ID 하나만 바꾸면 된다.
// 상점은 비로그인·SAFE ON·미인증·Play 심사 화면에도 보이므로 반드시 SFW 기본 프로필 캐릭터만.
// 후보(2026-12-11, CharacterStat 유저 메시지 상위 16명 중 노출 적은 기본 프로필): 81 한지유 · 176 미나세 리오 · 144 송다연
export const LIGHT_CARD_CHARACTER_ID = 81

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
      {/* 오른쪽 상반신 — 리사이즈 경로(240 CSS px)로 egress 절감, 채도·밝기 낮추고 살짝 블러 */}
      <img
        src={resizedImageUrl(src, 240, 70)}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => setFailed(true)}
        className="absolute inset-y-0 right-0 h-full w-[60%] object-cover object-top"
        style={{ opacity: 0.3, filter: 'saturate(0.6) blur(1px)' }}
      />
      {/* 왼쪽 → 오른쪽 짙은 그라데이션 + 아래쪽 페이드 — 가격·혜택·버튼 위로는 거의 비치지 않게 */}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, #1C1730 38%, rgba(28,23,48,0.7) 62%, rgba(28,23,48,0.15) 100%)' }} />
      <div className="absolute inset-x-0 bottom-0 h-1/3" style={{ background: 'linear-gradient(0deg, #1C1730 15%, rgba(28,23,48,0) 100%)' }} />
    </div>
  )
}
