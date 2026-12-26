import { useTranslation } from 'react-i18next'

const BUTTON_RESET = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

/** 통화를 마치고 채팅으로 돌아왔을 때, 통화 내용을 기억에 남길지 묻는다. */
export default function CallMemoryModal({ open, characterName, status, onAccept, onDecline }) {
  const { t } = useTranslation()
  if (!open) return null
  const saving = status === 'saving'

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-6">
      <div role="dialog" aria-modal="true" className="bg-gray-900 border border-indigo-500/40 rounded-2xl p-5 w-full max-w-sm text-center">
        <p className="text-base text-white font-semibold whitespace-pre-line">{t('chat.callMemory.title')}</p>
        <p className="text-sm text-gray-400 whitespace-pre-line mt-2 mb-5">{t('chat.callMemory.desc', { name: characterName })}</p>
        {status === 'failed' && <p className="text-sm text-red-400 mb-3">{t('chat.callMemory.failed')}</p>}
        <div className="flex gap-2">
          <button
            onClick={onDecline}
            disabled={saving}
            className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-gray-300 text-sm font-medium rounded-xl transition-colors"
            style={BUTTON_RESET}
          >
            {t('chat.callMemory.decline')}
          </button>
          <button
            onClick={onAccept}
            disabled={saving}
            className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
            style={BUTTON_RESET}
          >
            {t(saving ? 'chat.callMemory.saving' : status === 'failed' ? 'chat.callMemory.retry' : 'chat.callMemory.accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
