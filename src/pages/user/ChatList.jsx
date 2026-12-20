import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import { resizedImageUrl, IMG_W } from '../../lib/imageUrl'
import { goToLogin } from '../../lib/auth'
import { timeAgo } from '../../lib/timeFormat'

// 대화 목록 — B안 '최근 대화 바로 이어가기' (design/chat-list-2026-12-11/resume.png + SPEC 공통 규칙).
// 선택 탭의 현재 정렬(updatedAt desc) 첫 방을 '최근 대화' 모듈로 강조하고 나머지를 '다른 대화' 평면 목록으로.
// 고정/추천 기능이 아니며, 검색·편집 중에는 모듈을 숨기고 평면 목록만 보여준다.
// 안 읽음은 updatedAt > lastReadAt boolean 이라 숫자 없이 점만 쓴다.
const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]'

function getImageUrl(filePath) {
  if (!filePath) return null
  if (filePath.startsWith('http')) return filePath
  return null
}

// activeHours 스케줄이 실제로 있을 때만 온라인 판정 — 데이터가 없으면 표시하지 않는다.
function isCharacterOnline(activeHours) {
  if (!activeHours?.schedule) return false
  const hour = new Date().getHours()
  const slot = activeHours.schedule.find((s) => {
    if (s.start < s.end) return hour >= s.start && hour < s.end
    return hour >= s.start || hour < s.end
  })
  return (slot?.status || 'free') === 'free'
}

// 단톡방 대표 썸네일 (프로필 우선 → 첫 스타일의 NEUTRAL 이미지)
function groupMemberThumb(character) {
  if (!character) return null
  const thumb = character.styles?.[0]?.images?.[0]
  return getImageUrl(character.profileImage) || getImageUrl(thumb?.filePath)
}

const isUnreadRow = (r) => !!r.updatedAt && (!r.lastReadAt || new Date(r.updatedAt) > new Date(r.lastReadAt))

const TAB_KEYS = ['normal', 'situation', 'group']

function TrashIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}

function ChatBubbleIcon() {
  return (
    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#111827]">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    </div>
  )
}

function Avatar({ url }) {
  return (
    <div className="sh-12 sw-12 overflow-hidden rounded-full bg-gray-800">
      {url ? (
        <img src={resizedImageUrl(url, IMG_W.LIST_THUMB)} alt="" className="h-full w-full object-cover avatar-crop" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-lg text-gray-600">?</div>
      )}
    </div>
  )
}

function Badge({ children, className = '' }) {
  return (
    <span className={`inline-flex sh-5 min-w-0 shrink-0 items-center gap-1 rounded-md border border-[#A78BFA]/40 bg-[#1C1730] px-1.5 fs-[11px] font-medium text-[#C4B5FD] ${className}`}>
      {children}
    </span>
  )
}

