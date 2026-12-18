import { useEffect } from 'react'
import { DEFAULT_DESCRIPTION, DEFAULT_IMAGE, DEFAULT_TITLE } from '../lib/seo'

// 페이지별 설명·og·canonical 태그를 "하나만 두고 값만 바꾸는" 컴포넌트.
//
// react-helmet-async v3 는 React 19 의 태그 끌어올리기를 그대로 써서, 같은 메타 태그를
// 덮어쓰지 않고 head 에 계속 추가한다. index.html 에 기본 태그가 이미 있으므로 Helmet 으로
// 설명·og 를 넣으면 같은 태그가 둘씩 생긴다. 그래서 이 태그들은 직접 찾아서 값을 바꾼다.
// (<title> 은 Helmet 이 정상 처리하므로 각 페이지의 Helmet 에 그대로 둔다.)

function upsert(selector, tagName, attrs, valueAttr, value) {
  let el = document.head.querySelector(selector)
  if (value == null || value === '') {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement(tagName)
    for (const [key, attrValue] of Object.entries(attrs)) el.setAttribute(key, attrValue)
    document.head.appendChild(el)
  }
  el.setAttribute(valueAttr, value)
}

function apply({ title, description, image, type, url }) {
  upsert('meta[name="description"]', 'meta', { name: 'description' }, 'content', description)
  upsert('meta[property="og:type"]', 'meta', { property: 'og:type' }, 'content', type)
  upsert('meta[property="og:title"]', 'meta', { property: 'og:title' }, 'content', title)
  upsert('meta[property="og:description"]', 'meta', { property: 'og:description' }, 'content', description)
  upsert('meta[property="og:image"]', 'meta', { property: 'og:image' }, 'content', image)
  // 주소가 없는 페이지는 og:url·canonical 을 아예 두지 않는다 (엉뚱한 주소를 대표로 지정하지 않게).
  upsert('meta[property="og:url"]', 'meta', { property: 'og:url' }, 'content', url)
  upsert('link[rel="canonical"]', 'link', { rel: 'canonical' }, 'href', url)
}

// index.html 의 기본값과 같아야 한다.
const DEFAULTS = {
  title: DEFAULT_TITLE,
  description: DEFAULT_DESCRIPTION,
  image: DEFAULT_IMAGE,
  type: 'website',
  url: null,
}

export default function PageMeta({ title, description, image = DEFAULT_IMAGE, type = 'website', url = null }) {
  useEffect(() => {
    apply({ title, description, image, type, url })
    // 떠날 때 기본값으로 되돌린다 — 다음 페이지가 이 컴포넌트를 쓰지 않아도 앞 페이지 값이 남지 않게.
    return () => apply(DEFAULTS)
  }, [title, description, image, type, url])
  return null
}
