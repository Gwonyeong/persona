import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'

// 서버 lib/withdrawnAccount.js WITHDRAW_REASONS 와 일치해야 한다.
const REASONS = ['NOT_FUN', 'TOO_EXPENSIVE', 'NO_CONTENT', 'BUGS', 'PRIVACY', 'OTHER_ACCOUNT', 'OTHER']

export default function DeleteAccount() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { clearAuth } = useStore()
  const [confirmed, setConfirmed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState(null)
  const [reasonDetail, setReasonDetail] = useState('')

  const handleDelete = async () => {
    if (!confirmed || deleting) return
    setDeleting(true)
    try {
      await api.delete('/auth/account', { reason, reasonDetail: reasonDetail.trim() || undefined })
      clearAuth()
      navigate('/', { replace: true })
    } catch (err) {
      console.error('Account deletion failed:', err)
      setDeleting(false)
    }
  }

  return (
    <div className="absolute inset-0 flex flex-col bg-gray-950 z-20">
      <header className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 bg-gray-900/95 backdrop-blur-sm flex-shrink-0">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-white" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <h1 className="text-base font-semibold text-white">{t('deleteAccount.title')}</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-6" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 mb-6">
          <p className="text-white font-semibold mb-3">{t('deleteAccount.infoTitle')}</p>
          <ul className="space-y-2 text-sm text-gray-400">
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">•</span>
              <span>{t('deleteAccount.conversations')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">•</span>
              <span>{t('deleteAccount.masks')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">•</span>
              <span>{t('deleteAccount.bookmarks')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">•</span>
              <span>{t('deleteAccount.profile')}</span>
            </li>
          </ul>
          <p className="text-xs text-red-400 mt-4">{t('deleteAccount.irreversible')}</p>
          <p className="text-xs text-red-400 mt-1">{t('deleteAccount.noResignup')}</p>
        </div>

        <div className="mb-6">
          <p className="text-sm font-semibold text-white mb-3">{t('deleteAccount.reasonTitle')}</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((code) => (
              <button
                key={code}
                onClick={() => setReason((cur) => (cur === code ? null : code))}
                className={`px-3 py-2 rounded-full text-xs border transition-colors ${
                  reason === code ? 'bg-gray-100 text-gray-900 border-gray-100' : 'text-gray-300 border-gray-700'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t(`deleteAccount.reasons.${code}`)}
              </button>
            ))}
          </div>
          {reason && (
            <textarea
              value={reasonDetail}
              onChange={(e) => setReasonDetail(e.target.value.slice(0, 500))}
              placeholder={t('deleteAccount.reasonDetailPlaceholder')}
              rows={3}
              className="mt-3 w-full rounded-xl bg-gray-900 border border-gray-800 px-3 py-2 text-sm text-gray-200 placeholder-gray-600 resize-none"
              style={{ outline: 'none' }}
            />
          )}
        </div>

        <button
          onClick={() => setConfirmed((v) => !v)}
          className="flex items-center gap-3 mb-6"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${confirmed ? 'bg-red-500 border-red-500' : 'border-gray-600'}`}>
            {confirmed && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </div>
          <span className="text-sm text-gray-300">{t('deleteAccount.confirmCheckbox')}</span>
        </button>

        <button
          onClick={handleDelete}
          disabled={!confirmed || deleting}
          className="w-full py-3 text-sm font-semibold text-white bg-red-600 rounded-xl disabled:opacity-30 transition-colors"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {deleting ? t('common.processing') : t('deleteAccount.button')}
        </button>
      </div>
    </div>
  )
}
