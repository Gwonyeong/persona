// api/ 함수 공용 헬퍼. 파일명이 _ 로 시작하면 Vercel 이 라우트로 만들지 않는다.

export const API_URL = (process.env.VITE_API_URL || 'https://pesonaprod.vercel.app/api').replace(/\/$/, '')

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function fetchJson(url, { timeoutMs = 4000, headers } = {}) {
  const res = await fetch(url, {
    headers: { 'Accept-Language': 'ko', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  })
  return { status: res.status, data: res.ok ? await res.json() : null }
}

// index.html 의 기본 메타(제목·설명·og·twitter·canonical)를 걷어내고 head 블록을 끼워 넣는다.
// rootHtml 이 있으면 자바스크립트를 실행하지 않는 크롤러가 읽을 본문을 #root 안에 채운다
// (브라우저에서는 React 가 마운트되면서 통째로 교체한다).
export function injectHead(html, headHtml, { rootHtml = '', lang = 'ko' } = {}) {
  let out = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="twitter:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<html\s+lang="[^"]*"/i, `<html lang="${lang}"`)
    .replace(/<\/head>/i, `${headHtml}\n  </head>`)
  if (rootHtml) {
    out = out.replace(/<div id="root"><\/div>/i, `<div id="root">${rootHtml}</div>`)
  }
  return out
}
