// 캐릭터 상세 페이지(/characters/:id)를 검색봇·링크 미리보기 봇에게 줄 때 쓰는 함수.
//
// 이 사이트는 SPA 라서 서버가 주는 HTML 은 어느 주소든 같고, 페이지별 제목·설명은
// 자바스크립트가 돌아야 붙는다. 카카오톡·인스타그램 미리보기나 네이버 봇은 자바스크립트를
// 실행하지 않으므로, 봇 요청일 때만(vercel.json 의 user-agent 조건) 이 함수가 index.html 에
// 캐릭터별 메타 태그를 끼워 넣어 돌려준다.
//
// 응답은 언제나 "앱이 그대로 뜨는 index.html" 이다 — 사람이 이 경로로 들어와도 정상 동작한다.

import { API_URL, escapeHtml, fetchJson, injectHead } from './_lib.js'
import { SITE_NAME, characterMeta } from '../src/lib/seo.js'

// index.html 은 배포마다 고정이므로 인스턴스가 살아 있는 동안 재사용한다.
const indexHtmlCache = new Map()

async function loadIndexHtml(origin) {
  if (indexHtmlCache.has(origin)) return indexHtmlCache.get(origin)
  const res = await fetch(`${origin}/index.html`, { signal: AbortSignal.timeout(4000) })
  const html = res.ok ? await res.text() : ''
  if (!html.includes('<div id="root">')) throw new Error(`index.html unavailable (${res.status})`)
  indexHtmlCache.set(origin, html)
  return html
}

function buildHead(meta) {
  const e = escapeHtml
  // 브라우저에서는 src/components/PageMeta.jsx 가 같은 태그를 찾아 값을 갱신한다 (새로 만들지 않음).
  return [
    `<title>${e(meta.title)}</title>`,
    `<meta name="description" content="${e(meta.description)}" />`,
    `<link rel="canonical" href="${e(meta.url)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="${e(SITE_NAME)}" />`,
    `<meta property="og:title" content="${e(meta.title)}" />`,
    `<meta property="og:description" content="${e(meta.description)}" />`,
    `<meta property="og:url" content="${e(meta.url)}" />`,
    `<meta property="og:image" content="${e(meta.image)}" />`,
    `<meta name="twitter:card" content="summary" />`,
  ].map((line) => `    ${line}`).join('\n')
}

function buildRoot(meta) {
  const e = escapeHtml
  return [
    '<main>',
    `<h1>${e(meta.name)}</h1>`,
    meta.tagline ? `<p>${e(meta.tagline)}</p>` : '',
    meta.quote ? `<blockquote>${e(meta.quote)}</blockquote>` : '',
    `<img src="${e(meta.image)}" alt="${e(meta.name)}" width="360" />`,
    '</main>',
  ].join('')
}

export default async function handler(req, res) {
  const id = String(req.query?.id || '')
  const host = req.headers['x-forwarded-host'] || req.headers.host
  const origin = `https://${host}`

  let html
  try {
    html = await loadIndexHtml(origin)
  } catch (error) {
    // index.html 을 못 읽으면 끼워 넣을 대상이 없다. 원래 주소로 다시 보내면 정적 index.html 이 나간다
    // (_spa 가 붙은 요청은 vercel.json 조건에서 이 함수로 다시 들어오지 않는다).
    console.error('[character-page] index.html load failed', error?.message)
    res.setHeader('Cache-Control', 'no-store')
    res.redirect(302, `/characters/${encodeURIComponent(id)}?_spa=1`)
    return
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8')

  let result
  try {
    result = /^\d+$/.test(id) ? await fetchJson(`${API_URL}/characters/${id}`) : { status: 404, data: null }
  } catch (error) {
    // API 장애·타임아웃 — 메타 없이 앱만 내보낸다. 일시적이므로 캐시하지 않는다.
    console.error('[character-page] character fetch failed', error?.message)
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).send(html)
    return
  }

  const character = result.data?.character
  if (!character?.name) {
    if (result.status === 404) {
      // 없는(또는 비공개) 캐릭터 — 검색 결과에 남지 않게 한다. 앱은 그대로 뜬다.
      res.setHeader('Cache-Control', 'public, s-maxage=300')
      res.status(404).send(injectHead(html, '    <meta name="robots" content="noindex" />'))
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).send(html)
    return
  }

  const meta = characterMeta(character)
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
  res.status(200).send(injectHead(html, buildHead(meta), { rootHtml: buildRoot(meta) }))
}
