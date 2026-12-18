// 다른 앱의 내장 브라우저(인스타그램·페이스북·카카오톡 등) 판별 + 외부 브라우저로 내보내기.
//
// 왜 필요한가:
// 1) 안드로이드 인앱 브라우저는 UA 에 `wv` 가 들어가서, UA 만 보면 우리 Capacitor 앱과 구분이 안 된다.
//    그대로 두면 웹 방문자가 앱으로 오인돼 로그인이 딥링크(com.pesona.app://)로 빠지고 웹 결제도 숨겨진다.
// 2) Google 은 내장 WebView 에서의 OAuth 를 막는다(disallowed_useragent). 인앱 브라우저 안에서는
//    어떤 방식으로도 Google 로그인이 안 되므로, 로그인 시점에 외부 브라우저로 내보내야 한다.
//
// 목록에 없는 WebView 는 예전처럼 "앱일 수 있음"으로 남긴다 — Play 정책상 앱 안에 웹 결제가
// 노출되는 쪽이 더 위험하기 때문에, 확실히 아는 인앱 브라우저만 웹으로 취급한다.

const IN_APP_PATTERNS = [
  ['kakaotalk', /KAKAOTALK/i],
  ['line', /\bLine\//i],
  ['instagram', /Instagram/i],
  ['threads', /Barcelona/i],
  ['facebook', /FBAN|FBAV|FB_IAB|FB4A|FBIOS/i],
  ['naver', /NAVER\(inapp/i],
  ['daum', /DaumApps/i],
  ['band', /\bBAND\//i],
  ['tiktok', /musical_ly|BytedanceWebview|TikTok/i],
  ['twitter', /Twitter/i],
  ['snapchat', /Snapchat/i],
  ['everytime', /everytimeApp/i],
]

// 인앱 브라우저면 그 앱 이름(소문자), 아니면 null.
export function getInAppBrowser(ua = navigator.userAgent || '') {
  for (const [name, pattern] of IN_APP_PATTERNS) {
    if (pattern.test(ua)) return name
  }
  return null
}

export function isInAppBrowser(ua) {
  return getInAppBrowser(ua) !== null
}

// url 을 기기의 외부 브라우저로 여는 주소. 이동은 호출부가 한다(테스트하기 쉽게 분리).
// fallbackUrl: 안드로이드에서 Chrome 을 못 열었을 때 인앱 브라우저가 대신 여는 주소.
export function buildExternalBrowserUrl(url, { ua = navigator.userAgent || '', fallbackUrl } = {}) {
  const app = getInAppBrowser(ua)
  const target = new URL(url)

  // 카카오톡은 전용 스킴이 양 플랫폼에서 동작한다.
  if (app === 'kakaotalk') {
    return `kakaotalk://web/openExternal?url=${encodeURIComponent(target.toString())}`
  }
  // 라인은 쿼리 하나로 외부 브라우저에서 다시 연다.
  if (app === 'line') {
    target.searchParams.set('openExternalBrowser', '1')
    return target.toString()
  }
  if (/Android/i.test(ua)) {
    const scheme = target.protocol.replace(':', '')
    const fallback = fallbackUrl ? `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};` : ''
    return `intent://${target.host}${target.pathname}${target.search}#Intent;scheme=${scheme};package=com.android.chrome;${fallback}end`
  }
  // iOS: Safari 로 넘기는 스킴 (iOS 17+). 더 낮은 버전은 아무 일도 안 일어나므로 호출부가 안내를 띄운다.
  return `x-safari-${target.toString()}`
}

const PLAY_PACKAGE = 'com.pesona.app'

export function isAndroid(ua = navigator.userAgent || '') {
  return /Android/i.test(ua)
}

// Play 스토어의 페소나 앱 페이지. 안드로이드에서는 스토어 앱을 바로 띄우고(내장 브라우저가
// https 링크를 자기 안에서 열어버리는 걸 피한다), 실패하면 웹 스토어 페이지로 넘어간다.
// referrer 는 Play Console 유입 보고서에 어느 앱의 내장 브라우저에서 왔는지 남기기 위한 값.
export function buildPlayStoreUrl(ua = navigator.userAgent || '') {
  const source = getInAppBrowser(ua) || 'web'
  const referrer = encodeURIComponent(`utm_source=${source}&utm_medium=inapp_web`)
  const webUrl = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}&referrer=${referrer}`
  if (!isAndroid(ua)) return webUrl
  return `intent://details?id=${PLAY_PACKAGE}&referrer=${referrer}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`
}

export function openPlayStore(ua) {
  window.location.href = buildPlayStoreUrl(ua)
}

export function openInExternalBrowser(url = window.location.href, options) {
  window.location.href = buildExternalBrowserUrl(url, options)
}
