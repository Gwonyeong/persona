// 캐릭터 답변을 사람이 쓰는 속도로 보여준다. 서버는 1초 안팎에 답변 전체를 보내므로, 받은 글을 모아 두고 천천히 꺼낸다.
// 순서: (버블 사이 간격, 캐릭터 버블이면 그동안 "..." 표시) → 글자 전개 → 다음 버블.

// "보통" 속도의 기준값. 유저가 고른 배속(lib/replySpeed.js)은 speed 로 받는다.
export const PACE = {
  charsPerSec: 30, // 한글·일본어
  latinCharsPerSec: 60, // 영어는 글자 수가 많아 두 배
  maxBubbleSec: 3.2, // 긴 버블은 이 시간 안에 끝나도록 빨라진다
  characterGapMs: 600, // 캐릭터 버블 앞 "..." 시간
  gapPerCharMs: 8, // 긴 말일수록 조금 더 뜸을 들인다
  maxExtraGapMs: 450,
  narrationGapMs: 400, // 나레이션 앞은 "..." 없이 잠깐만 쉰다
}
const TICK_MS = 33

const speedOf = (text) => (/[가-힣ぁ-んァ-ヶ一-龯]/.test(text) ? PACE.charsPerSec : PACE.latinCharsPerSec)
const gapOf = ({ role, text }) => (role === 'CHARACTER'
  ? PACE.characterGapMs + Math.min(PACE.maxExtraGapMs, text.length * PACE.gapPerCharMs)
  : PACE.narrationGapMs)

// 《…》 도중에 끊긴 글은 닫아서 준다. 안 그러면 행동 묘사가 닫힐 때까지 대사처럼 보인다.
function partialText(chars, count) {
  const s = chars.slice(0, count).join('')
  const open = s.lastIndexOf('《')
  if (open <= s.lastIndexOf('》')) return s
  return open === s.length - 1 ? s.slice(0, -1) : `${s}》`
}

/**
 * @param speed  보통(1) 대비 배속. Infinity 면 기다리지 않고 받은 만큼 바로 보여준다.
 * @param onShow({ idx, role, content, complete })  버블 내용 갱신
 * @param onTyping(boolean)                          "..." 표시 켜고 끄기
 * @param onCharacterStart(n)                        n번째(0부터) 캐릭터 버블이 나오기 시작함 — 음성을 맞추는 데 쓴다
 */
export function createReplyPacer({ speed = 1, onShow, onTyping, onCharacterStart }) {
  const bubbles = []
  let cur = 0
  let shown = 0 // 현재 버블에서 보여준 글자 수 (소수)
  let phase = 'idle' // idle | gap | typing
  let gapUntil = 0
  let lastTick = 0
  let characters = 0
  let heldPrev = null // 나레이션 앞 짧은 쉼 동안 "진행 중"으로 남겨 둔 직전 버블
  let onEnd = null
  let timer = null
  let cancelled = false

  const stop = () => { clearInterval(timer); timer = null }
  const releasePrev = () => { if (heldPrev) { onShow(heldPrev); heldPrev = null } }

  const start = (b) => {
    phase = 'typing'
    shown = b.text.startsWith('《') ? 2 : 1 // 첫 글자는 "..."이 사라지는 순간 같이 나온다
    onTyping(false)
    releasePrev()
    if (b.role === 'CHARACTER') onCharacterStart?.(characters++)
  }

  const step = (now, instant) => {
    for (;;) {
      const b = bubbles[cur]
      if (!b) {
        if (!onEnd) return
        const end = onEnd
        stop()
        onEnd = null
        onTyping(false)
        releasePrev()
        end()
        return
      }
      if (!b.complete && (!b.text || b.text === '《')) return // 보여줄 글자가 아직 없다
      if (phase === 'idle') {
        phase = 'gap'
        // 첫 버블은 전송 직후부터 이미 "..."가 떠 있으므로 더 기다리지 않는다.
        gapUntil = cur === 0 ? now : now + gapOf(b) / speed
        if (cur > 0) onTyping(b.role === 'CHARACTER')
      }
      let first = false
      if (phase === 'gap') {
        if (now < gapUntil && !instant) return
        start(b)
        first = true
      }
      const chars = Array.from(b.text)
      const rate = Math.max(speedOf(b.text), chars.length / PACE.maxBubbleSec) * speed
      const before = Math.floor(shown)
      shown = instant ? chars.length : Math.min(chars.length, shown + (rate * (now - lastTick)) / 1000)
      const count = Math.floor(shown)
      if (b.complete && count >= chars.length) {
        const last = { idx: cur, role: b.role, content: b.text, complete: true }
        cur += 1
        phase = 'idle'
        if (!instant && bubbles[cur]?.role === 'NARRATION') {
          onShow({ ...last, complete: false })
          heldPrev = last
        } else onShow(last)
        continue
      }
      const content = partialText(chars, count)
      if ((first || count !== before) && content) onShow({ idx: cur, role: b.role, content, complete: false })
      return
    }
  }

  const tick = () => {
    const now = Date.now()
    // 화면을 보고 있지 않으면 기다리지 않고 바로 다 보여준다 (백그라운드 타이머는 1초에 한 번으로 느려진다).
    step(now, speed === Infinity || (typeof document !== 'undefined' && document.hidden))
    lastTick = now
  }
  const run = () => {
    if (timer || cancelled) return
    lastTick = Date.now()
    timer = setInterval(tick, TICK_MS)
  }

  return {
    push({ idx, role, content, complete }) {
      bubbles[idx] = { role, text: content || '', complete: !!complete }
      run()
    },
    /** 최종 답변이 도착했다. 남은 글을 마저 보여준 뒤 end 를 부른다. */
    finish(messages, end) {
      bubbles.length = messages.length
      messages.forEach((m, i) => { bubbles[i] = { role: m.role, text: m.content || '', complete: true } })
      onEnd = end
      run()
    },
    cancel() { cancelled = true; stop(); onEnd = null },
  }
}
