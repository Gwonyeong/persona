// "민준이(가)"처럼 두 조사를 함께 적은 한국어 문구에서 앞 글자에 맞는 하나만 남긴다.
// 번역 파일에는 "{{name}}이(가)"로 적어 두면 i18n.js 가 이름을 채운 뒤 이 함수를 거친다.
// 받침 규칙은 서버 src/lib/userLiteral.js 의 hasBatchim 과 같다.
const PAIRS = {
  '이(가)': ['이', '가'], '가(이)': ['이', '가'],
  '은(는)': ['은', '는'], '는(은)': ['은', '는'],
  '을(를)': ['을', '를'], '를(을)': ['을', '를'],
  '과(와)': ['과', '와'], '와(과)': ['과', '와'],
  '아(야)': ['아', '야'], '(이)랑': ['이랑', '랑'],
  '(이)라': ['이라', '라'], '(으)로': ['으로', '로'],
}
// 앞 글자와 조사 사이의 따옴표·태그·이모지는 건너뛰고 판단한다.
const JOSA_RE = new RegExp(
  `([가-힣A-Za-z0-9])((?:<[^>]*>|[^가-힣A-Za-z0-9<\\n]){0,8}?)(${Object.keys(PAIRS).map((k) => k.replace(/[()]/g, '\\$&')).join('|')})`, 'g')

function pick(ch, pair) {
  const code = ch.charCodeAt(0)
  let batchim
  let rieul = false
  if (code >= 0xac00 && code <= 0xd7a3) {
    batchim = (code - 0xac00) % 28 !== 0
    rieul = (code - 0xac00) % 28 === 8
  } else if (/[0-9]/.test(ch)) {
    batchim = /[013678]/.test(ch)
    rieul = /[178]/.test(ch)
  } else {
    batchim = !/[aeiouy]/i.test(ch)
    rieul = /l/i.test(ch)
  }
  if (pair[0] === '으로' && rieul) return pair[1]
  return batchim ? pair[0] : pair[1]
}

export function resolveJosa(text) {
  if (typeof text !== 'string' || !text.includes('(')) return text
  return text.replace(JOSA_RE, (_, ch, gap, josa) => ch + gap + pick(ch, PAIRS[josa]))
}

// 이름과 문장을 따로 그리는 화면용 — word 뒤에 올 text 의 조사만 골라 text 를 돌려준다.
export function josaAfter(word, text) {
  const w = word || ''
  return resolveJosa(w + text).slice(w.length)
}
