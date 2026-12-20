import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import { resizedImageUrl, IMG_W } from '../lib/imageUrl'

// 홈 '새로운 의상' 로우 — 상점에 공개된 최신 의상을 의상 썸네일 원형으로 노출.
// RecentStoriesRow와 동일한 UI 패턴(그라데이션 링 원형 + 하단 라벨).
// 미인증/비로그인 유저에게 성인전용 의상은 SAFETY 처리(썸네일 완전 숨김).
export default function NewOutfitsRow({ hideWhenEmpty = false, safetyMode = false }) {
  const { t } = useTranslation()
  // 응답을 요청 키(SAFE·인증 상태)와 함께 저장 — 렌더 시 현재 키와 다르면 이전 응답을 쓰지 않는다.
  // effect 의 초기화는 커밋 뒤에 돌아서, SAFE 로 바뀐 첫 렌더에 SAFE OFF 응답이 그려지는 틈이 생긴다.
  const [result, setResult] = useState(null)
  const navigate = useNavigate()
  const user = useStore((s) => s.user)

  // SAFE ON → safe=1 로 미인증과 같은 계약(성인전용 제외 + 흥분 이미지 썸네일 금지)을 받는다.
  // 토글 시 이전 응답은 즉시 비우고(null) 다시 받는다.
  const requestKey = `${safetyMode ? 1 : 0}:${user?.id ?? ''}:${user?.adultVerified ? 1 : 0}`
  useEffect(() => {
    let cancelled = false
    api
      .get(`/characters/shop/new-styles?limit=10${safetyMode ? '&safe=1' : ''}`)
      .then(({ items }) => { if (!cancelled) setResult({ key: requestKey, items: items || [] }) })
      .catch(() => { if (!cancelled) setResult({ key: requestKey, items: [] }) })
    return () => { cancelled = true }
  }, [requestKey, safetyMode])
  const outfits = result?.key === requestKey ? result.items : null

  // 로딩 중 깜빡임 방지 — 비어있는 게 확정된 후에만 처리
  if (outfits === null || (hideWhenEmpty && outfits.length === 0)) return null

  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[length:calc(14px*var(--ui-scale))] font-semibold text-gray-200">
            {t('home.newOutfits')}
          </h2>
          <span
            className="px-1.5 py-[1px] bg-red-500 text-white text-[length:max(9px,calc(9px*var(--ui-scale)))] font-bold rounded-md leading-none"
            style={{ letterSpacing: '0.03em' }}
          >
            NEW
          </span>
        </div>
      </div>

      {outfits.length === 0 ? (
        <p className="text-[length:calc(12px*var(--ui-scale))] text-gray-500 py-3 text-center">
          {t('home.noOutfits')}
        </p>
      ) : (
        <div className="flex gap-3 overflow-x-auto scrollbar-hide pb-1">
          {outfits.map((o) => {
            const needVerify = o.adultOnly && (safetyMode || !user?.adultVerified)
            return (
              <button
                key={o.styleId}
                onClick={() => navigate('/mask-shop?tab=styles')}
                className="flex flex-col items-center gap-1.5 flex-shrink-0 w-[calc(80px*var(--ui-scale))]"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <div className="relative w-[calc(64px*var(--ui-scale))] h-[calc(64px*var(--ui-scale))] rounded-full p-[2px] bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400">
                  <div className="w-full h-full rounded-full bg-gray-950 p-[2px]">
                    <div className="relative w-full h-full rounded-full overflow-hidden bg-gray-800">
                      {/* 미인증 유저 성인전용 의상: 썸네일 완전 숨김 + SAFETY */}
                      {o.thumbnailUrl && !needVerify && (
                        <img
                          src={resizedImageUrl(o.thumbnailUrl, IMG_W.LIST_THUMB)}
                          alt={o.name || ''}
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-cover avatar-crop"
                        />
                      )}
                      {needVerify && (
                        <div className="absolute inset-0 flex items-center justify-center bg-gray-800 pointer-events-none">
                          <span className="text-[length:max(9px,calc(9px*var(--ui-scale)))] font-bold tracking-wide text-white/90 uppercase">safety</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-center gap-0.5 w-full px-0.5">
                  {o.characterName && (
                    <div className="flex items-center gap-1 max-w-full">
                      {o.characterProfileImage ? (
                        <img
                          src={resizedImageUrl(o.characterProfileImage, IMG_W.AVATAR_TINY)}
                          alt=""
                          draggable={false}
                          className="w-[calc(14px*var(--ui-scale))] h-[calc(14px*var(--ui-scale))] rounded-full object-cover avatar-crop flex-shrink-0 ring-1 ring-gray-700"
                        />
                      ) : (
                        <div className="w-[calc(14px*var(--ui-scale))] h-[calc(14px*var(--ui-scale))] rounded-full bg-gray-800 flex-shrink-0" />
                      )}
                      <span className="text-[length:max(11px,calc(11px*var(--ui-scale)))] text-gray-200 truncate">
                        {o.characterName}
                      </span>
                    </div>
                  )}
                  <span className="text-[length:max(10px,calc(10px*var(--ui-scale)))] text-gray-500 w-full text-center truncate leading-tight">
                    {o.name}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