// 목록 행 — 진입 버튼과 삭제 버튼은 형제(중첩 없음). 구분선은 아바타 뒤 텍스트 시작선부터.
function ChatRow({ avatar, name, badge, time, preview, unread, ariaLabel, onOpen, onDelete, deleteLabel, editMode }) {
  return (
    <li className="flex items-stretch">
      <button
        type="button"
        onClick={onOpen}
        aria-label={ariaLabel}
        className={`flex min-h-20 min-w-0 flex-1 items-center gap-3 pl-4 text-left transition-colors active:bg-[#111827] ${FOCUS}`}
        style={NO_TAP}
      >
        <span className="relative shrink-0">{avatar}</span>
        <span className={`flex min-h-20 min-w-0 flex-1 items-center gap-2 border-b border-[#303441] py-3 ${editMode ? '' : 'mr-4'}`}>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={`truncate fs-[15px] font-semibold ${unread ? 'text-[#F5F5F7]' : 'text-gray-300'}`}>{name}</span>
              {badge}
            </span>
            <span className={`mt-0.5 block truncate text-sm leading-[1.4] ${unread ? 'text-[#F5F5F7]' : 'text-[#BDB9CA]'}`}>{preview}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-2 self-start pt-0.5">
            <span className="whitespace-nowrap text-xs text-gray-400">{time}</span>
            {unread && <span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" aria-hidden="true" />}
          </span>
        </span>
      </button>
      {editMode && (
        <span className="flex items-center border-b border-[#303441] pr-2">
          <button
            type="button"
            onClick={onDelete}
            aria-label={deleteLabel}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-red-400 active:bg-red-400/10 ${FOCUS}`}
            style={NO_TAP}
          >
            <TrashIcon />
          </button>
        </span>
      )}
    </li>
  )
}

export default function ChatList() {
  const { t } = useTranslation()
  const { token } = useStore()
  const [conversations, setConversations] = useState([])
  // 진행 중인 상황극(VN) 세션 — 일반 대화와 다른 공간이라 탭으로 분리해 보여준다.
  // 예전엔 캐릭터 채팅방 안의 상황극 아이콘이 유일한 진입로였다 (일반 방을 지우면 도달 불가).
  const [situations, setSituations] = useState([])
  // 단톡방(컨셉 채팅) 대화방 — 원래 /group-chats 탭에 있던 목록. 그 탭은 컨셉 카드 전용이 됐다.
  const [groupChats, setGroupChats] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | error
  // ?tab=group 으로 들어오면 해당 탭부터 — 단톡방에서 뒤로가기 시 이 목록으로 돌아온다.
  const [searchParams] = useSearchParams()
  const initialTab = searchParams.get('tab')
  const [tab, setTab] = useState(TAB_KEYS.includes(initialTab) ? initialTab : 'normal') // 'normal' | 'situation' | 'group'
  const [search, setSearch] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()
  const dialogCancelRef = useRef(null)
  const lastFocusRef = useRef(null)

  // silent: 폴링 갱신 — 이미 목록이 있으면 스켈레톤/오류로 덮지 않는다.
  const load = (silent = false) => {
    if (!token) return
    if (!silent) setStatus('loading')
    api.get('/conversations')
      .then(({ conversations, situations }) => {
        setConversations(conversations || [])
        setSituations(Array.isArray(situations) ? situations : [])
        setStatus('ready')
      })
      .catch(() => { if (!silent) setStatus('error') })
    api.get('/group-chats').then(({ groupChats }) => setGroupChats(groupChats || [])).catch(() => {})
  }

  useEffect(() => { load() }, [token])

  // 폴링 이벤트로 자동 갱신
  useEffect(() => {
    const handler = () => load(true)
    window.addEventListener('conversations-updated', handler)
    return () => window.removeEventListener('conversations-updated', handler)
  }, [token])

  // 삭제 확인 모달 — 열릴 때 취소 버튼으로 포커스, 닫히면 연 버튼으로 복원, Esc 로 닫기.
  useEffect(() => {
    if (!deleteTarget) return
    dialogCancelRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape' && !deleting) setDeleteTarget(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteTarget, deleting])

  const openDelete = (target) => {
    lastFocusRef.current = document.activeElement
    setDeleteTarget(target)
  }
  const closeDelete = () => {
    setDeleteTarget(null)
    const el = lastFocusRef.current
    // 삭제된 행의 버튼은 사라지므로 DOM 에 남아 있을 때만 복원.
    requestAnimationFrame(() => { if (el && document.contains(el)) el.focus() })
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      if (deleteTarget.kind === 'group') {
        await api.delete(`/group-chats/${deleteTarget.id}`)
        setGroupChats((prev) => prev.filter((g) => g.id !== deleteTarget.id))
        closeDelete()
        return
      }
      // 상황극 세션도 같은 soft-delete 라우트를 탄다 (row 단위라 일반 대화에 영향 없음).
      await api.delete(`/conversations/${deleteTarget.id}`)
      if (deleteTarget.kind === 'situation') {
        setSituations((prev) => prev.filter((s) => s.id !== deleteTarget.id))
      } else {
        setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id))
      }
      closeDelete()
    } catch (error) {
      console.error(error)
    } finally {
      setDeleting(false)
    }
  }

  // 1:1 대화 (단톡방은 아래 group 탭) — updatedAt 내림차순 정렬
  const sorted = [...conversations].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))

  const q = search.trim().toLowerCase()
  const filteredConversations = q
    ? sorted.filter((c) => c.character.name.toLowerCase().includes(q))
    : sorted

  // 상황극은 캐릭터명·카드 제목 둘 다로 검색된다.
  const filteredSituations = q
    ? situations.filter(
        (s) =>
          s.character.name.toLowerCase().includes(q) ||
          (s.title || '').toLowerCase().includes(q),
      )
    : situations

  // 단톡방은 방 제목·멤버 이름으로 검색된다.
  const filteredGroupChats = [...groupChats]
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .filter((gc) => {
      if (!q) return true
      const title = (gc.title || '').toLowerCase()
      const memberNames = (gc.members || []).map((m) => (m.character?.name || '').toLowerCase()).join(' ')
      return title.includes(q) || memberNames.includes(q)
    })

  // 상황극·단톡방 탭은 항목이 있을 때만 노출. 마지막 항목을 지우면 탭이 사라지므로 일반 목록으로 되돌린다.
  const tabs = [
    { key: 'normal', label: t('chatList.tabNormal'), dot: false },
    situations.length > 0 && { key: 'situation', label: t('chatList.tabSituation'), dot: situations.some(isUnreadRow) },
    groupChats.length > 0 && { key: 'group', label: t('chatList.tabGroup'), dot: groupChats.some(isUnreadRow) },
  ].filter(Boolean)
  const activeTab = tabs.some((x) => x.key === tab) ? tab : 'normal'
  const isSituationTab = activeTab === 'situation'
  const isGroupTab = activeTab === 'group'
  const hasAny = conversations.length > 0 || situations.length > 0 || groupChats.length > 0

  // 탭별 행 모델로 통일 — 모듈/목록이 같은 데이터를 쓴다.
  const toRow = {
    normal: (conv) => {
      const thumb = conv.character.styles?.[0]?.images?.[0]
      // V2(스토리) 채팅 — 서버가 isV2 boolean으로 표시 (dataV2 자체는 응답 size 절감 위해 제외).
      const isV2 = !!conv.isV2
      return {
        key: `c-${conv.id}`,
        name: conv.character.name,
        photo: getImageUrl(conv.character.profileImage) || getImageUrl(thumb?.filePath),
        badge: isV2 ? t('story.badge') : null,
        preview: (conv.lastCharMessage || conv.messages?.[0])?.content || t('chatList.startChat'),
        updatedAt: conv.updatedAt,
        unread: isUnreadRow(conv),
        online: isCharacterOnline(conv.character.activeHours),
        path: isV2 ? `/chats-v2/${conv.id}` : `/chats/${conv.id}`,
        deleteTarget: { id: conv.id, kind: 'normal', name: conv.character.name },
      }
    },
    situation: (s) => {
      const cardTitle = s.title || t('situationCards.title')
      return {
        key: `s-${s.id}`,
        name: s.character.name,
        photo: getImageUrl(s.character.profileImage) || getImageUrl(s.character.thumb),
        badge: cardTitle,
        badgeEmoji: s.emoji,
        preview: s.preview || t('chatList.startChat'),
        updatedAt: s.updatedAt,
        unread: isUnreadRow(s),
        online: false,
        path: `/vn/${s.id}`,
        deleteTarget: { id: s.id, kind: 'situation', name: s.character.name, title: cardTitle },
      }
    },
    group: (gc) => {
      const memberNames = (gc.members || []).map((m) => m.character?.name).filter(Boolean).join(', ')
      const displayTitle = gc.title || memberNames || '...'
      return {
        key: `g-${gc.id}`,
        name: displayTitle,
        members: gc.members || [],
        preview: gc.preview?.content || t('chatList.startChat'),
        updatedAt: gc.updatedAt,
        unread: isUnreadRow(gc),
        online: false,
        path: `/group-chats/${gc.id}`,
        deleteTarget: { id: gc.id, kind: 'group', name: displayTitle },
      }
    },
  }
  const rows = isGroupTab
    ? filteredGroupChats.map(toRow.group)
    : isSituationTab
      ? filteredSituations.map(toRow.situation)
      : filteredConversations.map(toRow.normal)

  // 최근 대화 모듈 — 1:1·상황극 탭에서, 검색·편집 중이 아닐 때만. 강조한 방은 아래 목록에 중복 노출하지 않는다.
  // 컨셉 채팅 탭은 대표 사진이 한 명으로 정해지지 않아 평면 목록만 쓴다.
  const showFeatured = !isGroupTab && !q && !editMode && rows.length > 0
  const featured = showFeatured ? rows[0] : null
  const listRows = showFeatured ? rows.slice(1) : rows

  const rowAria = (row) => [row.name, row.badge, row.unread ? t('chatList.unreadAria') : null, timeAgo(row.updatedAt)].filter(Boolean).join(', ')

  const renderAvatar = (row) => {
    if (row.members) {
      return (
        <div className="grid sh-12 sw-12 grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-full bg-gray-800">
          {row.members.slice(0, 4).map((m, i) => {
            const url = groupMemberThumb(m.character)
            return (
              <div key={i} className="overflow-hidden bg-gray-700">
                {url ? <img src={resizedImageUrl(url, IMG_W.LIST_THUMB)} alt="" className="h-full w-full object-cover avatar-crop" /> : null}
              </div>
            )
          })}
        </div>
      )
    }
    return (
      <>
        <Avatar url={row.photo} />
        {row.online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#030712] bg-green-500" aria-hidden="true" />}
      </>
    )
  }

  const renderBadge = (row) => {
    if (row.members) {
      // 인원 수 — 안 읽음 배지가 아니다.
      return <Badge className="text-gray-300">{t('chatList.memberCount', { count: row.members.length })}</Badge>
    }
    if (!row.badge) return null
    return (
      <Badge className={row.badgeEmoji ? 'max-w-[55%]' : ''}>
        {row.badgeEmoji && <span className="shrink-0" aria-hidden="true">{row.badgeEmoji}</span>}
        <span className="truncate">{row.badge}</span>
      </Badge>
    )
  }

  return (
    <div className="fs-scaled pb-4">
      <Helmet>
        <title>{t('chatList.title')}</title>
        <meta name="description" content={t('chatList.metaDescription')} />
      </Helmet>

      {/* 헤더 48 — 제목 + 편집 */}
      <div className="flex min-h-12 items-center justify-between gap-2 px-4 pt-2">
        <h1 className="fs-[22px] font-bold text-[#F5F5F7]">{t('chatList.heading')}</h1>
        {token && hasAny && status === 'ready' && (
          <button
            type="button"
            onClick={() => setEditMode((prev) => !prev)}
            aria-pressed={editMode}
            aria-label={editMode ? t('chatList.doneEditAria') : t('chatList.editAria')}
            className={`-mr-2 flex h-11 w-11 items-center justify-center rounded-full transition-colors ${editMode ? 'bg-[#1C1730] text-[#A78BFA]' : 'text-gray-300'} ${FOCUS}`}
            style={NO_TAP}
          >
            {editMode ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            )}
          </button>
        )}
      </div>

      {!token ? (
        <div className="px-4 py-20 text-center">
          <ChatBubbleIcon />
          <p className="mb-1 font-semibold text-[#F5F5F7]">{t('chatList.myMessages')}</p>
          <p className="mb-5 text-sm text-[#BDB9CA]">{t('chatList.loginPrompt')}</p>
          <button
            type="button"
            onClick={() => goToLogin(navigate)}
            className={`min-h-12 rounded-xl bg-[#8055DF] px-8 text-sm font-bold text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('common.login')}
          </button>
        </div>
      ) : status === 'loading' ? (
        <div className="mt-3 px-4" role="status">
          <span className="sr-only">{t('common.loading')}</span>
          <div className="space-y-3" aria-hidden="true">
            <div className="h-11 animate-pulse rounded-xl bg-[#111827]" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex min-h-20 items-center gap-3">
                <div className="sh-12 sw-12 shrink-0 animate-pulse rounded-full bg-[#111827]" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-1/3 animate-pulse rounded bg-[#111827]" />
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#111827]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : status === 'error' ? (
        <div className="px-4 py-20 text-center" role="alert">
          <ChatBubbleIcon />
          <p className="text-sm text-[#BDB9CA]">{t('chatList.loadError')}</p>
          <button
            type="button"
            onClick={() => load()}
            className={`mt-4 min-h-11 rounded-xl bg-[#111827] px-6 text-sm text-white ${FOCUS}`}
            style={NO_TAP}
          >
            {t('home.discovery.retry')}
          </button>
        </div>
      ) : (
        <>
          {/* 일반 / 상황극 / 컨셉 채팅 — 일반 외 탭이 하나라도 있을 때만 노출 */}
          {tabs.length > 1 && (
            <div className="mt-2 flex gap-2 px-4" role="tablist">
              {tabs.map((item) => {
                const selected = activeTab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={item.dot && !selected ? `${item.label}, ${t('chatList.unreadAria')}` : undefined}
                    onClick={() => setTab(item.key)}
                    className={`relative flex min-h-11 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full border px-2 text-sm font-semibold transition-colors ${
                      selected ? 'border-[#8055DF] bg-[#8055DF] text-white' : 'border-[#303441] bg-[#111827] text-[#BDB9CA]'
                    } ${FOCUS}`}
                    style={NO_TAP}
                  >
                    {item.label}
                    {item.dot && !selected && <span className="absolute right-3 top-2 h-1.5 w-1.5 rounded-full bg-[#A78BFA]" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          )}

          {/* 검색 44 — 입력 16px(모바일 자동 확대 방지) */}
          {hasAny && (
            <div className="mt-3 px-4">
              <label className="relative block">
                <span className="sr-only">{t('chatList.searchPlaceholder')}</span>
                <svg className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('chatList.searchPlaceholder')}
                  className="h-11 w-full rounded-xl border border-[#303441] bg-[#111827] pl-[42px] pr-4 text-[length:max(16px,calc(16px*var(--ui-scale)))] text-[#F5F5F7] placeholder-gray-500 focus:border-[#A78BFA] focus:outline-none"
                />
              </label>
            </div>
          )}

          {rows.length === 0 ? (
            q ? (
              <div className="px-4 py-16 text-center">
                <p className="text-sm text-[#BDB9CA]">{t('chatList.noSearchResults')}</p>
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className={`mt-4 min-h-11 rounded-xl bg-[#111827] px-6 text-sm text-white ${FOCUS}`}
                  style={NO_TAP}
                >
                  {t('chatList.clearSearch')}
                </button>
              </div>
            ) : (
              <div className="px-4 py-20 text-center">
                <ChatBubbleIcon />
                <p className="text-sm font-semibold text-[#F5F5F7]">{t('chatList.noChats')}</p>
                <p className="mt-1 fs-[13px] text-[#BDB9CA]">{t('chatList.noChatsHint')}</p>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className={`mt-5 min-h-11 rounded-xl bg-[#8055DF] px-6 text-sm font-bold text-white ${FOCUS}`}
                  style={NO_TAP}
                >
                  {t('chatList.goHome')}
                </button>
              </div>
            )
          ) : (
            <>
              {featured && (
                <div className="mt-4 px-4">
                  <button
                    type="button"
                    onClick={() => navigate(featured.path)}
                    aria-label={`${t('chatList.recentChat')}: ${rowAria(featured)}`}
                    className={`relative block min-h-[168px] w-full overflow-hidden rounded-[14px] border border-[#303441] bg-[#1C1730] text-left ${FOCUS}`}
                    style={NO_TAP}
                  >
                    {featured.photo && (
                      <>
                        <img
                          src={resizedImageUrl(featured.photo, IMG_W.CARD)}
                          alt=""
                          className="absolute inset-y-0 right-0 h-full w-[45%] object-cover object-top max-[359px]:w-[35%]"
                        />
                        <span className="absolute inset-y-0 right-0 w-[45%] bg-gradient-to-r from-[#1C1730] via-[#1C1730]/40 to-transparent max-[359px]:w-[35%]" aria-hidden="true" />
                      </>
                    )}
                    <span className={`relative flex flex-col p-4 ${featured.photo ? 'w-[62%] max-[359px]:w-[70%]' : 'w-full'}`}>
                      <span className="fs-[13px] font-semibold text-[#A78BFA]">{t('chatList.recentChat')}</span>
                      <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span className="min-w-0 truncate text-lg font-bold text-[#F5F5F7]">{featured.name}</span>
                        {renderBadge(featured)}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-400">
                        {timeAgo(featured.updatedAt)}
                        {featured.unread && <span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" aria-hidden="true" />}
                      </span>
                      <span className="mt-2 line-clamp-2 break-keep text-sm leading-[1.4] text-[#F5F5F7]">{featured.preview}</span>
                      <span className="mt-3 inline-flex min-h-11 items-center justify-center self-start rounded-xl bg-[#8055DF] px-4 text-sm font-bold text-white">
                        {t('chatList.continueChat')}
                      </span>
                    </span>
                  </button>
                </div>
              )}

              {listRows.length > 0 && (
                <>
                  {featured && <h2 className="mt-6 px-4 text-base font-bold text-[#F5F5F7]">{t('chatList.otherChats')}</h2>}
                  <ul className={featured ? 'mt-1' : 'mt-2'}>
                    {listRows.map((row) => (
                      <ChatRow
                        key={row.key}
                        avatar={renderAvatar(row)}
                        name={row.name}
                        badge={renderBadge(row)}
                        time={timeAgo(row.updatedAt)}
                        preview={row.preview}
                        unread={row.unread}
                        ariaLabel={rowAria(row)}
                        onOpen={() => navigate(row.path)}
                        editMode={editMode}
                        deleteLabel={t('chatList.deleteAria', { name: row.name })}
                        onDelete={() => openDelete(row.deleteTarget)}
                      />
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}

      {/* 삭제 확인 모달 — UserLayout(relative) 기준 absolute, 480 컨테이너 안. 하단 탭바(z-60) 위로. */}
      {deleteTarget && (
        <div className="absolute inset-0 z-[70] flex items-center justify-center bg-black/60 px-6" onClick={() => !deleting && closeDelete()}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="chatlist-delete-title"
            aria-describedby="chatlist-delete-desc"
            className="w-full max-w-sm rounded-2xl border border-[#303441] bg-[#111827] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="chatlist-delete-title" className="mb-2 text-lg font-bold text-white">
              {deleteTarget.kind === 'group' ? t('groupChat.deleteTitle') : t('chatList.deleteTitle')}
            </h3>
            <p id="chatlist-delete-desc" className="mb-6 text-sm leading-relaxed text-[#BDB9CA]">
              {deleteTarget.kind === 'group'
                ? t('groupChat.deleteDescription')
                : deleteTarget.kind === 'situation'
                ? t('chatList.deleteSituationDescription', { title: deleteTarget.title })
                : t('chatList.deleteDescription', { name: deleteTarget.name })}
            </p>
            <div className="flex gap-2">
              <button
                ref={dialogCancelRef}
                type="button"
                onClick={closeDelete}
                disabled={deleting}
                className={`min-h-11 flex-1 rounded-xl bg-gray-800 text-sm font-medium text-gray-200 ${FOCUS}`}
                style={NO_TAP}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className={`min-h-11 flex-1 rounded-xl bg-red-600 text-sm font-medium text-white disabled:opacity-50 ${FOCUS}`}
                style={NO_TAP}
              >
                {deleting ? t('common.deleting') : t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
