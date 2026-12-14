import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { normalizeRecap, recapExportSnapshot, recapFormatters, RECAP_YEAR, RECAP_BANNER_WINDOW, isRecapBannerOpen } from '../src/lib/yearRecap.js'
import { layoutRecapImage, recapImageLabels, wrapRecapText, loadRecapImage } from '../src/lib/recapImage.js'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const raw = { year: 2026, asOfDate: '2026-12-19', generatedAt: '2026-12-20T03:10:00Z', simple: false, daysTogether: 214, userMessages: 1832,
  affinityMaxCount: 0, peakHourKst: 0, topCharacters: [{ characterId: 12, name: '송다연', profileImage: 'https://example.com/public.webp', messages: 640 }], firstCharacter: null }
assert.equal(isRecapBannerOpen(Date.parse('2026-12-27T23:59:59.999+09:00')), false)
assert.equal(isRecapBannerOpen(Date.parse('2026-12-28T00:00:00+09:00')), true)
assert.equal(isRecapBannerOpen(Date.parse('2027-01-07T23:59:59.999+09:00')), true)
assert.equal(isRecapBannerOpen(Date.parse('2027-01-08T00:00:00+09:00')), false)
assert.equal(isRecapBannerOpen(NaN), false)
assert.equal(normalizeRecap(raw).affinityMaxCount, 0)
assert.equal(normalizeRecap(raw).peakHourKst, 0)
assert.equal(normalizeRecap({ ...raw, peakHourKst: null }).peakHourKst, null)
assert.throws(() => normalizeRecap({ ...raw, generatedAt: 'invalid' }))
assert.throws(() => normalizeRecap({ ...raw, asOfDate: undefined }))
assert.throws(() => normalizeRecap({ ...raw, asOfDate: '2026-02-31' }))
assert.throws(() => normalizeRecap({ ...raw, userMessages: undefined }))
assert.throws(() => normalizeRecap({ ...raw, simple: undefined }))
assert.equal(normalizeRecap({ ...raw, simple: true, userMessages: 19 }).simple, true)
assert.equal(normalizeRecap({ ...raw, simple: false, userMessages: 20 }).simple, false)
assert.equal(normalizeRecap({ ...raw, topCharacters: [] }).topCharacters.length, 0)
assert.equal(normalizeRecap({ ...raw, topCharacters: [{ characterId: 1, name: 'A', profileImage: 'javascript:alert(1)' }] }).topCharacters[0].profileImage, null)
const privateName = 'PRIVATE_NICKNAME'
const hidden = recapExportSnapshot({ ...raw, user: { email: 'private@example.com' }, masks: 999, videos: 200 }, privateName, true)
assert(!JSON.stringify(hidden).includes(privateName)); assert(!('masks' in hidden)); assert(!('user' in hidden)); assert(!('videos' in hidden))
assert.equal(recapExportSnapshot(raw, privateName, false).nickname, privateName)
assert.match(recapFormatters('ko').hour(22), /10/)
assert(!recapFormatters('ko').hour(22).includes('~'))
assert.match(recapFormatters('en').date('2026-12-19T16:00:00Z'), /20/)

