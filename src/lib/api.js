import useStore from '../store/useStore'
import i18n from '../i18n'
import { transformUserNameTokens } from './userName'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api'

// 모든 API 응답의 문자열 필드에 박혀 있는 {userName} placeholder 를 사용자 닉네임으로
// 치환. 컴포넌트는 별도 처리 필요 없음. 인증 안 됨/로그인 전엔 '유저' 로 폴백.
function resolveUserName() {
  const user = useStore.getState().user
  return user?.name || '유저'
}

// 서버가 오래된 토큰을 새 토큰으로 갈아끼워 주면(X-Refreshed-Token) 저장해 둔다.
// 슬라이딩 세션 — 7일 안에 한 번이라도 들어오면 로그인이 유지된다 (server lib/authToken.js).
//
// 스토어의 token 은 일부러 바꾸지 않고 localStorage 에만 쓴다. token 을 deps 로 거는
// useEffect 가 20곳 넘게 있어서(Chat·ChatV2 방 재로딩 포함) 세션 중에 바꾸면 화면이 통째로
// 다시 불린다. 지금 들고 있는 토큰은 아직 유효하고, 다음 앱 실행 때 새 토큰이 읽힌다.
// 요청 도중 로그아웃/계정 전환이 있었으면 보낸 토큰과 현재 토큰이 달라지므로 무시한다.
let refreshedFrom = null
function applyRefreshedToken(res, sentToken) {
  const fresh = res.headers.get('X-Refreshed-Token')
  if (!fresh || !sentToken || refreshedFrom === sentToken) return
  if (useStore.getState().token !== sentToken) return
  try {
    localStorage.setItem('token', fresh)
    refreshedFrom = sentToken
  } catch {
    // 저장소 접근 불가(사생활 모드 등) — 기존 토큰으로 계속 동작
  }
}

// 401 이 났어도 localStorage 에 이미 갱신된 토큰이 있으면(앱을 오래 띄워둬서 메모리의 옛 토큰만
// 만료된 경우) 로그아웃하지 않고 그 토큰으로 갈아탄다.
function handleUnauthorized(sentToken) {
  let stored = null
  try { stored = localStorage.getItem('token') } catch { /* noop */ }
  const store = useStore.getState()
  if (stored && stored !== sentToken && store.token === sentToken) store.setToken(stored)
  else store.clearAuth()
}

async function request(path, requestOptions = {}) {
  // anonymous — 로그인 상태여도 토큰 없이 요청한다 (유저별 오버라이드가 없는 공개 응답이 필요할 때)
  const { anonymous = false, ...options } = requestOptions
  const token = anonymous ? null : useStore.getState().token
  const headers = { ...options.headers }

  headers['Accept-Language'] = i18n.language || 'en'

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${API_URL}${path}`, { ...options, headers })
  applyRefreshedToken(res, token)
  const data = await res.json()

  if (!res.ok) {
    if (res.status === 401 && token) handleUnauthorized(token)
    const err = new Error(data.error || 'Request failed')
    err.status = res.status
    err.data = data
    throw err
  }

  // 어드민 응답은 원본 유지 — {userName} placeholder를 실제 닉네임으로 바꾸면
  // 캐릭터 데이터(promptDataV1·personality·firstMessageV2 등) 편집 시 원본을 알 수 없어 혼란.
  // 어드민은 authoring 화면이므로 raw placeholder를 그대로 노출한다.
  if (path.startsWith('/admin')) return data
  return transformUserNameTokens(data, resolveUserName())
}

async function streamRequest(path, body, onEvent) {
  const token = useStore.getState().token
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'Accept-Language': i18n.language || 'en',
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  applyRefreshedToken(res, token)

  if (!res.ok) {
    if (res.status === 401 && token) handleUnauthorized(token)
    const data = await res.json().catch(() => ({}))
    const err = new Error(data.error || 'Request failed')
    err.status = res.status
    err.data = data
    throw err
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  // eventType은 청크 경계를 넘어 유지되어야 한다. 빈 라인(SSE 메시지 종결자)에서만 리셋.
  let eventType = null
  let dataLine = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''

    for (let raw of lines) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
      if (line === '') {
        // SSE 메시지 종결: 누적된 event/data를 dispatch
        if (eventType && dataLine !== null) {
          try {
            const parsed = JSON.parse(dataLine)
            onEvent(eventType, transformUserNameTokens(parsed, resolveUserName()))
          } catch {}
        }
        eventType = null
        dataLine = null
      } else if (line.startsWith('event: ')) {
        eventType = line.slice(7)
      } else if (line.startsWith('data: ')) {
        dataLine = line.slice(6)
      }
    }
  }
}

export const api = {
  get: (path) => request(path),
  // 토큰 없이 GET — 예: 캐릭터 기본 프로필(마스크 패스 프로필 보상으로 바뀌기 전 공개 이미지)
  getAnonymous: (path) => request(path, { anonymous: true }),
  post: (path, body, options = {}) =>
    request(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
      ...options,
    }),
  put: (path, body) =>
    request(path, {
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  patch: (path, body) =>
    request(path, {
      method: 'PATCH',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  delete: (path, body) =>
    request(path, { method: 'DELETE', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }),
  stream: streamRequest,
}
