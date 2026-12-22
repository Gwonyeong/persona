import { useEffect, useState, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import i18n from '../../i18n'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import { goToLogin } from '../../lib/auth'
import { requestPushPermission, getPushPermissionStatus, unregisterPushNotifications, registerPushNotifications } from '../../lib/push'
import MaskIcon from '../../components/MaskIcon'
import HomeIcon from '../../components/HomeIcon'
import LayoutPortal from '../../components/LayoutPortal'
import FontSizePicker from '../../components/FontSizePicker'
import { getUserChatFontSize } from '../../lib/chatFontSize'
import './MyPage.css'

const LANGUAGES = [
  { code: 'ko', flag: 'kr', label: '한국어' },
  { code: 'en', flag: 'us', label: 'English' },
  { code: 'ja', flag: 'jp', label: '日本語' },
]
// import AdBanner from '../../components/AdBanner'

function resizeImage(file, maxSize = 512) {
  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const canvas = document.createElement('canvas')
      let { width, height } = img
      if (width > height) {
        if (width > maxSize) { height = (height * maxSize) / width; width = maxSize }
      } else {
        if (height > maxSize) { width = (width * maxSize) / height; height = maxSize }
      }
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d').drawImage(img, 0, 0, width, height)
      canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.8)
    }
    img.src = url
  })
}

// 모달 포커스 — 열면 현재 선택값으로, Tab 은 안에서만 돌고, Esc 로 닫으면 연 버튼으로 돌아간다
function useDialogFocus(open, dialogRef, triggerRef, setOpen) {
  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    const trigger = triggerRef.current
    const buttons = dialog.querySelectorAll('button')
    dialog.querySelector('[aria-pressed="true"], [aria-checked="true"]')?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
      if (event.key === 'Tab') {
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    dialog.addEventListener('keydown', handleKeyDown)
    return () => { dialog.removeEventListener('keydown', handleKeyDown); trigger?.focus() }
  }, [open, dialogRef, triggerRef, setOpen])
}