const locales = await Promise.all(['ko', 'en', 'ja'].map(async (lang) => [lang, JSON.parse(await read(`public/locales/${lang}/translation.json`)).recap]))
for (const [, copy] of locales) assert.deepEqual(Object.keys(copy).sort(), Object.keys(locales[0][1]).sort())
const tFor = (copy) => (key, args = {}) => {
  assert(key.startsWith('recap.')); const value = copy[key.slice(6)]; assert.equal(typeof value, 'string', key)
  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => args[name] ?? '')
}
const yearEnd = recapImageLabels(normalizeRecap({ ...raw, asOfDate: '2026-12-31', generatedAt: '2027-01-03T01:00:00Z' }), tFor(locales[0][1]), 'ko')
assert.match(yearEnd.date, /2026/); assert.match(yearEnd.date, /31/); assert(!yearEnd.date.includes('2027'))
// Layout planning regression uses conservative glyph estimates. Actual glyphs,
// image decode/PNG output and DOM are a separate browser QA gate.
const ctx = { font: '', measureText(text) { return { width: Array.from(text).reduce((w, c) => w + (/[^\x00-\x7f]/.test(c) ? 1 : 0.54), 0) * Number(this.font.match(/(\d+)px/)[1]) } } }
let cases = 0
for (const [lang, copy] of locales) for (const n of [0, 1, 2, 3]) for (const simple of [false, true]) {
  const data = recapExportSnapshot({ ...raw, simple, userMessages: simple ? 19 : 20,
    topCharacters: Array.from({ length: n }, (_, i) => ({ characterId: i, name: ['송다연', '유서아', '김소윤'][i], profileImage: null })),
    firstCharacter: n ? { characterId: 1, name: '김소윤', profileImage: null } : null }, privateName, true)
  const labels = recapImageLabels(data, tFor(copy), lang)
  assert(!JSON.stringify(labels).includes(privateName))
  let layout = layoutRecapImage(ctx, data, labels)
  if (!layout.fits) layout = layoutRecapImage(ctx, data, labels, true)
  assert(layout.fits, `${lang}/${n}/${simple}: ${layout.bottom}`)
  assert.equal(layout.items.filter((x) => x.kind === 'avatar').length, simple ? 0 : n)
  if (simple) assert(!layout.items.some((x) => x.lines?.includes(labels.messagesValue)))
  for (const item of layout.items.filter((x) => x.kind === 'text')) {
    ctx.font = `${item.weight} ${item.size}px sans-serif`
    for (const line of item.lines) assert(ctx.measureText(line).width <= item.width + 1)
  }
  cases++
}
ctx.font = '400 32px sans-serif'
assert.deepEqual(wrapRecapText(ctx, 'A\nB', 900), ['A', 'B'])

const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
function hookRuntime() {
  const slots = [], pending = []; let cursor = 0, dirty = false, run
  const changed = (a, b) => !a || b.some((v, i) => !Object.is(v, a[i]))
  const useState = (initial) => {
    const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
    return [slots[index].value, (value) => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; dirty = true }]
  }
  const useEffect = (callback, deps) => {
    const index = cursor++
    if (changed(slots[index]?.deps, deps)) pending.push(() => { slots[index]?.cleanup?.(); slots[index] = { deps, cleanup: callback() } })
  }
  return { useState, useEffect,
    setRun(fn) { run = fn },
    render() { let value; do { cursor = 0; dirty = false; value = run(); pending.splice(0).forEach((fn) => fn()) } while (dirty); return value },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()) },
  }
}

// Execute the actual page controller through its JSX return boundary.
const page = (await read('src/pages/user/YearRecap.jsx')).split('export default function YearRecap() {')[1].split('  return <article')[0]
const h = hookRuntime(), requests = []
let account = { token: null, user: null }
const store = (selector) => selector(account); store.getState = () => account
const Page = Function('useEffect', 'useState', 'useNavigate', 'useTranslation', 'useStore', 'api', 'useBackHandler', 'normalizeRecap', 'RECAP_YEAR',
  `return function(){${page}\nreturn {current,showPreview,requestKey,setSharing}}`)(h.useEffect, h.useState, () => () => {}, () => ({ t: () => '', i18n: { language: 'ko' } }), store,
  { get: (path) => { assert.equal(path, '/recap/2026'); return new Promise((resolve, reject) => requests.push({ resolve, reject })) } }, () => {}, normalizeRecap, RECAP_YEAR)
h.setRun(Page); assert.equal(h.render().current, null); assert.equal(requests.length, 0)
account = { token: 'A', user: null }; h.render(); assert.equal(requests.length, 0)
account = { token: 'A', user: { id: 1 } }; h.render(); assert.equal(requests.length, 1)
account = { token: 'B', user: { id: 2 } }; assert.equal(h.render().current, null)
requests.shift().resolve(raw); await tick(); assert.equal(h.render().current, null)
requests.shift().reject(Error('offline')); await tick(); assert.equal(h.render().current.error, true)
account = { token: 'C', user: { id: 3 } }; h.render()
requests.shift().resolve({ ...raw, userMessages: 19, simple: true }); await tick(); assert.equal(h.render().current.data.simple, true)
account = { token: null, user: null }; assert.equal(h.render().current, null); h.unmount()

