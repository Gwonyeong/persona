import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import { goToLogin } from '../../lib/auth'
import { resizedImageUrl, IMG_W } from '../../lib/imageUrl'

// 컨셉 채팅 — A안 '장면으로 초대' (design/concept-chat-2026-12-11/SPEC.md).
// 상황 카드의 기존 title / summary / roles / coverImage 만 쓴다. 캐스팅(/group-chats/cast/:id)·자유 조합(/group-chats/new)
// 로직은 그대로 — 이 화면은 진입점만 바꾼다. 내 단톡방 목록은 /chats?tab=group.
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]'

function getImageUrl(filePath) {
  if (!filePath) return null
  if (filePath.startsWith('http')) return filePath
  return null
}

function Chevron({ size = 16, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  )
}

// 16:9 커버(글자가 커서 내용이 넘치면 그만큼 늘어남) + 하단 그라데이션 위 제목·설명·배역 칩. 커버가 없으면 기존 이모지 + 그라데이션 fallback.
function ConceptCover({ concept, featured, footer }) {
  const cover = getImageUrl(concept.coverImage)
  const roles = Array.isArray(concept.roles) ? concept.roles : []
  return (
    <div className="relative grid grid-cols-1 overflow-hidden rounded-[14px] bg-gradient-to-br from-indigo-900/70 via-gray-900 to-fuchsia-900/50">
      <div className="col-start-1 row-start-1 aspect-video" aria-hidden="true" />
      {cover ? (
        <img src={resizedImageUrl(cover, IMG_W.HERO)} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-x-0 top-[18%] text-center text-6xl drop-shadow-lg" aria-hidden="true">{concept.emoji || '🎬'}</span>
      )}
      {concept.safety === 'NSFW' && (
        <span className="absolute right-2 top-2 rounded bg-rose-500/80 px-1.5 py-0.5 fs-[10px] font-bold text-white">19</span>
      )}
      <div className="relative col-start-1 row-start-1 flex min-h-[60%] self-end flex-col justify-end bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 pt-10">
        <p className={`break-keep font-bold leading-snug text-white ${featured ? 'text-lg' : 'text-base'}`}>{concept.title}</p>
        {concept.summary && (
          <p className={`mt-1 break-keep fs-[13px] leading-[1.45] text-gray-200 ${featured ? 'line-clamp-2' : 'line-clamp-1'}`}>{concept.summary}</p>
        )}
        {roles.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {roles.map((r) => (
              <span key={r.key} className="rounded-full border border-white/60 px-2 py-1 text-xs leading-none text-white">{r.name}</span>
            ))}
          </div>
        )}
        {footer}
      </div>
    </div>
  )
}

