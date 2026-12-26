import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createReplyPacer } from '../lib/replyPacer'
import { REPLY_SPEEDS, getReplySpeed, saveReplySpeed } from '../lib/replySpeed'

// 답변 출력 속도 선택. 고르면 미리보기가 실제 채팅과 같은 속도로 다시 나온다.
export default function ReplySpeedPicker() {
  const { t } = useTranslation()
  const [speed, setSpeed] = useState(getReplySpeed)
  const narration = t('chatSettings.fontSize.previewNarration')
  const line = t('chatSettings.fontSize.previewLine')
  const [preview, setPreview] = useState([narration, line])
  const [typing, setTyping] = useState(false)
  const pacerRef = useRef(null)

  useEffect(() => () => pacerRef.current?.cancel(), [])

  const handleSelect = (next) => {
    setSpeed(next)
    saveReplySpeed(next)
    pacerRef.current?.cancel()
    setPreview(['', ''])
    setTyping(false)
    pacerRef.current = createReplyPacer({
      speed: REPLY_SPEEDS[next],
      onShow: ({ idx, content }) => setPreview((prev) => prev.map((v, i) => (i === idx ? content : v))),
      onTyping: setTyping,
    })
    pacerRef.current.finish([{ role: 'NARRATION', content: narration }, { role: 'CHARACTER', content: line }], () => {})
  }

  return (
    <>
      {/* 투명한 전체 문장을 겹쳐 두어 글자가 나오는 동안 상자 높이가 변하지 않게 한다. */}
      <div className="rounded-xl bg-gray-900 border border-gray-800 p-4 mb-2">
        <div className="grid">
          <p className="chat-narration-box invisible [grid-area:1/1]" aria-hidden="true">{narration}</p>
          <p className="chat-narration-box [grid-area:1/1]">{preview[0]}</p>
        </div>
        <div className="grid mt-3 chat-fs-body font-medium text-white leading-relaxed">
          <p className="invisible [grid-area:1/1]" aria-hidden="true">{line}</p>
          <p className="[grid-area:1/1]">{typing ? '...' : preview[1]}</p>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('chatSettings.replySpeed.heading')}>
        {Object.keys(REPLY_SPEEDS).map((key) => {
          const selected = speed === key
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => handleSelect(key)}
              className={`h-12 px-1 rounded-xl border text-xs font-medium transition-colors ${
                selected ? 'bg-indigo-600/15 border-indigo-500/60 text-white' : 'bg-gray-900 border-gray-800 text-gray-400'
              }`}
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {t(`chatSettings.replySpeed.options.${key}`)}
            </button>
          )
        })}
      </div>
    </>
  )
}
