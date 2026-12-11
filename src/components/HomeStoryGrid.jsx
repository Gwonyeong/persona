import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import StoryGridCard from './StoryGridCard'
import useStore from '../store/useStore'

// 홈 — 최근 공개 스토리 썸네일 그리드 (한 줄 3개 × 최대 2줄). 전부 보려면 헤더의 "전체보기" → /storylines.
// 데이터는 /storylines/recent (완료한 스토리 제외, publishedAt 최신순). 썸네일은 서버가
// thumbnailImage → coverImage → 캐릭터 프로필 순으로 폴백해서 내려준다.
const COLS = 3
const MAX_ROWS = 2
const LIMIT = COLS * MAX_ROWS

export default function HomeStoryGrid({ showEmpty = false, safetyMode = false }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const token = useStore((state) => state.token)
  const adultVerified = useStore((state) => state.user?.adultVerified)
  // 응답을 요청 키와 함께 저장 — SAFE 를 토글한 직후 첫 렌더나, 늦게 도착한 이전 요청 응답이 새 목록을 덮지 않게 한다
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const requestKey = `${safetyMode ? 1 : 0}:${i18n.language}:${token || ''}:${adultVerified ? 1 : 0}:${retry}`

  // 언어 게이트 없음 — 2026-10-06 라이브 스토리 전편 ja 번역 완료(server/docs/storyline-i18n.md).
  // 서버가 Accept-Language 에 맞춰 제목·대사를 내려준다. 음성은 ja 가 없으면 ko 로 폴백.
  // SAFE ON → safe=1: 서버가 19금을 빼고 limit 을 채운다 (클라이언트에서 거르면 최신 6개가 전부 19금일 때 비어 버린다)
  useEffect(() => {
    let cancelled = false
    api
      .get(`/storylines/recent?limit=${LIMIT}${safetyMode ? '&safe=1' : ''}`)
      .then(({ storylines }) => { if (!cancelled) setResult({ key: requestKey, stories: (storylines || []).slice(0, LIMIT), failed: false }) })
      .catch(() => { if (!cancelled) setResult({ key: requestKey, stories: [], failed: true }) })
    return () => { cancelled = true }
  }, [requestKey, safetyMode])
  const current = result?.key === requestKey ? result : null
  const stories = current ? current.stories : null
  const failed = !!current?.failed

  // 서버 safe=1 에 더해 렌더 단계에서도 19금을 뺀다 (방어선)
  const visible = stories && (safetyMode ? stories.filter((s) => !s.adultOnly) : stories)
  const empty = !visible || visible.length === 0
  if (empty && !showEmpty) return null

  return (
    <div className="mb-4">
      <div className="flex items-center gap-1.5 mb-2">
        <h2 className="text-lg font-bold text-white">{t('home.recentStories')}</h2>
        <span
          className="px-1.5 py-[1px] bg-red-500 text-white text-[9px] font-bold rounded-md leading-none"
          style={{ letterSpacing: '0.03em' }}
        >
          NEW
        </span>
        <button
          onClick={() => navigate('/storylines')}
          className="ml-auto flex items-center gap-0.5 text-xs text-gray-400 active:text-white"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('storyline.viewAll')}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {empty ? (
        // 빈/오류 상태에서도 헤더의 전체보기는 유지 — /recent 는 완료작을 빼므로 전부 완료한 유저의 재진입 경로
        <div className="home-discovery-empty" role="status">
          <p>{t(!visible ? 'home.discovery.loading' : failed ? 'home.discovery.loadError' : 'home.noStories')}</p>
          {failed && (
            <button type="button" onClick={() => setRetry((value) => value + 1)} style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
              {t('home.discovery.retry')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {visible.map((s) => <StoryGridCard key={s.id} story={s} />)}
        </div>
      )}
    </div>
  )
}
