import { RECAP_ASSET_PATH, recapFormatters } from './yearRecap.js'

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
const INK = '#F5F5F7'
const MUTED = '#BDB9CA'
const ACCENT = '#C4B5FD'
const WIDTH = 1080
const HEIGHT = 1350
const PADDING = 54

function setFont(ctx, size, weight) { ctx.font = `${weight} ${size}px ${FONT}` }

// Grapheme boundaries keep emoji, combining marks and Japanese/Korean names intact.
export function wrapRecapText(ctx, value, maxWidth) {
  const text = String(value)
  const segments = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((part) => part.segment)
    : Array.from(text)
  const lines = []
  let line = ''
  for (const unit of segments) {
    if (unit === '\n') { lines.push(line); line = ''; continue }
    if (line && ctx.measureText(line + unit).width > maxWidth) { lines.push(line.trimEnd()); line = unit.trimStart() }
    else line += unit
  }
  lines.push(line)
  return lines
}

export function recapImageLabels(data, t, language) {
  const f = recapFormatters(language)
  return {
    brand: t('recap.exportBrand', { year: data.year }), title: t('recap.title'),
    intro: data.nickname ? t('recap.shareIntro', { nickname: data.nickname }) : t('recap.hiddenIntro'),
    days: t('recap.shareDays'), messages: t('recap.messagesLabel'),
    daysValue: data.daysTogether === null ? t('recap.noRecord') : t('recap.shareDaysValue', { value: f.number(data.daysTogether) }),
    messagesValue: t('recap.shareMessagesValue', { value: f.number(data.userMessages) }),
    top: t('recap.shareTop'), ranks: data.topCharacters.map((_, i) => t('recap.rank', { value: i + 1 })),
    affinity: t('recap.shareAffinity'), affinityValue: data.affinityMaxCount === null ? t('recap.noRecord') : t('recap.shareAffinityValue', { value: f.number(data.affinityMaxCount) }),
    peak: t('recap.sharePeak'), peakValue: data.peakHourKst === null ? t('recap.noRecord') : f.hour(data.peakHourKst),
    first: t('recap.firstLabel'), publicOnly: t('recap.publicOnly'),
    date: t('recap.asOf', { date: f.date(data.asOfDate) }),
    simpleTitle: t('recap.simpleTitle'), simpleIntro: t('recap.simpleIntro'), simpleOutro: t('recap.simpleOutro'),
  }
}

// A separate export layout, not a screenshot of the scrollable letter. Text is
// measured before drawing; if even the compact layout cannot fit, no PNG is made.
export function layoutRecapImage(ctx, data, labels, compact = false) {
  const items = []
  const gap = compact ? 16 : 32
  const text = (value, x, y, size, lineHeight, width = WIDTH - PADDING * 2, color = INK, weight = 400, align = 'left') => {
    setFont(ctx, size, weight)
    const lines = wrapRecapText(ctx, value, width)
    items.push({ kind: 'text', lines, x, y, size, lineHeight, width, color, weight, align })
    return y + lines.length * lineHeight
  }
  const rule = (y) => items.push({ kind: 'rule', y })
  text(labels.brand, PADDING, 54, 32, 42, undefined, ACCENT, 600)
  let y = text(data.simple ? labels.simpleTitle : labels.title, PADDING, 126, 72, 86, undefined, INK, 700) + 24
  y = Math.max(y, 238)
  y = text(labels.intro, PADDING, y, 36, 44) + (compact ? 16 : 24)
  if (data.simple) {
    y = text(labels.simpleIntro, PADDING, Math.max(y, 440), 40, 60) + 48
    y = text(labels.simpleOutro, PADDING, y, 36, 52)
  } else {
    y = Math.max(y, compact ? 320 : 350)
    const columnWidth = (WIDTH - PADDING * 2 - 60) / 2
    const right = PADDING + columnWidth + 60
    const metrics = (leftLabel, leftValue, rightLabel, rightValue, valueSize) => {
      const labelEnd = Math.max(text(leftLabel, PADDING, y, 32, 42, columnWidth, MUTED), text(rightLabel, right, y, 32, 42, columnWidth, MUTED))
      return Math.max(text(leftValue, PADDING, labelEnd + 12, valueSize, valueSize + 12, columnWidth, INK, 700), text(rightValue, right, labelEnd + 12, valueSize, valueSize + 12, columnWidth, INK, 700))
    }
    y = metrics(labels.days, labels.daysValue, labels.messages, labels.messagesValue, 64) + gap
    if (data.topCharacters.length) {
      rule(y); y += gap
      y = text(labels.top, PADDING, y, 40, 48, undefined, INK, 700) + gap
      const cell = (WIDTH - PADDING * 2) / data.topCharacters.length
      const vertical = compact || data.topCharacters.some((c) => {
        setFont(ctx, 36, 600)
        return wrapRecapText(ctx, c.name, cell - 24).length > 2
      })
      if (vertical) {
        for (let i = 0; i < data.topCharacters.length; i++) {
          const c = data.topCharacters[i]
          items.push({ kind: 'avatar', character: c, x: PADDING, y, size: 80 })
          const end = text(c.name, PADDING + 108, y, 32, 42, WIDTH - PADDING * 2 - 220, INK, 600)
          text(labels.ranks[i], WIDTH - PADDING - 100, y, 28, 40, 100, ACCENT)
          y = Math.max(y + 80, end) + 12
        }
      } else {
        const avatarY = y + 20
        let bottom = y
        data.topCharacters.forEach((c, i) => {
          const center = PADDING + cell * (i + 0.5)
          items.push({ kind: 'avatar', character: c, x: center - 72, y: avatarY, size: 144 })
          const end = text(c.name, center, avatarY + 172, 36, 48, cell - 24, INK, 600, 'center')
          bottom = Math.max(bottom, end)
        })
        data.topCharacters.forEach((_, i) => text(labels.ranks[i], PADDING + cell * (i + 0.5), bottom + 12, 28, 40, cell - 24, MUTED, 400, 'center'))
        y = bottom + 52
      }
      y = text(labels.publicOnly, PADDING, y + 12, 24, 32, undefined, MUTED) + gap
    }
    rule(y); y += gap
    y = metrics(labels.affinity, labels.affinityValue, labels.peak, labels.peakValue, 48) + gap
    if (data.firstCharacter) {
      y = Math.max(text(labels.first, PADDING, y, 32, 42, 570, MUTED),
        text(data.firstCharacter.name, WIDTH - PADDING, y, 36, 48, 360, INK, 600, 'right')) + gap
    }
  }
  y = text(labels.date, PADDING, y + 16, 28, 36, undefined, MUTED)
  return { items, bottom: y, fits: y <= HEIGHT - 36 }
}

