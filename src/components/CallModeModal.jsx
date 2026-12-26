import { useTranslation } from 'react-i18next'

const BUTTON_RESET = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

/** 통화를 시작하기 전, 채팅을 이어받을지 따로 통화할지 고른다. */
export default function CallModeModal({ open, onSelect, onClose }) {
  const { t } = useTranslation()
  if (!open) return null

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('call.chooserTitle')}
        className="bg-gray-900 border border-gray-700 rounded-2xl p-5 w-full max-w-sm"
        style={{ wordBreak: 'keep-all' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base text-white font-semibold text-center mb-4">{t('call.chooserTitle')}</h3>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => onSelect('continue')}
            className="text-left bg-indigo-600 hover:bg-indigo-500 rounded-xl px-4 py-3 transition-colors"
            style={BUTTON_RESET}
          >
            <span className="block text-sm text-white font-semibold">{t('call.modeContinue')}</span>
            <span className="block text-xs text-indigo-100/80 mt-1">{t('call.modeContinueDesc')}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelect('separate')}
            className="text-left bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl px-4 py-3 transition-colors"
            style={BUTTON_RESET}
          >
            <span className="block text-sm text-gray-100 font-semibold">{t('call.modeSeparate')}</span>
            <span className="block text-xs text-gray-400 mt-1">{t('call.modeSeparateDesc')}</span>
          </button>
          <button type="button" onClick={onClose} className="py-2 text-sm text-gray-400" style={BUTTON_RESET}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}
