import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import MaskIcon from './MaskIcon'

const MAX_FACT_LEN = 100
const MAX_BACKGROUND_LEN = 500
const MAX_ADDRESS_LEN = 20
const MAX_SPEECH_LEN = 200
const MAX_PERSONALITY_LEN = 1600
// 캐릭터의 상황·직업·거주지. 처음부터 들어 있고 슬롯을 차지하지 않는다.
const BACKGROUND_LABELS = {
  'background.premise': 'memory.modal.backgroundPremise',
  'background.occupation': 'memory.modal.backgroundOccupation',
  'background.residence': 'memory.modal.backgroundResidence',
}
// 한 줄에 하나씩 적는 칸. 대화로 바뀌지 않아 잠그기가 없다.
const LIST_FIELDS = ['personality', 'intimacy']
const isBackground = (item) => item?.kind === 'BACKGROUND'
const slotsUsed = (items) => items.filter((item) => !isBackground(item)).length

const factOf = (item) => (typeof item === 'string' ? item : item?.fact || '')
const pinnedOf = (item) => !!(item && typeof item === 'object' && item.pinned)
// 화면 표시용. "회식·DM"이 가운뎃점에서 갈라지지 않게 보이지 않는 연결 문자를 넣는다. 저장 값은 바꾸지 않는다.
const keepDots = (s) => s.replace(/·/g, '\u2060·\u2060')
// "반말, 말끝에 냥"에서 앞의 말투 이름만 다른 것으로 바꾼다. 뒤에 적은 설명은 남긴다.
const speechLevel = (text, options) => [...options].sort((a, b) => b.length - a.length).find((o) => text.startsWith(o) && /^\s*(?:$|[,，、.。·/])/.test(text.slice(o.length)))
const withSpeechLevel = (text, option, options) => {
  const rest = text.slice((speechLevel(text, options) || '').length).replace(/^[\s,，、.。·/]+/, '')
  return rest ? `${option}, ${rest}` : option
}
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
  // 캐릭터 정보 슬롯: null | 'unlock'(마스크 확인) | 'rename' | 'delete'
  const [slotPanel, setSlotPanel] = useState(null)
  const [slotName, setSlotName] = useState('')
  const [voiceSaving, setVoiceSaving] = useState(false)
  const [voicePlaying, setVoicePlaying] = useState(null) // 미리듣기 중인 option id
  const voiceAudioRef = useRef(null)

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
    if (open) return
    voiceAudioRef.current?.pause()
    setVoicePlaying(null)
  }, [open])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 2200)
    return () => clearTimeout(id)
  }, [toast])

  if (!open) return null

  // 리메이크된 캐릭터만 내려온다: { variant: 'default'|'legacy', options: [{ id, sampleUrl }] }
  const voice = state?.voice
  const playVoice = (opt) => {
    const prev = voiceAudioRef.current
    prev?.pause()
    if (voicePlaying === opt.id || !opt.sampleUrl) { setVoicePlaying(null); return }
    const audio = new Audio(opt.sampleUrl)
    voiceAudioRef.current = audio
    audio.onended = () => setVoicePlaying((cur) => (cur === opt.id ? null : cur))
    audio.play().then(() => setVoicePlaying(opt.id)).catch(() => setVoicePlaying(null))
  }
  const chooseVoice = async (variant) => {
    if (!voice || voice.variant === variant || voiceSaving) return
    setVoiceSaving(true)
    try {
      const res = await api.put(`/memory/conversations/${conversationId}/voice`, { variant })
      setState((prev) => (prev ? { ...prev, voice: res.voice } : prev))
      setToast({ kind: 'success', text: t('memory.modal.voiceSaved') })
    } catch {
      setToast({ kind: 'error', text: t('memory.modal.voiceError') })
    } finally {
      setVoiceSaving(false)
    }
  }
  const voiceBox = voice && (
    <section className="mb-6">
      <h3 className="text-sm font-semibold text-gray-100">{t('memory.modal.voiceTitle')}</h3>
      <p className="mt-0.5 mb-2 text-[11px] leading-relaxed text-gray-400">{t('memory.modal.voiceHint')}</p>
      <div className="grid grid-cols-2 gap-2">
        {voice.options.map((opt) => {
          const selected = voice.variant === opt.id
          const playing = voicePlaying === opt.id
          return (
            <div
              key={opt.id}
              className={`rounded-xl border px-3 py-2.5 transition-colors ${selected ? 'border-indigo-400 bg-indigo-500/15' : 'border-gray-800 bg-gray-900/60'}`}
            >
              <button
                onClick={() => chooseVoice(opt.id)}
                disabled={voiceSaving}
                className="w-full flex items-center gap-1.5 text-left"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${selected ? 'border-indigo-400 bg-indigo-500' : 'border-gray-600'}`}>
                  {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                <span className={`text-xs font-semibold ${selected ? 'text-white' : 'text-gray-300'}`}>
                  {t(opt.id === 'legacy' ? 'memory.modal.voiceLegacy' : 'memory.modal.voiceNew')}
                </span>
              </button>
              {opt.sampleUrl && (
                <button
                  onClick={() => playVoice(opt)}
                  className={`mt-2 w-full h-7 rounded-md flex items-center justify-center gap-1 text-[11px] font-medium ${playing ? 'bg-indigo-500/30 text-indigo-100' : 'bg-gray-800/80 text-gray-300'}`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  {playing ? (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></svg>
                  ) : (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l14 8-14 8z" /></svg>
                  )}
                  {t(playing ? 'memory.modal.voiceStop' : 'memory.modal.voicePreview')}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )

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
  const address = state?.address // { value, context, pinned, custom }
  const relationship = state?.relationship // { value, pinned, custom }
  const speech = state?.speech // { value, pinned, custom, options: ['반말', ...] }
  const personality = state?.personality // { value, custom } — 성격을 고칠 수 없는 캐릭터는 null
  const intimacy = state?.intimacy // { value, custom } — 성인인증 + 세이프티 해제 방이 아니면 null
  const infoSlots = state?.infoSlots // { items: [{ id, name, active }], free, unlockCost, maxNameLen }
  const activeSlot = infoSlots?.items.find((s) => s.active)
  // 호칭·관계·성격은 기억 목록이 아니라 각자의 주소에 저장한다.
  const isList = LIST_FIELDS.includes(editingIdx)
  const profile = { address, relationship, speech, personality, intimacy }[editingIdx]
  const maxLen = editingIdx === 'address' ? MAX_ADDRESS_LEN : editingIdx === 'speech' ? MAX_SPEECH_LEN : isList ? MAX_PERSONALITY_LEN : profile || isBackground(ltm[editingIdx]) ? MAX_BACKGROUND_LEN : MAX_FACT_LEN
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
      speech: res.speech || state?.speech,
      personality: res.personality || state?.personality,
      intimacy: res.intimacy || state?.intimacy,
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
    if (code === 'INSUFFICIENT_MASKS') return setToast({ kind: 'error', text: t('memory.modal.insufficientMasks') })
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

  // key 는 'address'(호칭) · 'relationship'(당신과의 관계) · 'speech'(말투) · 'personality'(성격) · 'intimacy'(성적 취향)
  const openProfile = (key) => {
    const info = state[key]
    setEditingIdx(key)
    setEditText(info.value)
    setEditOrig(info.value)
    setEditPinned(!!info.pinned)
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

  // 슬롯 만들기·바꾸기·이름·삭제. 끝나면 바뀐 캐릭터 정보를 다시 불러온다.
  const runSlot = async (request, message) => {
    if (saving) return
    setSaving(true)
    try {
      const res = await request()
      if (typeof res?.masks === 'number') setUser({ ...user, masks: res.masks })
      closeEdit()
      setSlotPanel(null)
      await fetchState()
      setToast({ kind: 'success', text: t(message) })
    } catch (err) {
      toastFromErr(err)
    } finally {
      setSaving(false)
    }
  }
  const slotUrl = `/memory/conversations/${conversationId}/info-slots`
  const addSlot = (unlock) => runSlot(() => api.post(slotUrl, { unlock }), 'memory.modal.slotAdded')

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
      {editingIdx === 'speech' && (
        <div className="mb-2">
          <div className="flex flex-wrap gap-1.5">
            {speech.options.map((option) => {
              const on = speechLevel(editText, speech.options) === option
              return (
                <button
                  key={option}
                  onClick={() => setEditText(clampLen(withSpeechLevel(editText, option, speech.options), maxLen))}
                  aria-pressed={on}
                  className={`h-8 px-3 rounded-full border text-xs font-medium transition-colors ${on ? 'border-indigo-400 bg-indigo-500/25 text-white' : 'border-gray-700 bg-gray-900/40 text-gray-300'}`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  {option}
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">{t('memory.modal.speechHint')}</p>
        </div>
      )}
      <textarea
        autoFocus={editingIdx !== 'speech'}
        value={editText}
        onChange={(e) => setEditText(clampLen(e.target.value, maxLen))}
        placeholder={t(isList ? 'memory.modal.personalityPlaceholder' : 'memory.modal.newPlaceholder')}
        rows={isList ? 8 : 2}
        className="w-full bg-transparent text-sm text-gray-100 placeholder-gray-500 resize-none leading-snug"
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
      />
      <div className="flex items-center justify-between mt-1.5">
        {/* 성격·성적 취향은 대화로 바뀌지 않아 잠글 필요가 없다. */}
        {!isList && (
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
        )}
        <span className={`ml-auto text-[10px] ${[...editText].length >= maxLen ? 'text-amber-300' : 'text-gray-500'}`}>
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
  const renderBox = ({ id, label, text, list, note, pinned, onEdit, onPin }) => {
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
          {list ? (
            <span role="list" className="block space-y-1 text-xs text-gray-100 leading-snug">
              {text.split('\n').filter((line) => line.trim()).map((line, n) => (
                <span role="listitem" key={n} className="flex gap-1.5">
                  <span aria-hidden="true" className="text-gray-500">•</span>
                  <span className="min-w-0 flex-1">{keepDots(line)}</span>
                </span>
              ))}
            </span>
          ) : (
            <span className="text-xs text-gray-100 leading-snug whitespace-pre-wrap">{keepDots(text)}</span>
          )}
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
    list: LIST_FIELDS.includes(key),
    note: info.context,
    pinned: info.pinned,
    onEdit: () => openProfile(key),
    onPin: LIST_FIELDS.includes(key) ? null : () => saveProfile(key, info.value, !info.pinned, info.pinned ? 'memory.modal.unpinned' : 'memory.modal.pinned'),
  })
  const addressBox = profileBox('address', address)
  const relationshipBox = profileBox('relationship', relationship)
  const speechBox = profileBox('speech', speech)
  const personalityBox = profileBox('personality', personality)
  const intimacyBox = profileBox('intimacy', intimacy)

  const slotLabel = (s) => s.name || (s.id === 'default' ? t('memory.modal.slotDefault') : t('memory.modal.slotUntitled', { n: infoSlots.items.indexOf(s) }))
  const chipClass = 'h-8 max-w-full px-3 rounded-full border text-xs font-medium transition-colors disabled:opacity-60'
  const tapStyle = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
  const smallButton = (label, onClick, tone = 'bg-gray-700/60 text-gray-300') => (
    <button onClick={onClick} disabled={saving} className={`h-8 px-3 rounded-md text-xs font-medium disabled:opacity-40 ${tone}`} style={tapStyle}>{label}</button>
  )
  const slotBar = infoSlots && (
    <div className="mb-3">
      <div className="flex flex-wrap gap-1.5">
        {infoSlots.items.map((s) => (
          <button
            key={s.id}
            onClick={() => !s.active && runSlot(() => api.post(`${slotUrl}/${s.id}/activate`), 'memory.modal.slotChanged')}
            disabled={saving}
            aria-pressed={s.active}
            className={`${chipClass} truncate ${s.active ? 'border-indigo-400 bg-indigo-500/25 text-white' : 'border-gray-700 bg-gray-800/70 text-gray-300'}`}
            style={tapStyle}
          >
            {slotLabel(s)}
          </button>
        ))}
        <button
          onClick={() => (infoSlots.free > 0 ? addSlot(false) : setSlotPanel(slotPanel === 'unlock' ? null : 'unlock'))}
          disabled={saving}
          className={`${chipClass} flex items-center gap-1 border-dashed border-gray-600 text-gray-300`}
          style={tapStyle}
        >
          + {t('memory.modal.slotAdd')}
          {infoSlots.free > 0
            ? <span className="text-indigo-300">{t('memory.modal.slotFree', { count: infoSlots.free })}</span>
            : <><MaskIcon className="text-xs" />{infoSlots.unlockCost}</>}
        </button>
      </div>

      {slotPanel === 'unlock' && (
        <div className="mt-2 rounded-md border border-gray-700/60 bg-gray-800/70 px-3 py-2.5">
          <p className="mb-2 text-xs text-gray-200">{t('memory.modal.slotUnlockConfirm', { cost: infoSlots.unlockCost })}</p>
          <div className="flex gap-1.5">
            {smallButton(t('memory.modal.slotUnlockAction'), () => addSlot(true), 'bg-indigo-600 text-white')}
            {smallButton(t('memory.modal.cancel'), () => setSlotPanel(null))}
          </div>
        </div>
      )}

      {activeSlot && activeSlot.id !== 'default' && slotPanel !== 'unlock' && (
        slotPanel === 'rename' ? (
          <div className="mt-2 flex gap-1.5">
            <input
              autoFocus
              value={slotName}
              onChange={(e) => setSlotName(clampLen(e.target.value, infoSlots.maxNameLen))}
              placeholder={t('memory.modal.slotNamePlaceholder')}
              className="min-w-0 flex-1 h-8 rounded-md border border-gray-700 bg-gray-800/80 px-2.5 text-xs text-gray-100 placeholder-gray-500"
              style={tapStyle}
            />
            {smallButton(t('memory.modal.save'), () => runSlot(() => api.put(`${slotUrl}/${activeSlot.id}`, { name: slotName }), 'memory.modal.slotRenamed'), 'bg-indigo-600 text-white')}
            {smallButton(t('memory.modal.cancel'), () => setSlotPanel(null))}
          </div>
        ) : slotPanel === 'delete' ? (
          <div className="mt-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5">
            <p className="mb-2 text-xs text-gray-200">{t('memory.modal.slotDeleteConfirm', { name: slotLabel(activeSlot) })}</p>
            <div className="flex gap-1.5">
              {smallButton(t('memory.modal.delete'), () => runSlot(() => api.delete(`${slotUrl}/${activeSlot.id}`), 'memory.modal.slotDeleted'), 'bg-red-500/20 text-red-300')}
              {smallButton(t('memory.modal.cancel'), () => setSlotPanel(null))}
            </div>
          </div>
        ) : (
          <div className="mt-1.5 flex gap-4">
            <button onClick={() => { setSlotName(activeSlot.name); setSlotPanel('rename') }} className="py-1 text-[11px] text-gray-400 underline" style={tapStyle}>{t('memory.modal.slotRename')}</button>
            <button onClick={() => setSlotPanel('delete')} className="py-1 text-[11px] text-gray-400 underline" style={tapStyle}>{t('memory.modal.slotDelete')}</button>
          </div>
        )
      )}
    </div>
  )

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
            {voiceBox}

            {/* 캐릭터 정보 — 슬롯마다 한 벌씩 저장한다. 기억 슬롯은 쓰지 않으므로 기억 목록과 나눠 보여준다. */}
            {(slotBar || addressBox || relationshipBox || speechBox || infoEntries.length > 0) && (
              <section className="mb-6">
                <h3 className="text-sm font-semibold text-gray-100">{t('memory.modal.infoTitle')}</h3>
                <p className="mt-0.5 mb-2 text-[11px] leading-relaxed text-gray-400">{t('memory.modal.infoHint')}</p>
                {slotBar}
                <div className="grid grid-cols-1 gap-1.5">{addressBox}{relationshipBox}{speechBox}{infoEntries.map(renderRow)}{personalityBox}{intimacyBox}</div>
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
