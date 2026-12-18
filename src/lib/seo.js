// 검색·링크 미리보기용 메타 값의 단일 출처.
// 브라우저(Helmet)와 Vercel 함수(api/)가 같이 쓰므로 import 없는 순수 모듈로 둔다.

export const SITE_ORIGIN = 'https://persona-liard.vercel.app'
export const SITE_NAME = 'Pesona'
export const DEFAULT_TITLE = 'Pesona - AI 캐릭터 채팅 플랫폼'
export const DEFAULT_DESCRIPTION =
  '감정 표현이 가능한 AI 캐릭터와 실시간으로 대화하세요. 다양한 장르의 독창적인 캐릭터를 만나보세요.'
export const DEFAULT_IMAGE = `${SITE_ORIGIN}/login_bg.jpg`

export function characterUrl(id) {
  return `${SITE_ORIGIN}/characters/${id}`
}

// character: 공개 API(GET /characters/:id)의 name·description(한 줄 소개)·concept(대표 대사)·profileImage.
export function characterMeta(character) {
  const name = (character?.name || '').trim()
  const tagline = (character?.description || '').trim()
  const quote = (character?.concept || '').trim()

  const title = tagline ? `${name} - ${tagline} | ${SITE_NAME}` : `${name} | ${SITE_NAME}`
  const description = [
    [tagline, name].filter(Boolean).join(' '),
    quote ? `“${quote}”` : '',
  ].filter(Boolean).join(' — ')

  const image = /^https?:\/\//.test(character?.profileImage || '') ? character.profileImage : DEFAULT_IMAGE

  return { title, description, image, url: characterUrl(character?.id), name, tagline, quote }
}
