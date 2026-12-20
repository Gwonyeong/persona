import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import StoryGridCard from './StoryGridCard'
import { FollowedContentEmpty } from './HomeFollowFilter'
import useStore from '../store/useStore'

// 전체 스토리(완료작 포함). total·offset은 시나리오/단독 스토리 카드 수 기준이다.
// GET /storylines?limit=30&offset=N[&safe=1][&followed=1] → { storylines, total, limit, offset }
const PAGE = 30
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const storyKey = (story) => story.scenarioId ? `scenario:${story.scenarioId}` : `story:${story.id}`

export default function HomeStoryGrid({ showEmpty = false, safetyMode = false, followedOnly = false }) {
  const { i18n } = useTranslation()
  const token = useStore((state) => state.token)
  const adultVerified = !!useStore((state) => state.user?.adultVerified)
  // SAFE·언어·계정이 바뀐 첫 렌더부터 이전 카드를 지우고 페이지 상태를 초기화한다.
  const requestKey = JSON.stringify([safetyMode, followedOnly, i18n.language, token, adultVerified])
  return <StoryPages key={requestKey} showEmpty={showEmpty} safetyMode={safetyMode} followedOnly={followedOnly} />
}

function StoryPages({ showEmpty, safetyMode, followedOnly }) {
  const { t } = useTranslation()
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState({ stories: [], nextOffset: 0, hasMore: false, loading: true, error: false })
  const sentinelRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    setPage((previous) => ({ ...previous, loading: true, error: false }))
    api.get(`/storylines?limit=${PAGE}&offset=${offset}${safetyMode ? '&safe=1' : ''}${followedOnly ? '&followed=1' : ''}`)
      .then(({ storylines = [], total }) => {
        if (cancelled) return
        setPage((previous) => {
          const seen = new Set(previous.stories.map(storyKey))
          const added = storylines.filter((story) => {
            const key = storyKey(story)
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
          const nextOffset = offset + storylines.length
          return { stories: [...previous.stories, ...added], nextOffset, hasMore: storylines.length > 0 && nextOffset < total, loading: false, error: false }
        })
      })
      .catch(() => { if (!cancelled) setPage((previous) => ({ ...previous, loading: false, error: true })) })
    return () => { cancelled = true }
  }, [offset, retry, safetyMode, followedOnly])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !page.hasMore || page.loading || page.error) return
    // 실제 스크롤 컨테이너인 main을 기준으로, 끝에 도달하기 직전 다음 페이지를 읽는다.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setOffset(page.nextOffset)
    }, { root: sentinel.closest('main'), rootMargin: '300px 0px' })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [page.hasMore, page.loading, page.error, page.nextOffset])

  // 서버 safe=1에 더해 렌더 단계에서도 성인 전용 카드를 제외한다.
  const visible = safetyMode ? page.stories.filter((story) => !story.adultOnly) : page.stories
  if (!visible.length && !showEmpty && !page.loading && !page.error && !page.hasMore) return null

  const status = followedOnly && !page.error && !page.loading && !page.hasMore ? <FollowedContentEmpty kind="stories" /> : (
    <div className="home-discovery-empty" role={page.error ? 'alert' : 'status'}>
      <p>{t(page.error ? 'home.discovery.loadError' : page.loading || page.hasMore ? 'home.discovery.loading' : followedOnly ? 'home.followedFilter.storiesEmpty' : 'home.noStories')}</p>
      {page.error && <button type="button" style={NO_TAP} onClick={() => setRetry((value) => value + 1)}>{t('home.discovery.retry')}</button>}
    </div>
  )

  return (
    <div className="mb-4">
      <h2 className="mb-2 text-[length:calc(18px*var(--ui-scale))] font-bold text-white">{t(followedOnly ? 'home.followedFilter.storiesTitle' : 'storyline.allTitle')}</h2>
      {visible.length > 0 ? (
        <div className="home-character-grid">
          {visible.map((story) => <StoryGridCard key={storyKey(story)} story={story} />)}
        </div>
      ) : status}
      {page.hasMore && <div ref={sentinelRef} className="home-outfits-more">{status}</div>}
    </div>
  )
}
