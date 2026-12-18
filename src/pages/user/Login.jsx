import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import i18n from '../../i18n'
import { isNativeApp } from '../../lib/webPayment'
import { isAndroid, isInAppBrowser, openInExternalBrowser, openPlayStore } from '../../lib/inAppBrowser'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api'

const NO_OUTLINE = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

// 클립보드 API 가 막힌 내장 브라우저용 폴백 포함.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const el = document.createElement('textarea')
      el.value = text
      el.setAttribute('readonly', '')
      el.style.position = 'fixed'
      el.style.opacity = '0'
      document.body.appendChild(el)
      el.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(el)
      return ok
    } catch {
      return false
    }
  }
}

export default function Login() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { setToken, setUser, token } = useStore()
  const googleBtnRef = useRef(null)
  // 우리 Capacitor 앱 — 시스템 브라우저 + 딥링크로 로그인한다.
  const inWebView = isNativeApp()
  // 다른 앱의 내장 브라우저(인스타그램·카카오톡 등).
  // 안드로이드는 Play 스토어의 앱으로 유도한다.
  // 앱이 없는 iOS 는 일반 웹과 같은 구글 로그인 버튼을 그대로 띄우고, 막히면 쓰라고 Safari 로 여는 링크를 아래에 둔다
  // (2026-12-18 — 구글이 인앱 브라우저를 실제로 막는지 실기기로 확인되지 않아 우선 시도해 보기로 함).
  const inApp = !inWebView && isInAppBrowser()
  const inAppStore = inApp && isAndroid()
  const [showInAppGuide, setShowInAppGuide] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const hadTokenRef = useRef(!!token)
  const [errorMessage, setErrorMessage] = useState('')

  // PG 검수용 테스트 계정 로그인. 웹에서만 노출한다 (앱에는 존재하지 않는 것처럼).
  const showTestLogin = !isNativeApp()
  const [testOpen, setTestOpen] = useState(false)
  const [testId, setTestId] = useState('')
  const [testPw, setTestPw] = useState('')
  const [testBusy, setTestBusy] = useState(false)

  const returnTo = searchParams.get('returnTo') || '/'
  const authError = searchParams.get('authError')

  // 앱(WebView) 로그인은 시스템 브라우저를 거쳐 딥링크로 돌아오므로, 서버 거부 사유가
  // 쿼리(?authError=)로 들어온다 — App.jsx __handleNativeAuth 참조.
  useEffect(() => {
    if (!authError) return
    setErrorMessage(authError === 'RESIGNUP_BLOCKED' ? t('login.resignupBlocked') : t('login.failed'))
  }, [authError])

  const goBack = () => {
    navigate(returnTo, { replace: true })
  }

  // 닫기 — 로그인 없이 나가는 경우. returnTo 가 로그인 필수 페이지(스토리 등)면 거기로 보내봤자
  // 다시 이 페이지로 튕겨 루프가 되므로, 이전 화면으로 돌아가고 이전 화면이 없으면(직접 진입) 홈으로.
  const dismiss = () => {
    if (token) return goBack()
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/', { replace: true })
  }

  // WebView에서 딥링크로 토큰이 들어오면 자동 복귀
  useEffect(() => {
    if (!hadTokenRef.current && token) {
      window.gtag?.('event', 'login', { method: 'google_webview' })
      goBack()
    }
  }, [token])

  // 이미 로그인된 채로 진입한 경우 즉시 복귀
  useEffect(() => {
    if (hadTokenRef.current) goBack()
  }, [])

  useEffect(() => {
    if (inWebView || inAppStore) return

    const initGoogle = () => {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredentialResponse,
      })
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        shape: 'pill',
        size: 'large',
        width: 312,
        text: 'signin_with',
        locale: i18n.language || 'en',
      })
    }

    if (window.google?.accounts?.id) {
      initGoogle()
    } else {
      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.onload = initGoogle
      document.body.appendChild(script)
    }
  }, [])

  const handleCredentialResponse = async (response) => {
    try {
      setErrorMessage('')
      const { token: newToken, user, isNewUser } = await api.post('/auth/google', {
        credential: response.credential,
      })
      setToken(newToken)
      setUser(user)
      window.gtag?.('event', 'login', { method: 'google' })
      if (isNewUser) {
        window.gtag?.('event', 'sign_up', { method: 'google' })
        const conv = import.meta.env.VITE_GADS_CONVERSION_SIGNUP
        if (conv) window.gtag?.('event', 'conversion', { send_to: conv })
      }
      goBack()
    } catch (error) {
      console.error('Login failed:', error)
      if (error?.data?.code === 'RESIGNUP_BLOCKED') {
        setErrorMessage(t('login.resignupBlocked'))
      } else {
        setErrorMessage(error?.data?.error || error?.message || '')
      }
    }
  }

  const handleTestLogin = async (e) => {
    e.preventDefault()
    if (testBusy) return
    setTestBusy(true)
    setErrorMessage('')
    try {
      const { token: newToken, user } = await api.post('/auth/test-login', {
        username: testId,
        password: testPw,
      })
      setToken(newToken)
      setUser(user)
      goBack()
    } catch (error) {
      setErrorMessage(error?.data?.error || '아이디 또는 비밀번호가 올바르지 않습니다.')
    } finally {
      setTestBusy(false)
    }
  }

  const handleWebViewLogin = () => {
    const authUrl = `${API_URL}/auth/google/redirect`
    if (window.Android?.openInBrowser) {
      window.Android.openInBrowser(authUrl)
    } else {
      window.open(authUrl, '_system')
    }
  }

  // 외부 브라우저에서는 지금 로그인 화면을 그대로 연다 (returnTo 유지).
  const handleOpenExternal = () => {
    openInExternalBrowser(window.location.href)
    // 넘어갔다면 이 화면은 가려진다. 그대로 보이면 자동 전환이 안 된 것이므로 직접 여는 방법을 안내.
    setTimeout(() => {
      if (document.visibilityState === 'visible') setShowInAppGuide(true)
    }, 1500)
  }

  const handleCopyLink = async () => {
    if (await copyText(window.location.href)) {
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    }
  }

  const googleIcon = (
    <svg width="18" height="18" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z" />
    </svg>
  )

  const storeIcon = (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#fff" d="M4 1.9v14.2c0 .7.76 1.13 1.36.77l11.5-7.1a.9.9 0 0 0 0-1.54L5.36 1.13A.9.9 0 0 0 4 1.9Z" />
    </svg>
  )

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      <style>{`.gis-btn-wrap iframe { border-radius: 999px !important; }`}</style>
      {/* 배경 영상 */}
      <video
        className="absolute inset-0 w-full h-full object-cover"
        src="/login_bg.mp4"
        poster="/login_bg.jpg"
        autoPlay
        muted
        loop
        playsInline
        onLoadedMetadata={(e) => { e.currentTarget.playbackRate = 0.5 }}
        onTimeUpdate={(e) => {
          if (e.currentTarget.currentTime >= 4) e.currentTarget.currentTime = 0
        }}
      />

      {/* 가독성을 위한 그라데이션 오버레이 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.25) 45%, rgba(0,0,0,0.75) 100%)',
        }}
      />

      {/* 콘텐츠 */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-end px-6"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: `calc(env(safe-area-inset-bottom) + 96px)`,
        }}
      >
        <div className="flex flex-col items-center gap-3 mb-10">
          <p className="text-lg text-white/85 tracking-wide">
            {t('login.heroSubtitle')}
          </p>
          <h1
            className="text-white text-5xl font-bold tracking-tight"
            style={{ fontFamily: 'serif' }}
          >
            Pesona
          </h1>
        </div>

        {errorMessage && (
          <div
            className="mb-4 px-4 py-3 rounded-xl text-sm text-white/90 leading-relaxed text-center"
            style={{
              maxWidth: 360,
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
            }}
            role="alert"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex items-center justify-center w-full">
          {inWebView || inAppStore ? (
            <button
              onClick={inAppStore ? () => openPlayStore() : handleWebViewLogin}
              className="flex items-center justify-center gap-3 text-white text-base font-medium rounded-2xl transition-colors"
              style={{
                outline: 'none',
                WebkitTapHighlightColor: 'transparent',
                width: 360,
                height: 64,
                padding: '0 24px',
                background: '#202124',
                border: '1px solid rgba(255,255,255,0.18)',
              }}
            >
              {inAppStore ? storeIcon : googleIcon}
              {inAppStore ? t('login.inAppStore') : t('login.googleLogin')}
            </button>
          ) : (
            <div
              ref={googleBtnRef}
              className="gis-btn-wrap"
              style={{
                borderRadius: 999,
                overflow: 'hidden',
                width: 360,
                height: 56,
                background: '#202124',
                padding: '8px 24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxSizing: 'border-box',
                border: '1px solid rgba(255,255,255,0.18)',
              }}
            />
          )}
        </div>

        {inApp && (
          <div className="mt-3 flex flex-col items-center gap-2 text-center" style={{ maxWidth: 360, wordBreak: 'keep-all' }}>
            {inAppStore ? (
              <p className="text-xs text-white/70 leading-relaxed">{t('login.inAppStoreNotice')}</p>
            ) : (
              <button
                type="button"
                onClick={handleOpenExternal}
                className="text-xs text-white/70 leading-relaxed underline underline-offset-2"
                style={{ ...NO_OUTLINE, background: 'none', border: 'none', padding: 0 }}
              >
                {t('login.inAppOpenSafari')}
              </button>
            )}
            {!inAppStore && showInAppGuide && (
              <div
                className="w-full px-4 py-3 rounded-xl flex flex-col items-center gap-2"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)' }}
                role="status"
              >
                <p className="text-xs text-white/85 leading-relaxed">{t('login.inAppGuide')}</p>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="text-xs font-semibold text-white rounded-lg px-3"
                  style={{ ...NO_OUTLINE, height: 32, background: 'rgba(255,255,255,0.16)', border: 'none' }}
                >
                  {linkCopied ? t('login.inAppLinkCopied') : t('login.inAppCopyLink')}
                </button>
              </div>
            )}
          </div>
        )}

        {showTestLogin && (
          <div className="w-full flex flex-col items-center" style={{ maxWidth: 360 }}>
            {!testOpen ? (
              <button
                type="button"
                onClick={() => setTestOpen(true)}
                className="mt-4 text-xs text-white/50 hover:text-white/75 transition-colors"
                style={{
                  outline: 'none',
                  WebkitTapHighlightColor: 'transparent',
                  background: 'transparent',
                }}
              >
                관리자 로그인
              </button>
            ) : (
              <form onSubmit={handleTestLogin} className="mt-4 w-full flex flex-col gap-2">
                <input
                  type="text"
                  value={testId}
                  onChange={(e) => setTestId(e.target.value)}
                  placeholder={t('login.adminId')}
                  autoComplete="username"
                  className="w-full text-sm text-white rounded-xl px-4"
                  style={{
                    outline: 'none',
                    WebkitTapHighlightColor: 'transparent',
                    height: 48,
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.18)',
                  }}
                />
                <input
                  type="password"
                  value={testPw}
                  onChange={(e) => setTestPw(e.target.value)}
                  placeholder={t('login.adminPw')}
                  autoComplete="current-password"
                  className="w-full text-sm text-white rounded-xl px-4"
                  style={{
                    outline: 'none',
                    WebkitTapHighlightColor: 'transparent',
                    height: 48,
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.18)',
                  }}
                />
                <button
                  type="submit"
                  disabled={testBusy || !testId || !testPw}
                  className="w-full text-sm font-semibold text-white rounded-xl transition-colors"
                  style={{
                    outline: 'none',
                    WebkitTapHighlightColor: 'transparent',
                    height: 48,
                    border: 'none',
                    background: testBusy || !testId || !testPw ? 'rgba(255,255,255,0.15)' : '#6c5ce7',
                    opacity: testBusy ? 0.7 : 1,
                  }}
                >
                  {testBusy ? t('login.adminSigningIn') : t('login.adminSignIn')}
                </button>
              </form>
            )}
          </div>
        )}

        <button
          onClick={dismiss}
          className="mt-5 text-xs text-white/60 hover:text-white/80 transition-colors"
          style={{ outline: 'none', WebkitTapHighlightColor: 'transparent', background: 'transparent' }}
        >
          {t('common.close')}
        </button>

        <p className="mt-3 text-[11px] text-white/50 text-center px-4 leading-relaxed">
          {t('login.termsAgreement')}
        </p>
      </div>
    </div>
  )
}
