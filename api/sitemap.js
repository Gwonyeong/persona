// /sitemap.xml — 공개 캐릭터 목록을 서버에서 읽어 매번 만든다 (vercel.json 이 이 함수로 넘긴다).
// 캐릭터가 공개·비공개될 때마다 정적 파일을 고칠 필요가 없게 하려는 것.

import { API_URL, escapeHtml, fetchJson } from './_lib.js'
import { SITE_ORIGIN, characterUrl } from '../src/lib/seo.js'

const STATIC_PAGES = [
  { loc: `${SITE_ORIGIN}/`, changefreq: 'daily', priority: '1.0' },
  { loc: `${SITE_ORIGIN}/about`, changefreq: 'monthly', priority: '0.5' },
  { loc: `${SITE_ORIGIN}/terms`, changefreq: 'monthly', priority: '0.3' },
  { loc: `${SITE_ORIGIN}/privacy-policy.html`, changefreq: 'monthly', priority: '0.3' },
]

function toDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null
}

function urlEntry({ loc, lastmod, changefreq, priority }) {
  return [
    '  <url>',
    `    <loc>${escapeHtml(loc)}</loc>`,
    lastmod ? `    <lastmod>${lastmod}</lastmod>` : '',
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : '',
    priority ? `    <priority>${priority}</priority>` : '',
    '  </url>',
  ].filter(Boolean).join('\n')
}

export function buildSitemap(characters) {
  const entries = [
    ...STATIC_PAGES,
    ...characters
      .filter((character) => Number.isInteger(character?.id))
      .sort((a, b) => a.id - b.id)
      .map((character) => ({
        loc: characterUrl(character.id),
        lastmod: toDate(character.publishedAt || character.createdAt),
        changefreq: 'weekly',
        priority: '0.8',
      })),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(urlEntry),
    '</urlset>',
    '',
  ].join('\n')
}

export default async function handler(req, res) {
  let characters = []
  let ok = false
  try {
    const { data } = await fetchJson(`${API_URL}/characters`, { timeoutMs: 8000 })
    if (Array.isArray(data?.characters)) {
      characters = data.characters
      ok = true
    }
  } catch (error) {
    console.error('[sitemap] character list fetch failed', error?.message)
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  // 목록을 못 읽었으면 고정 페이지만 내보내되, 그 상태가 오래 캐시되지 않게 한다.
  res.setHeader('Cache-Control', ok ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'no-store')
  res.status(200).send(buildSitemap(characters))
}
