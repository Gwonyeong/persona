import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import MaskIcon from './MaskIcon'

const MAX_FACT_LEN = 100
const MAX_BACKGROUND_LEN = 500
const MAX_ADDRESS_LEN = 20
// 캐릭터의 상황·직업·거주지. 처음부터 들어 있고 슬롯을 차지하지 않는다.
const BACKGROUND_LABELS = {
  'background.premise': 'memory.modal.backgroundPremise',
  'background.occupation': 'memory.modal.backgroundOccupation',
  'background.residence': 'memory.modal.backgroundResidence',
}
const isBackground = (item) => item?.kind === 'BACKGROUND'
const slotsUsed = (items) => items.filter((item) => !isBackground(item)).length

const factOf = (item) => (typeof item === 'string' ? item : item?.fact || '')
const pinnedOf = (item) => !!(item && typeof item === 'object' && item.pinned)
// 화면 표시용. "회식·DM"이 가운뎃점에서 갈라지지 않게 보이지 않는 연결 문자를 넣는다. 저장 값은 바꾸지 않는다.
const keepDots = (s) => s.replace(/·/g, '\u2060·\u2060')
const clampLen = (v, max) => [...v].slice(0, max).join('')

// 캐릭터의 장기기억(LTM) 슬롯을 보여주고 직접 편집하는 풀페이지 뷰.
// 480px 컨테이너 안에서 absolute inset-0으로 전체를 덮음 (CLAUDE.md 정책).
// 유저는 기억을 직접 추가/수정/삭제/고정할 수 있다. 고정(🔒) 기억은 AI가 지우지 못한다.
// 채팅 페이지 '책' 버튼에서 호출. 열릴 때 최신 상태 fetch.
export default function MemoryModal({ open, conversationId, characterName, onClose, onUpdate }) {
  const { t, i18n } = useTranslation()
  // 한글은 단어 중간에서 줄이 바뀌지 않게 한다. 일본어는 띄어쓰기가 없어 기본 줄바꿈을 쓴다.
  const wrapClass = i18n.language?.startsWith('ja') ? 'break-words' : 'break-keep break-words'
  const user = useStore((s) => s.user)
  const setUser = useStore((s) => s.setUser)

  const [loading, setLoading] = useState(false)
  const [state, setState] = useState(null) // { slot, longTermMemory }
  const [unlocking, setUnlocking] = useState(false)
  const [toast, setToast] = useState(null) // { kind: 'success' | 'error', text }

  // 편집 상태: editingIdx = 배열 인덱스(number) | 'new' | 'address' | 'relationship' | null
  const [editingIdx, setEditingIdx] = useState(null)
  const [editText, setEditText] = useState('')
  const [editPinned, setEditPinned] = useState(true)
  const [editOrig, setEditOrig] = useState('') // race 방어용 — 편집 시작 시점의 원문
  const [saving, setSaving] = useState(false)

  const fetchState = () => {
    if (!conversationId) return
    setLoading(true)
    return api
      .get(`/memory/conversations/${conversationId}`)
      .then((res) => {
        setState(res)
        onUpdate?.(res)
      })
      .catch(() => setToast({ kind: 'error', text: t('memory.modal.unlockError') }))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!open || !conversationId) return
    let cancelled = false
    setLoading(true)
    api
      .get(`/memory/conversations/${conversationId}`)
      .then((res) => {
        if (cancelled) return
        setState(res)
        onUpdate?.(res)
      })
      .catch(() => {
        if (cancelled) return
        setToast({ kind: 'error', text: t('memory.modal.unlockError') })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, conversationId])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 2200)
    return () => clearTimeout(id)
  }, [toast])

  if (!open) return null

  const slot = state?.slot
  const ltm = state?.longTermMemory || []
  // 수정·삭제 API가 전체 배열 위치를 쓰므로 원래 index를 함께 들고 나눈다.
  const entries = ltm.map((item, i) => ({ item, i }))
  const infoOrder = Object.keys(BACKGROUND_LABELS)
  const infoEntries = entries
    .filter(({ item }) => isBackground(item))
    .sort((a, b) => infoOrder.indexOf(a.item.key) - infoOrder.indexOf(b.item.key))
  const memoryEntries = entries.filter(({ item }) => !isBackground(item))
  const used = slotsUsed(ltm)
  const address = state?.address // { value, context, preset, pinned, custom }
  const relationship = state?.relationship // { value, preset, pinned, custom }
  // 호칭·관계는 기억 목록이 아니라 각자의 주소에 저장한다.
  const profile = { address, relationship }[editingIdx]
  const maxLen = editingIdx === 'address' ? MAX_ADDRESS_LEN : profile || isBackground(ltm[editingIdx]) ? MAX_BACKGROUND_LEN : MAX_FACT_LEN
  const total = slot?.count ?? 10
  const capReached = slot?.capReached ?? false
  const isFull = used >= total
  const unlockCost = slot?.unlockCost ?? 5

  const applyResult = (res) => {
    const next = {
      ...state,
      longTermMemory: res.longTermMemory,
      address: res.address || state?.address,
      relationship: res.relationship || state?.relationship,
      slot: { ...state?.slot, ...(res.slot || {}), used: slotsUsed(res.longTermMemory) },
    }
    setState(next)
    onUpdate?.(next)
  }

  const toastFromErr = (err) => {
    const code = err?.data?.error || err?.message
    if (code === 'SLOT_FULL') return setToast({ kind: 'error', text: t('memory.modal.slotFull') })
    if (code === 'STALE_INDEX') {
      fetchState()
      return setToast({ kind: 'error', text: t('memory.modal.staleError') })
    }
    if (code === 'ADDRESS_INVALID') return setToast({ kind: 'error', text: t('memory.modal.addressInvalid') })
    if (code === 'ADDRESS_PRESET') return setToast({ kind: 'error', text: t('memory.modal.addressPreset') })
    if (code === 'RELATIONSHIP_PRESET') return setToast({ kind: 'error', text: t('memory.modal.relationshipPreset') })
    if (code === 'FACT_TOO_LONG') return setToast({ kind: 'error', text: t('memory.modal.tooLong', { max: maxLen }) })
    if (code === 'MINOR_CONTENT_BLOCKED') {
      return setToast({ kind: 'error', text: t(err?.data?.warned ? 'memory.modal.minorBlockedWarned' : 'memory.modal.minorBlocked') })
    }
    setToast({ kind: 'error', text: t('memory.modal.saveError') })
  }

  const closeEdit = () => {
    setEditingIdx(null)
    setEditText('')
    setEditOrig('')
    setEditPinned(true)
  }

  const openNew = () => {
    setEditingIdx('new')
    setEditText('')
    setEditOrig('')
    setEditPinned(true)
  }

  const openEdit = (i) => {
    const item = ltm[i]
    setEditingIdx(i)
    setEditText(factOf(item))
    setEditOrig(factOf(item))
    setEditPinned(pinnedOf(item))
  }

  // key 는 'address'(호칭) 또는 'relationship'(당신과의 관계)
  const openProfile = (key) => {
    const info = state[key]
    if (info.preset) return setToast({ kind: 'error', text: t(`memory.modal.${key}Preset`) })
    setEditingIdx(key)
    setEditText(info.value)
    setEditOrig(info.value)
    setEditPinned(info.pinned)
  }

  // 호칭·관계 저장. value 가 비면 캐릭터의 처음 값으로 되돌린다.
  const saveProfile = async (key, value, pinned, message) => {
    if (saving) return
    setSaving(true)
    try {
      applyResult(await api.put(`/memory/conversations/${conversationId}/${key}`, { [key]: value, pinned }))
      setToast({ kind: 'success', text: t(message) })
      closeEdit()
    } catch (err) {
      toastFromErr(err)
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    const text = editText.trim()
    if (!text || saving) return
    if (profile) return saveProfile(editingIdx, text, editPinned, `memory.modal.${editingIdx}Saved`)
    setSaving(true)
    try {
      if (editingIdx === 'new') {
        const res = await api.post(`/memory/conversations/${conversationId}/facts`, { fact: text })
        applyResult(res)
        setToast({ kind: 'success', text: t('memory.modal.added') })
      } else {
        const res = await api.put(`/memory/conversations/${conversationId}/facts/${editingIdx}`, {
          fact: text,
          pinned: editPinned,
          expectedFact: editOrig,
        })
        applyResult(res)
        setToast({ kind: 'success', text: t('memory.modal.saved') })
      }
      closeEdit()
    } catch (err) {
      toastFromErr(err)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (i) => {
    if (saving) return
    setSaving(true)
    try {
      const orig = factOf(ltm[i])
      const res = await api.delete(
        `/memory/conversations/${conversationId}/facts/${i}?expectedFact=${encodeURIComponent(orig)}`,
      )
      applyResult(res)
      closeEdit()
      setToast({ kind: 'success', text: t('memory.modal.deleted') })
    } catch (err) {
      toastFromErr(err)
    } finally {
      setSaving(false)
    }
  }

  const handleTogglePin = async (i) => {
    if (saving) return
    const item = ltm[i]
    const orig = factOf(item)
    const nextPinned = !pinnedOf(item)
    setSaving(true)
    try {
      const res = await api.put(`/memory/conversations/${conversationId}/facts/${i}`, {
        pinned: nextPinned,
        expectedFact: orig,
      })
      applyResult(res)
      setToast({
        kind: 'success',
        text: t(nextPinned ? 'memory.modal.pinned' : 'memory.modal.unpinned'),
      })
    } catch (err) {
      toastFromErr(err)
    } finally {
      setSaving(false)
    }
  }

  const handleUnlock = async () => {
    if (unlocking || capReached) return
    setUnlocking(true)
    try {
      const res = await api.post(`/memory/conversations/${conversationId}/unlock`)
      if (typeof res?.masks === 'number') {
        setUser({ ...user, masks: res.masks })
      }
      setState((prev) => ({ ...prev, slot: { ...prev.slot, ...res.slot } }))
      onUpdate?.({ ...state, slot: { ...state.slot, ...res.slot } })
      setToast({ kind: 'success', text: t('memory.modal.unlockSuccess') })
    } catch (err) {
      const code = err?.data?.error || err?.message
      if (code === 'INSUFFICIENT_MASKS') {
        setToast({ kind: 'error', text: t('memory.modal.insufficientMasks') })
      } else {
        setToast({ kind: 'error', text: t('memory.modal.unlockError') })
      }
    } finally {
      setUnlocking(false)
    }
  }

  // 인라인 에디터 (추가/수정 공용)
  const editor = (
    <div className="rounded-md bg-gray-800/80 border border-indigo-500/40 px-3 py-2.5">
      <textarea
        autoFocus
        value={editText}
        onChange={(e) => setEditText(clampLen(e.target.value, maxLen))}
        placeholder={t('memory.modal.newPlaceholder')}
        rows={2}
        className="w-full bg-transparent text-sm text-gray-100 placeholder-gray-500 resize-none leading-snug"
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
      />
      <div className="flex items-center justify-between mt-1.5">
        <button
          onClick={() => setEditPinned((v) => !v)}
          className={`flex items-center gap-1 text-[11px] px-2 py-1 rounded-md transition-colors ${
            editPinned ? 'bg-amber-500/20 text-amber-300' : 'bg-gray-700/60 text-gray-400'
          }`}
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <LockIcon filled={editPinned} />
          {t('memory.modal.pin')}
        </button>
        <span className={`text-[10px] ${[...editText].length >= maxLen ? 'text-amber-300' : 'text-gray-500'}`}>
          {[...editText].length}/{maxLen}
        </span>
      </div>
      <div className="flex items-center gap-1.5 mt-2">
        <button
          onClick={handleSave}
          disabled={saving || !editText.trim()}
          className="flex-1 h-8 rounded-md bg-indigo-600 text-white text-xs font-medium disabled:opacity-40 transition-colors"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('memory.modal.save')}
        </button>
        {editingIdx !== 'new' && (!profile || profile.custom) && (
          <button
            onClick={() => (profile ? saveProfile(editingIdx, '', false, `memory.modal.${editingIdx}Reset`) : handleDelete(editingIdx))}
            disabled={saving}
            className="h-8 px-3 rounded-md bg-red-500/15 text-red-300 text-xs font-medium disabled:opacity-40"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t(profile ? `memory.modal.${editingIdx}ResetAction` : 'memory.modal.delete')}
          </button>
        )}
        <button
          onClick={closeEdit}
          disabled={saving}
          className="h-8 px-3 rounded-md bg-gray-700/60 text-gray-300 text-xs font-medium disabled:opacity-40"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('memory.modal.cancel')}
        </button>
      </div>
    </div>
  )

  // 박스 한 칸. 호칭·캐릭터 정보·일반 기억이 같은 모양과 잠그기 버튼을 쓴다. onPin 이 없으면 잠그기 버튼을 숨긴다.
  const renderBox = ({ id, label, text, note, pinned, onEdit, onPin }) => {
    const labelEl = label && <span className="block mb-0.5 text-[11px] font-semibold text-indigo-300">{t(label)}</span>
    if (editingIdx === id) return <div key={id}>{labelEl}{editor}</div>
    return (
      <div
        key={id}
        className={`flex items-stretch rounded-md border transition-colors overflow-hidden ${
          pinned
            ? 'bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/15'
            : 'bg-gray-800/70 border-gray-700/60 hover:bg-gray-800'
        }`}
      >
        <button
          onClick={onEdit}
          className="min-w-0 flex-1 px-3 py-2 text-left"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {labelEl}
          <span className="text-xs text-gray-100 leading-snug whitespace-pre-wrap">{keepDots(text)}</span>
          {note && <span className="block mt-0.5 text-[11px] text-gray-400 leading-snug">{note}</span>}
        </button>
        {onPin && (
          <button
            onClick={onPin}
            disabled={saving}
            className={`w-[68px] flex-shrink-0 border-l flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-50 ${
              pinned
                ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                : 'border-gray-700/60 bg-gray-900/35 text-gray-400 hover:text-amber-300'
            }`}
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            aria-label={t(pinned ? 'memory.modal.unpinAction' : 'memory.modal.pinAction')}
          >
            <LockIcon filled={pinned} />
            <span className="text-[9px] font-medium">{t(pinned ? 'memory.modal.pinnedBadge' : 'memory.modal.pinAction')}</span>
          </button>
        )}
      </div>
    )
  }

  const renderRow = ({ item, i }) => renderBox({
    id: i,
    label: isBackground(item) && BACKGROUND_LABELS[item.key],
    text: factOf(item),
    pinned: pinnedOf(item),
    onEdit: () => openEdit(i),
    onPin: () => handleTogglePin(i),
  })

  const profileBox = (key, info) => info?.value && renderBox({
    id: key,
    label: `memory.modal.${key}Label`,
    text: info.value,
    note: info.context,
    pinned: info.pinned,
    onEdit: () => openProfile(key),
    onPin: info.preset ? null : () => saveProfile(key, info.value, !info.pinned, info.pinned ? 'memory.modal.unpinned' : 'memory.modal.pinned'),
  })
  const addressBox = profileBox('address', address)
  const relationshipBox = profileBox('relationship', relationship)

  return (
    <div className={`absolute inset-0 z-50 flex flex-col bg-gray-950 ${wrapClass}`}>
      {/* 헤더 */}
      <div
        className="flex items-center gap-2 px-4 pb-3 border-b border-gray-800/60"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 12px)' }}
      >
        <button
          onClick={onClose}
          className="p-1 -ml-1 text-gray-400 hover:text-white"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          aria-label="back"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="flex-1 min-w-0">
          <h2 className="text-white text-base font-semibold leading-tight">{t('memory.modal.title', { name: characterName || '' })}</h2>
        </div>
      </div>

      {/* 본문 */}
      <div
        className="flex-1 overflow-y-auto px-4 py-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
      >
        {loading && !state ? (
          <div className="text-center text-gray-500 text-sm py-8">…</div>
        ) : (
          <>
            {/* 캐릭터 정보 — 상황·직업·사는 곳. 슬롯을 쓰지 않아 기억 목록과 나눠 보여준다. */}
            {(addressBox || relationshipBox || infoEntries.length > 0) && (
              <section className="mb-6">
                <h3 className="text-sm font-semibold text-gray-100">{t('memory.modal.infoTitle')}</h3>
                <p className="mt-0.5 mb-2 text-[11px] leading-relaxed text-gray-400">{t('memory.modal.infoHint')}</p>
                <div className="grid grid-cols-1 gap-1.5">{addressBox}{relationshipBox}{infoEntries.map(renderRow)}</div>
              </section>
            )}

            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-sm font-semibold text-gray-100">{t('memory.modal.listTitle')}</h3>
              <span className={`text-[11px] ${isFull ? 'text-amber-300' : 'text-gray-400'}`}>
                {t('memory.modal.subtitle', { used, total })}
              </span>
            </div>
            <div className="mb-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 flex-shrink-0 text-amber-300"><LockIcon filled /></span>
                <div>
                  <p className="text-xs font-semibold text-amber-200">{t('memory.modal.pinGuideTitle')}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-100/70">{t('memory.modal.pinHint')}</p>
                </div>
              </div>
            </div>

            {isFull && (
              <div className="mb-3 rounded-lg border border-orange-400/30 bg-orange-500/10 px-3 py-2 text-[11px] leading-relaxed text-orange-200">
                {t('memory.modal.capWarning')}
              </div>
            )}

            {/* 추가 버튼 / 신규 에디터 */}
            {editingIdx === 'new' ? (
              <div className="mb-2">{editor}</div>
            ) : (
              <button
                onClick={openNew}
                disabled={isFull}
                className={`w-full mb-2 h-10 rounded-md border border-dashed flex items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
                  isFull
                    ? 'border-gray-800/70 bg-gray-900/40 text-gray-600 cursor-not-allowed'
                    : 'border-indigo-500/50 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                {isFull ? t('memory.modal.slotFull') : t('memory.modal.addButton')}
              </button>
            )}

            {memoryEntries.length === 0 && editingIdx !== 'new' && (
              <p className="text-center text-gray-500 text-xs my-3">{t('memory.modal.empty')}</p>
            )}

            {/* 기억 목록 */}
            <div className="grid grid-cols-1 gap-1.5">
              {memoryEntries.map(renderRow)}

              {/* 남은 빈 슬롯 placeholder */}
              {Array.from({ length: Math.max(0, total - used) }, (_, k) => (
                <div key={`empty-${k}`} className="rounded-md bg-gray-900/40 border border-dashed border-gray-800/70 h-7" />
              ))}

              {/* 해금 버튼 / cap 도달 */}
              {capReached ? (
                <div className="rounded-md border border-dashed border-gray-800/70 bg-gray-900/40 h-14 flex items-center justify-center">
                  <span className="text-xs text-gray-500">{t('memory.modal.capReachedButton')}</span>
                </div>
              ) : (
                <button
                  onClick={handleUnlock}
                  disabled={unlocking}
                  className={`rounded-md border border-dashed h-14 flex items-center justify-center gap-2 transition-colors ${
                    unlocking
                      ? 'border-gray-800/70 bg-gray-900/40 text-gray-500 cursor-wait'
                      : 'border-gray-700/70 bg-gray-900/40 text-gray-300 hover:bg-gray-800/60 hover:border-gray-600/70'
                  }`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span className="text-xs font-medium">{t('memory.modal.unlockButton')}</span>
                  <span className="text-[11px] text-gray-500">·</span>
                  <MaskIcon className="text-sm" />
                  <span className="text-xs font-medium">{unlockCost}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* 토스트 */}
      {toast && (
        <div
          className="absolute left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md text-xs text-white shadow-lg z-10"
          style={{
            top: 'calc(env(safe-area-inset-top) + 60px)',
            background: toast.kind === 'success' ? 'rgba(16,185,129,0.92)' : 'rgba(239,68,68,0.92)',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}

function LockIcon({ filled }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}
