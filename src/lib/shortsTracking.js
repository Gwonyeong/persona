import { useEffect, useRef } from 'react'

// 쇼츠 GA4 이벤트. 조회는 pesona-19/_perf/shorts-visits.js.
// content_id(컷)·value 는 GA 관리자에서 맞춤 측정기준을 등록하지 않아도 리포트에서 바로 쓸 수 있는 매개변수다.
//   shorts_view    컷을 1초 이상 봄 (피드를 여는 동안 컷마다 1회) → 본 컷 수
//   shorts_dwell   컷에 머문 시간, value = 초 → 합계가 쇼츠 체류 시간
//   shorts_unlock  영상 해금, value = 쓴 마스크
//   shorts_mask_short / shorts_like / shorts_follow / shorts_chat_click / shorts_end
// source = 'feed'(쇼츠 피드) | 'liked'(보관함의 좋아요 모아보기) — 두 화면 성과를 나눠 보기 위해
const MIN_VIEW_MS = 1000

export function trackShorts(name, item, params) {
  window.gtag?.('event', `shorts_${name}`, {
    content_type: 'shorts',
    ...(item ? { content_id: String(item.id), character_id: String(item.characterId) } : {}),
    ...params,
  })
}

// 지금 보이는 컷의 조회·체류를 잰다. 앱을 내리거나 화면을 끈 동안은 시간에서 뺀다.
export function useShortsViewTracking(item, index, source = 'feed') {
  const viewedRef = useRef(new Set())
  const id = item?.id
  const characterId = item?.characterId

  useEffect(() => {
    if (!id) return
    const cut = { id, characterId }
    let startedAt = null
    let timer = null
    const start = () => {
      if (startedAt !== null || document.hidden) return
      startedAt = performance.now()
      if (viewedRef.current.has(id)) return
      timer = setTimeout(() => {
        viewedRef.current.add(id)
        trackShorts('view', cut, { position: index + 1, source })
      }, MIN_VIEW_MS)
    }
    const stop = () => {
      if (startedAt === null) return
      clearTimeout(timer)
      const ms = performance.now() - startedAt
      startedAt = null
      if (ms >= MIN_VIEW_MS) trackShorts('dwell', cut, { value: Math.round(ms / 100) / 10, position: index + 1, source })
    }
    const onVisibility = () => (document.hidden ? stop() : start())
    start()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', stop)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', stop)
    }
  }, [id, characterId, index, source])
}
