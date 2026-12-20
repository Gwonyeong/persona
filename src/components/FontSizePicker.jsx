import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import { CHAT_FONT_SIZES, getUserChatFontSize } from '../lib/chatFontSize'

// 글자 크기 선택(미리보기 + 4단계) — 채팅 설정과 마이페이지가 같이 쓴다.
// 계정 설정이라 어디서 바꿔도 홈과 모든 채팅방에 적용된다. 화면 반영은 App 이 user 값을 보고 한다.
export default function FontSizePicker() {
  const { t } = useTranslation()
  const { user, setChatFontSize } = useStore()
  const fontSize = getUserChatFontSize(user)
  const [saving, setSaving] = useState(false)

  const handleSelect = async (size) => {
    if (saving || size === fontSize) return
    setSaving(true)
    setChatFontSize(size)
    try {
      await api.put('/auth/chat-font-size', { size })
    } catch (err) {
      console.error('Update chat font size error:', err)
      setChatFontSize(fontSize) // 롤백
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="rounded-xl bg-gray-900 border border-gray-800 p-4 mb-2">
        <p className="chat-narration-box">{t('chatSettings.fontSize.previewNarration')}</p>
        <p className="mt-3 chat-fs-body font-medium text-white leading-relaxed">{t('chatSettings.fontSize.previewLine')}</p>
      </div>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('chatSettings.fontSize.heading')}>
        {Object.keys(CHAT_FONT_SIZES).map((size) => {
          const selected = fontSize === size
          return (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => handleSelect(size)}
              className={`flex flex-col items-center justify-end gap-1 h-16 pb-2 rounded-xl border transition-colors ${
                selected ? 'bg-indigo-600/15 border-indigo-500/60 text-white' : 'bg-gray-900 border-gray-800 text-gray-400'
              }`}
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              <span className="font-semibold leading-none" style={{ fontSize: CHAT_FONT_SIZES[size] }}>{t('chatSettings.fontSize.sample')}</span>
              <span className="text-[11px] whitespace-nowrap">{t(`chatSettings.fontSize.options.${size}`)}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