export function loadRecapImage(url, { signal, optional = false } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    let done = false
    const finish = (error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      img.onload = img.onerror = null
      if (error && (!optional || error.name === 'AbortError')) reject(error)
      else resolve(error ? null : img)
    }
    const abort = () => finish(new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => finish(new Error('IMAGE_TIMEOUT')), 10000)
    if (signal?.aborted) { abort(); return }
    signal?.addEventListener('abort', abort, { once: true })
    img.crossOrigin = 'anonymous'
    img.onload = () => img.decode().then(() => finish(), (error) => finish(error))
    img.onerror = () => finish(new Error('IMAGE_LOAD_FAILED'))
    img.src = url
  })
}

export async function createRecapImage(data, labels, { signal } = {}) {
  await document.fonts?.ready
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH; canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE')
  let layout = layoutRecapImage(ctx, data, labels)
  if (!layout.fits) layout = layoutRecapImage(ctx, data, labels, true)
  if (!layout.fits) throw new Error('CARD_CONTENT_TOO_LONG')
  const [background, ...avatars] = await Promise.all([
    loadRecapImage(`${RECAP_ASSET_PATH}year-recap-letter-share@2x.webp`, { signal }),
    ...data.topCharacters.map((c) => c.profileImage ? loadRecapImage(c.profileImage, { signal, optional: true }) : null),
  ])
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  ctx.drawImage(background, 0, 0, WIDTH, HEIGHT)
  ctx.fillStyle = 'rgba(3,7,18,.44)'; ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const fade = ctx.createLinearGradient(0, 350, 0, HEIGHT)
  fade.addColorStop(0, 'rgba(3,7,18,0)'); fade.addColorStop(1, '#030712')
  ctx.fillStyle = fade; ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.textBaseline = 'top'
  for (const item of layout.items) {
    if (item.kind === 'rule') {
      ctx.strokeStyle = '#333441'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(PADDING, item.y); ctx.lineTo(WIDTH - PADDING, item.y); ctx.stroke()
    } else if (item.kind === 'text') {
      setFont(ctx, item.size, item.weight); ctx.fillStyle = item.color; ctx.textAlign = item.align
      item.lines.forEach((line, index) => ctx.fillText(line, item.x, item.y + index * item.lineHeight))
    } else {
      const image = avatars[data.topCharacters.indexOf(item.character)]
      const { x, y, size } = item
      ctx.save(); ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); ctx.clip()
      ctx.fillStyle = '#1F2937'; ctx.fillRect(x, y, size, size)
      if (image) {
        const s = Math.max(size / image.naturalWidth, size / image.naturalHeight)
        ctx.drawImage(image, x + (size - image.naturalWidth * s) / 2, y, image.naturalWidth * s, image.naturalHeight * s)
      } else {
        setFont(ctx, 32, 600); ctx.fillStyle = MUTED; ctx.textAlign = 'center'
        ctx.fillText(Array.from(item.character.name)[0] || '?', x + size / 2, y + size / 2 - 20)
      }
      ctx.restore()
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (signal?.aborted) reject(new DOMException('Aborted', 'AbortError'))
    else if (blob) resolve(blob)
    else reject(new Error('PNG_FAILED'))
  }, 'image/png'))
}