export default function MyPage() {
  const { t } = useTranslation()
  const { token, masks, setMasks, clearAuth, user, setPushEnabled } = useStore()
  const navigate = useNavigate()

  const [dbUser, setDbUser] = useState(null)
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [pushStatus, setPushStatus] = useState('default')
  const [pushBusy, setPushBusy] = useState(false)
  // 알림이 실제로 도착하려면 OS 권한과 서버 수신 설정이 둘 다 켜져 있어야 한다.
  // 예전에는 OS 권한만 봐서, 끈 직후에도 앱을 다시 켜면 켜진 것처럼 보였다.
  const pushOn = pushStatus === 'granted' && user?.pushEnabled !== false
  const [showLangModal, setShowLangModal] = useState(false)
  const [showFontSizeModal, setShowFontSizeModal] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') === 'collection' ? 'collection' : 'profile')
  // 탭 전환 시 URL 쿼리 동기화 — 보관함 상세에서 뒤로가기(navigate(-1)) 시 보관함 탭 복원
  const selectTab = (key) => {
    setActiveTab(key)
    setSearchParams(key === 'collection' ? { tab: 'collection' } : {}, { replace: true })
  }
  const fileInputRef = useRef(null)

  const currentLang = LANGUAGES.find((l) => l.code === i18n.language?.split('-')[0]) || LANGUAGES[1]

  const changeLanguage = async (code) => {
    await i18n.changeLanguage(code)
    setShowLangModal(false)
    if (token) {
      api.put('/auth/language', { language: code }).catch(() => {})
    }
  }

  useEffect(() => {
    getPushPermissionStatus().then(setPushStatus)
  }, [])

  useEffect(() => {
    if (!token) return
    api.get('/auth/me').then(({ user }) => setDbUser(user))
    api.get('/masks/balance').then(({ masks }) => setMasks(masks)).catch(() => {})
  }, [token])

  const startEdit = () => {
    setEditName(dbUser?.name || '')
    setPreviewUrl(null)
    setSelectedFile(null)
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setPreviewUrl(null)
    setSelectedFile(null)
  }

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const resized = await resizeImage(file)
    setSelectedFile(resized)
    setPreviewUrl(URL.createObjectURL(resized))
  }

  const handleSave = async () => {
    if (saving) return
    const name = editName.trim()
    if (!name || name.length > 20) return

    setSaving(true)
    try {
      const formData = new FormData()
      formData.append('name', name)
      if (selectedFile) {
        formData.append('avatar', selectedFile, 'avatar.webp')
      }
      const { user } = await api.put('/auth/profile', formData)
      setDbUser(user)
      setEditing(false)
      setPreviewUrl(null)
      setSelectedFile(null)
    } catch (error) {
      console.error('Profile update error:', error)
    } finally {
      setSaving(false)
    }
  }

  const handleLogout = () => {
    clearAuth()
    navigate('/')
  }

  const account = dbUser || user
  const avatarDisplay = previewUrl || account?.avatarUrl
  const verificationKnown = typeof account?.adultVerified === 'boolean'
  const needsVerification = verificationKnown && !account.adultVerified
  const languageDialogRef = useRef(null)
  const languageTriggerRef = useRef(null)

  const fontSizeDialogRef = useRef(null)
  const fontSizeTriggerRef = useRef(null)
  useDialogFocus(showLangModal, languageDialogRef, languageTriggerRef, setShowLangModal)
  useDialogFocus(showFontSizeModal, fontSizeDialogRef, fontSizeTriggerRef, setShowFontSizeModal)

  const verificationRow = (emphasized = false) => (
    <button type="button" onClick={() => navigate('/adult-verify')} disabled={!verificationKnown}
      className={`mypage-setting-row${emphasized ? ' mypage-verify-prompt' : ''}`}
      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
      <span>{t('myPage.adultVerify')}</span>
      <span className="mypage-row-end">
        {account?.adultVerified === true ? <span className="mypage-verified">{t('adultVerify.statusVerified')}</span>
          : <span className="mypage-row-detail">{t(verificationKnown ? 'adultVerify.start' : 'common.loading')}</span>}
        <HomeIcon name="chevron" />
      </span>
    </button>
  )

  return (
    <div className="mypage-page fs-scaled relative">
      <Helmet>
        <title>{t('myPage.title')}</title>
        <meta name="description" content={t('myPage.metaDescription')} />
      </Helmet>
      <h1 className="mypage-title">{t('myPage.heading')}</h1>
      {/* <div className="mb-4">
        <AdBanner slot="3193498609" />
      </div> */}

      {!token ? (
        <div className="text-center py-20">
          <p className="text-gray-300 font-semibold mb-2">{t('myPage.loginRequired')}</p>
          <p className="text-sm text-gray-500 mb-6">{t('myPage.loginRequiredDesc')}</p>
          <button
            onClick={() => goToLogin(navigate)}
            className="min-h-12 px-6 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-500 transition-colors"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t('common.login')}
          </button>
        </div>
      ) : (
      <>
      {/* 탭: 프로필 / 보관함 */}
      <div className="mypage-tabs" role="tablist" aria-label={t('myPage.heading')}>
        {[
          { key: 'profile', label: t('myPage.tabProfile') },
          { key: 'collection', label: t('myPage.tabCollection') },
        ].map((tb) => (
          <button
            key={tb.key}
            role="tab"
            aria-selected={activeTab === tb.key}
            onClick={() => selectTab(tb.key)}
            className={`mypage-tab ${activeTab === tb.key ? 'is-active' : ''}`}
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {activeTab === 'collection' ? (
        <CollectionGrid navigate={navigate} t={t} />
      ) : (
      <>
      {/* 프로필 */}
      <div className="p-4 bg-gray-900 rounded-xl border border-gray-800">
        {editing ? (
          <div className="flex flex-col items-center gap-4">
            <button
              onClick={() => fileInputRef.current?.click()}
              aria-label={t('common.edit')}
              className="relative sw-20 sh-20 rounded-full bg-gray-800 overflow-hidden flex-shrink-0 group"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {avatarDisplay ? (
                <img src={avatarDisplay} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-600 text-2xl">
                  {editName?.[0] || '?'}
                </div>
              )}
              <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={20}
              aria-label={t('myPage.nickname')}
              placeholder={t('myPage.nickname')}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:border-indigo-500 focus:outline-none text-center"
            />
            <div className="flex gap-2 w-full">
              <button
                onClick={cancelEdit}
                className="flex-1 min-h-11 py-2 text-sm text-gray-400 bg-gray-800 rounded-lg hover:bg-gray-700 transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !editName.trim()}
                className="flex-1 min-h-11 py-2 text-sm text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 disabled:opacity-40 transition-colors"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {saving ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <div className="sw-14 sh-14 rounded-full bg-gray-800 overflow-hidden flex-shrink-0">
              {account?.avatarUrl ? (
                <img src={account.avatarUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-600 text-xl">
                  {account?.name?.[0] || '?'}
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">{account?.name || t('common.user')}</p>
              <p className="text-sm text-gray-400 truncate">{account?.email}</p>
            </div>
            <button
              onClick={startEdit}
              disabled={!dbUser}
              className="px-3 py-1.5 text-xs text-gray-300 bg-gray-800 border border-gray-700 rounded-lg hover:bg-gray-700 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {t('common.edit')}
            </button>
          </div>
        )}
      </div>

      {needsVerification && verificationRow(true)}

      {/* 마스크 상점 */}
      <button
        onClick={() => navigate('/mask-shop')}
        className="w-full mt-4 p-4 bg-gray-900 rounded-xl border border-gray-800 flex items-center justify-between hover:bg-gray-800/50 transition-colors"
        style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
      >
        <div className="flex items-center gap-3">
          <MaskIcon className="text-2xl" />
          <div className="text-left">
            <p className="text-sm font-bold text-gray-100">{t('maskShop.heading')}</p>
            <p className="text-xs text-gray-400">{t('myPage.masksCount', { count: masks })}</p>
          </div>
        </div>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>

      {/* 메뉴 */}
      <div className="mypage-settings">
        {!needsVerification && verificationRow()}
        {pushStatus !== 'unsupported' && (
          <button
            onClick={async () => {
              if (pushBusy) return
              setPushBusy(true)
              try {
                if (pushOn) {
                  // OS 권한은 앱이 끌 수 없으므로 서버에 수신 거부를 남긴다.
                  // 웹 구독은 여기서 함께 해제 — 네이티브 토큰은 그대로 두고
                  // 서버 게이트만 닫아, 다시 켤 때 재등록 없이 바로 동작하게 한다.
                  await unregisterPushNotifications()
                  const { pushEnabled } = await api.put('/push/preference', { enabled: false })
                  setPushEnabled(pushEnabled)
                } else {
                  const result = pushStatus === 'granted' ? 'granted' : await requestPushPermission()
                  setPushStatus(result)
                  if (result !== 'granted') return // OS 단계에서 거부되면 서버 값은 건드리지 않는다
                  await registerPushNotifications()
                  const { pushEnabled } = await api.put('/push/preference', { enabled: true })
                  setPushEnabled(pushEnabled)
                }
              } catch (e) {
                console.warn('push preference toggle failed', e)
              } finally {
                setPushBusy(false)
              }
            }}
            disabled={pushBusy}
            role="switch"
            aria-checked={pushOn}
            aria-label={t('myPage.notifications')}
            className={`mypage-setting-row ${pushBusy ? 'opacity-50' : ''}`}
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            <span className="text-gray-200">{t('myPage.notifications')}</span>
            <span className={`mypage-push-indicator ${pushOn ? 'is-on' : ''}`} aria-hidden="true"><span /></span>
          </button>
        )}
        <button
          ref={languageTriggerRef}
          aria-haspopup="dialog"
          aria-expanded={showLangModal}
          onClick={() => setShowLangModal(true)}
          className="mypage-setting-row"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <span className="text-gray-200">{t('myPage.language')}</span>
          <div className="mypage-row-end">
            <div className="w-5 h-5 rounded-full overflow-hidden ring-1 ring-gray-700 flex-shrink-0">
              <img
                src={`https://flagcdn.com/w80/${currentLang.flag}.png`}
                alt=""
                className="w-full h-full object-cover"
              />
            </div>
            <span className="text-gray-400 fs-[13px]">{currentLang.label}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
        </button>
        <button
          ref={fontSizeTriggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={showFontSizeModal}
          onClick={() => setShowFontSizeModal(true)}
          className="mypage-setting-row"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <span className="text-gray-200">{t('chatSettings.fontSize.heading')}</span>
          <div className="mypage-row-end">
            <span className="text-gray-400 fs-[13px]">{t(`chatSettings.fontSize.options.${getUserChatFontSize(user)}`)}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
        </button>
        <button
          onClick={() => navigate('/inquiry')}
          className="mypage-setting-row"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <span className="text-gray-200">{t('myPage.inquiry')}</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
        <button
          type="button"
          data-menu-item="year-recap"
          onClick={() => navigate('/recap')}
          className="mypage-setting-row"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <span className="text-gray-200">{t('recap.title')}</span>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600 flex-shrink-0">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
        {dbUser?.role === 'ADMIN' && (
          <button
            onClick={() => navigate('/admin')}
            className="mypage-setting-row"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            <span className="text-indigo-400">{t('myPage.adminPage')}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        )}
        <button
          onClick={handleLogout}
          className="mypage-setting-row mypage-logout"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('common.logout')}
        </button>
        <button
          onClick={() => navigate('/account/delete')}
          className="mypage-setting-row mypage-delete"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          {t('myPage.deleteAccount')}
        </button>
      </div>
      </>
      )}
      </>
      )}

      {/* 글자 크기 모달 */}
      {showFontSizeModal && (
        <LayoutPortal>
        <div className="mypage-language-overlay fs-scaled">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowFontSizeModal(false)} />
          <div ref={fontSizeDialogRef} role="dialog" aria-modal="true" aria-labelledby="mypage-font-size-title" className="mypage-language-dialog relative bg-gray-900 border border-gray-800 rounded-2xl p-5 w-full max-w-sm">
            <h2 id="mypage-font-size-title" className="text-base font-bold text-white text-center mb-1">{t('chatSettings.fontSize.heading')}</h2>
            <p className="text-xs text-gray-400 text-center mb-4 break-keep">{t('chatSettings.fontSize.description')}</p>
            <FontSizePicker />
            <button type="button" className="mt-3 min-h-11 w-full text-sm text-gray-400" onClick={() => setShowFontSizeModal(false)} style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>{t('common.close')}</button>
          </div>
        </div>
        </LayoutPortal>
      )}

      {/* 언어 선택 모달 */}
      {showLangModal && (
        <LayoutPortal>
        <div className="mypage-language-overlay fs-scaled">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowLangModal(false)} />
          <div ref={languageDialogRef} role="dialog" aria-modal="true" aria-labelledby="mypage-language-title" className="mypage-language-dialog relative bg-gray-900 border border-gray-800 rounded-2xl p-5 w-full max-w-xs">
            <h2 id="mypage-language-title" className="text-base font-bold text-white text-center mb-4">{t('myPage.language')}</h2>
            <div className="flex flex-col gap-1.5">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  lang={lang.code}
                  aria-pressed={currentLang.code === lang.code}
                  onClick={() => changeLanguage(lang.code)}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${
                    currentLang.code === lang.code
                      ? 'bg-indigo-600/15 border border-indigo-500/50'
                      : 'bg-gray-800/50 border border-gray-700 hover:border-gray-600'
                  }`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <div className="w-7 h-7 rounded-full overflow-hidden ring-1 ring-black/20 flex-shrink-0">
                    <img
                      src={`https://flagcdn.com/w80/${lang.flag}.png`}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className={`text-sm font-medium ${currentLang.code === lang.code ? 'text-indigo-300' : 'text-gray-200'}`}>
                    {lang.label}
                  </span>
                  {currentLang.code === lang.code && (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="ml-auto text-indigo-400">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
            <button type="button" className="mt-3 min-h-11 w-full text-sm text-gray-400" onClick={() => setShowLangModal(false)} style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>{t('common.close')}</button>
          </div>
        </div>
        </LayoutPortal>
      )}
    </div>
  )
}

// 보관함 탭 — 애셋 보유 캐릭터 그리드. 팔로우 → 대화 중 → 나머지 순으로 구역을 나눈다.
// 각 구역 안의 순서는 서버가 준 순서(보유 애셋 많은 순)를 그대로 쓴다.
function CollectionGrid({ navigate, t }) {
  const [chars, setChars] = useState(null)
  const [followedIds, setFollowedIds] = useState(() => new Set())
  const [liked, setLiked] = useState({ shorts: [], total: 0 })

  useEffect(() => {
    let alive = true
    // 둘 다 받은 뒤 한 번에 그린다 — 따로 그리면 순서가 바뀌며 화면이 튄다.
    // 팔로우 조회가 실패해도 보관함은 기존 순서로 보여준다.
    Promise.all([
      api.get('/collection'),
      api.get('/follows').catch(() => ({ characterIds: [] })),
      // 좋아요한 쇼츠는 부가 칸 — 실패하면 칸만 숨긴다
      api.get('/shorts/liked?limit=12').catch(() => ({ shorts: [], total: 0 })),
    ])
      .then(([collectionRes, followsRes, likedRes]) => {
        if (!alive) return
        setFollowedIds(new Set(followsRes.characterIds || []))
        setLiked({ shorts: likedRes.shorts || [], total: likedRes.total || 0 })
        setChars(collectionRes.characters || [])
      })
      .catch(() => { if (alive) setChars([]) })
    return () => { alive = false }
  }, [])

  if (chars === null) {
    return <p className="text-center text-sm text-gray-500 py-16">{t('common.loading')}</p>
  }
  const likedRow = liked.total > 0 ? <LikedShortsRow liked={liked} navigate={navigate} t={t} /> : null
  if (chars.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {likedRow}
        <div className="text-center py-16">
          <p className="text-sm text-gray-400 mb-1">{t('collection.empty')}</p>
          <p className="text-xs text-gray-600">{t('collection.emptyDesc')}</p>
        </div>
      </div>
    )
  }

  // 한 캐릭터는 한 구역에만 — 팔로우했으면 대화 중이어도 팔로우 구역에 둔다.
  const followed = []
  const chatting = []
  const others = []
  for (const item of chars) {
    if (followedIds.has(item.character.id)) followed.push(item)
    else if (item.chatting) chatting.push(item)
    else others.push(item)
  }

  // 팔로우도 대화 중도 없으면 구역을 나누지 않는다.
  if (others.length === chars.length) {
    return (
      <div className="flex flex-col gap-6">
        {likedRow}
        <CollectionCards items={others} navigate={navigate} />
      </div>
    )
  }

  const sections = [
    { key: 'following', title: t('collection.sectionFollowing'), items: followed },
    { key: 'chatting', title: t('collection.sectionChatting'), items: chatting },
    { key: 'others', title: t('collection.sectionOthers'), items: others },
  ].filter((section) => section.items.length > 0)

  return (
    <div className="flex flex-col gap-6">
      {likedRow}
      {sections.map((section) => (
        <section key={section.key}>
          <h2 className="text-sm font-semibold text-gray-200 mb-3">{section.title}</h2>
          <CollectionCards items={section.items} navigate={navigate} />
        </section>
      ))}
    </div>
  )
}

// 좋아요한 쇼츠 — 가로로 넘기는 썸네일 줄. 누르면 그 컷부터 쇼츠 화면(/shorts/liked)에서 이어 본다.
// 아직 해금하지 않은 컷도 남겨 두어, 마스크가 생겼을 때 돌아와 해금할 수 있게 한다.
function LikedShortsRow({ liked, navigate, t }) {
  const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-200">
          {t('collection.likedShorts')} <span className="text-gray-500">{liked.total}</span>
        </h2>
        <button type="button" onClick={() => navigate('/shorts/liked')} className="min-h-11 px-1 text-xs text-gray-400" style={NO_TAP}>
          {t('collection.likedSeeAll')}
        </button>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
        {liked.shorts.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => navigate(`/shorts/liked?start=${item.id}`)}
            aria-label={`${item.characterName} · ${t(item.unlocked ? 'collection.likedPlayable' : 'collection.likedLocked')}`}
            className="relative aspect-[3/4] w-[28%] shrink-0 overflow-hidden rounded-lg bg-gray-800"
            style={NO_TAP}
          >
            <img src={item.imageUrl} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
            <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white">
              {item.unlocked ? (
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>
              ) : (
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
              )}
            </span>
            <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1 pt-4 text-left text-[11px] text-white">
              {item.characterName}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

// 캐릭터 카드 그리드. 선택 시 /collection/:id 로 이동.
function CollectionCards({ items, navigate }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map(({ character }) => (
        <button
          key={character.id}
          onClick={() => navigate(`/collection/${character.id}`)}
          className="flex flex-col items-center gap-2"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
        >
          <div className="relative sw-20 max-w-full aspect-square rounded-full overflow-hidden border border-gray-700 bg-gray-800">
            {character.profileImage ? (
              <img src={character.profileImage} alt={character.name} className="w-full h-full object-cover avatar-crop" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-gray-600 text-xl">
                {character.name?.[0] || '?'}
              </div>
            )}
          </div>
          <span className="text-xs text-gray-300 truncate w-full text-center">{character.name}</span>
        </button>
      ))}
    </div>
  )
}