// Run the actual banner gate with dev/prod constants. Fake clock proves both
// boundaries refresh while mounted, and production ignores the query flag.
const bannerPrefix = (await read('src/components/recap/YearRecapBanner.jsx')).split('export default function YearRecapBanner() {')[1].split('  return <Link')[0]
for (const dev of [false, true]) {
  const b = hookRuntime(), timers = new Map(), win = new EventTarget(), doc = new EventTarget()
  let clock = RECAP_BANNER_WINDOW.start - 100, timerId = 0, search = '?recapPreview=1'
  const Banner = Function('useState', 'useEffect', 'useTranslation', 'useLocation', 'Date', 'setTimeout', 'clearTimeout', 'window', 'document', 'RECAP_BANNER_WINDOW', 'isRecapBannerOpen',
    `return function(){${bannerPrefix.replace('import.meta.env.DEV', String(dev))}\nreturn true}`)(b.useState, b.useEffect, () => ({t:()=>''}), () => ({search}),
    {now:()=>clock}, (fn, delay) => { assert(delay > 0 && delay <= 2147483647); timers.set(++timerId, fn); return timerId }, (id) => timers.delete(id), win, doc, RECAP_BANNER_WINDOW, isRecapBannerOpen)
  b.setRun(Banner); assert.equal(b.render(), dev ? true : null)
  clock = RECAP_BANNER_WINDOW.start; [...timers.values()].forEach((fn) => fn()); assert.equal(b.render(), true)
  search = ''; clock = RECAP_BANNER_WINDOW.endExclusive; [...timers.values()].forEach((fn) => fn()); assert.equal(b.render(), null)
  b.unmount(); assert.equal(timers.size, 0)
}

// Execute preview generation: nickname removed by default, pending/old output
// is hidden immediately after toggling or changing accounts, URLs are revoked.
const preview = (await read('src/components/recap/RecapSharePreview.jsx')).split('export default function RecapSharePreview({ data, nickname, accountKey }) {')[1].split('  return <section')[0]
const p = hookRuntime(), images = [], revoked = []
let props = { data: normalizeRecap(raw), nickname: privateName, accountKey: 'A' }
const language = { language: 'ko', getFixedT: () => tFor(locales[0][1]) }
const Preview = Function('useEffect', 'useState', 'useTranslation', 'recapExportSnapshot', 'recapImageLabels', 'createRecapImage', 'URL', 'Capacitor',
  `return function({data,nickname,accountKey}){${preview}\nreturn {current,setHideNickname}}`)(p.useEffect, p.useState, () => ({ t: () => '', i18n: language }), recapExportSnapshot, recapImageLabels,
  (data, labels, options) => new Promise((resolve, reject) => images.push({ data, labels, options, resolve, reject })),
  { createObjectURL: () => 'blob:private-card', revokeObjectURL: (url) => revoked.push(url) }, { isNativePlatform: () => false })
p.setRun(() => Preview(props)); p.render(); assert(!('nickname' in images[0].data))
images[0].resolve(new Blob()); await tick(); assert.equal(p.render().current.url, 'blob:private-card')
p.render().setHideNickname(false); assert.equal(p.render().current, null); assert.equal(images[1].data.nickname, privateName)
props = { ...props, accountKey: 'B' }; assert.equal(p.render().current, null); assert(images[1].options.signal.aborted)
images[1].resolve(new Blob()); await tick(); assert.equal(p.render().current, null)
p.unmount(); assert(revoked.includes('blob:private-card'))

// Optional/CORS-failed profile images fall back; cancellation remains fatal.
let instance
globalThis.Image = class { constructor() { instance = this } set src(value) { this.url = value } decode() { return Promise.resolve() } }
const success = loadRecapImage('https://example.com/sfw.webp'); const loaded = instance
instance.onload(); assert.equal(await success, loaded); assert.equal(loaded.onload, null); assert.equal(loaded.onerror, null)
const decodeFail = loadRecapImage('https://example.com/invalid.webp'); instance.decode = () => Promise.reject(Error('DECODE_FAILED'))
instance.onload(); await assert.rejects(decodeFail, /DECODE_FAILED/)
const failed = loadRecapImage('https://example.com/no-cors.webp', { optional: true }); instance.onerror(); assert.equal(await failed, null)
const controller = new AbortController(); const aborted = loadRecapImage('https://example.com/slow.webp', { optional: true, signal: controller.signal }); controller.abort()
await assert.rejects(aborted, { name: 'AbortError' })
delete globalThis.Image
console.log(`PASS recap: ${cases} layout plans, 19/20/null/zero semantics, KST, privacy, actual page/preview account races, URL cleanup, CORS/abort handling, locale parity`)