export default function GroupChatList() {
  const { t } = useTranslation()
  const { token } = useStore()
  const navigate = useNavigate()
  const [concepts, setConcepts] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    setStatus('loading')
    api.get('/group-concepts')
      .then(({ concepts: items }) => { if (!cancelled) { setConcepts(items || []); setStatus('ready') } })
      .catch(() => { if (!cancelled) setStatus('error') })
    return () => { cancelled = true }
  }, [token, retry])

  const openCast = (concept) => navigate(`/group-chats/cast/${concept.id}`)
  const roleCount = (concept) => (Array.isArray(concept.roles) ? concept.roles.length : 0)
  const castHint = (concept) => {
    const count = roleCount(concept)
    if (!count) return null
    return count === 1 ? t('groupChatList.castOneRole') : t('groupChatList.castAllRoles', { count })
  }
  const [featured, ...rest] = concepts

  // 캐릭터 직접 고르기 — 2~4명 자유 조합. 긴 목록 맨 아래에 묻지 않고 첫 장면 바로 아래.
  const freeComboRow = (
    <button
      type="button"
      onClick={() => navigate('/group-chats/new')}
      className={`flex min-h-16 w-full items-center justify-between gap-3 border-y border-[#303441] py-3 text-left ${FOCUS}`}
      style={NO_TAP}
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold text-[#F5F5F7]">{t('groupChatList.freeCombo')}</span>
        <span className="mt-0.5 block fs-[13px] text-[#BDB9CA]">{t('groupChatList.freeComboDesc')}</span>
      </span>
      <Chevron className="shrink-0 text-gray-400" />
    </button>
  )

  return (
    <div className="fs-scaled px-4 pt-2 pb-4">
      <Helmet>
        <title>{t('groupChatList.title')}</title>
        <meta name="description" content={t('groupChatList.metaDescription')} />
      </Helmet>

      {/* 헤더 48 — 제목 + 내 대화방 */}
      <div className="flex min-h-12 items-center justify-between gap-2">
        <h1 className="whitespace-nowrap fs-[22px] font-bold text-[#F5F5F7]">{t('groupChatList.heading')}</h1>
        {token && (
          <button
            type="button"
            onClick={() => navigate('/chats?tab=group')}
            className={`-mr-2 flex min-h-11 shrink-0 items-center gap-0.5 rounded-xl px-2 text-sm font-medium text-[#BDB9CA] ${FOCUS}`}
            style={NO_TAP}
          >
            {t('groupChatList.myRooms')}
            <Chevron />
          </button>
        )}
      </div>

      {!token ? (
        <div className="py-20 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-800">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500" aria-hidden="true">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <p className="mb-5 text-sm text-[#BDB9CA]">{t('groupChatList.loginPrompt')}</p>
          <button
            type="button"
            onClick={() => goToLogin(navigate)}
            className={`min-h-12 rounded-xl bg-[#8055DF] px-8 text-sm font-bold text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('common.login')}
          </button>
        </div>
      ) : (
        <>
          {/* 도입 */}
          <h2 className="mt-3 break-keep fs-[22px] font-bold leading-[1.4] text-[#F5F5F7]">{t('groupChatList.sceneHeading')}</h2>
          <p className="mt-1 break-keep text-sm leading-[1.5] text-[#BDB9CA]">{t('groupChatList.conceptsHint')}</p>

          {status === 'loading' ? (
            <div className="mt-6" role="status">
              <span className="sr-only">{t('notifications.loading')}</span>
              <div className="space-y-3" aria-hidden="true">
                <div className="aspect-video animate-pulse rounded-[14px] bg-[#111827]" />
                <div className="h-12 animate-pulse rounded-xl bg-[#111827]" />
                <div className="aspect-video animate-pulse rounded-[14px] bg-[#111827]" />
              </div>
            </div>
          ) : status === 'error' ? (
            <div className="py-16 text-center" role="alert">
              <p className="text-sm text-[#BDB9CA]">{t('groupChatList.loadError')}</p>
              <button
                type="button"
                onClick={() => setRetry((v) => v + 1)}
                className={`mt-4 min-h-11 rounded-xl bg-[#111827] px-6 text-sm text-white ${FOCUS}`}
                style={NO_TAP}
              >
                {t('home.discovery.retry')}
              </button>
            </div>
          ) : !featured ? (
            <>
              <p className="py-12 text-center text-sm text-[#BDB9CA]">{t('groupChatList.noConcepts')}</p>
              {freeComboRow}
            </>
          ) : (
            <>
              {/* 첫 장면 — 데이터 순서의 첫 항목을 크게. 카드와 CTA 는 같은 목적지, 버튼 중첩 없음 */}
              <div className="mt-6">
                <button type="button" onClick={() => openCast(featured)} className={`block w-full rounded-[14px] text-left ${FOCUS}`} style={NO_TAP} aria-label={featured.title}>
                  <ConceptCover concept={featured} featured />
                </button>
                {castHint(featured) && <p className="mt-2 fs-[13px] text-[#BDB9CA]">{castHint(featured)}</p>}
                <button
                  type="button"
                  onClick={() => openCast(featured)}
                  className={`mt-3 min-h-12 w-full rounded-xl bg-[#8055DF] text-base font-bold text-white ${FOCUS}`}
                  style={NO_TAP}
                >
                  {t('groupChatList.pickRoles')}
                </button>
              </div>

              <div className="mt-6">{freeComboRow}</div>

              {/* 나머지 상황 */}
              {rest.length > 0 && (
                <ul className="mt-6 space-y-3">
                  {rest.map((concept) => (
                    <li key={concept.id}>
                      <button type="button" onClick={() => openCast(concept)} className={`block w-full rounded-[14px] text-left ${FOCUS}`} style={NO_TAP} aria-label={concept.title}>
                        <ConceptCover
                          concept={concept}
                          footer={castHint(concept) && <p className="mt-2 text-xs text-gray-200">{castHint(concept)}</p>}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
