import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const code = await source('src/lib/xmasBundleBanner.js')
const banner = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
let image, ready, failed
globalThis.Image = class { constructor() { image = this; this.decode = async () => {} } }
const run = () => { ready = 0; failed = 0; return banner.preloadXmasBundleBanner(banner.XMAS_BUNDLE_BANNER_URL, () => { ready += 1 }, () => { failed += 1 }) }
run(); assert.equal(image.src, banner.XMAS_BUNDLE_BANNER_URL); assert.equal(ready, 0)
let finishDecode
image.decode = () => new Promise((resolve) => { finishDecode = resolve })
const loading = image.onload(); assert.equal(ready, 0); finishDecode(); await loading; assert.equal(ready, 1)
run(); image.decode = async () => { throw Error('bad WebP') }; await image.onload(); assert.equal(failed, 1); assert.equal(ready, 0)
run(); image.onerror(); assert.equal(failed, 1)
const cancel = run(); image.decode = () => new Promise((resolve) => { finishDecode = resolve })
const stale = image.onload(); cancel(); finishDecode(); await stale
assert.equal(ready, 0); assert.equal(failed, 0); assert.equal(image.onload, null)
const cardCode = (await source('src/components/XmasBundleCard.jsx')).split('export default function XmasBundleCard')[1]
function state(value, url = banner.XMAS_BUNDLE_BANNER_URL) {
  const Card = Function('useTranslation', 'useState', 'useEffect', `return function XmasBundleCard${cardCode.slice(0, cardCode.indexOf('\n  return ('))}\nreturn artworkReady\n}`)(() => ({ t: (key) => key }), () => [value, () => {}], () => {})
  return Card({ native: true, bundle: { visible: true }, bannerUrl: url })
}
assert.equal(state(null), false)
assert.equal(state({ url: banner.XMAS_BUNDLE_BANNER_URL, status: 'error' }), false)
assert.equal(state({ url: 'old-url', status: 'ready' }), false)
assert.equal(state({ url: banner.XMAS_BUNDLE_BANNER_URL, status: 'ready' }), true)
assert.equal(state(null, null), false)
for (const path of ['src/pages/user/MaskShop.jsx', 'src/components/MaskChargeModal.jsx']) {
  assert.match(await source(path), /bannerUrl=\{XMAS_BUNDLE_BANNER_URL\}/)
}
const bytes = await readFile(new URL('../public/images/christmas-2026/xmas-bundle-banner.webp', import.meta.url))
assert.equal(createHash('sha256').update(bytes).digest('hex'), '5c6f5b0635117f88f4b6edc074036e40a3dc0742cd446a2784e65ca231708da9')
console.log('PASS banner loading/decode/failure/cancellation, compact state gates, both entry points, exact approved asset hash')
