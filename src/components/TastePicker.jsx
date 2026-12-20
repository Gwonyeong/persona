import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useTagCategories } from '../lib/useTagCategories'
import { conceptCovers, recommendByTaste, MAX_FAVORITE_CONCEPTS } from '../lib/tasteRecommend'
import { resizedImageUrl } from '../lib/imageUrl'
import './TastePicker.css'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

// 가입 직후 취향 선택 → 추천 결과. 환영 창(WelcomeMaskSheet) 다음 단계로 열린다.
// onSave(tags): 고른 취향 저장 / onSkip: 고르지 않고 닫기 / onClose: 결과 화면 닫기
export default function TastePicker({ onSave, onSkip, onClose }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const categories = useTagCategories()
  const [characters, setCharacters] = useState(null)
  const [selected, setSelected] = useState([])
  const [results, setResults] = useState(null)

  useEffect(() => {
    let cancelled = false
    api.get('/characters').then(({ characters: items }) => { if (!cancelled) setCharacters(items || []) })
      // 목록을 못 받으면 고를 것이 없으므로 가입 흐름을 막지 않고 넘어간다
      .catch(() => { if (!cancelled) onSkip() })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language])

  const concepts = useMemo(() => conceptCovers(characters || [], categories.find((category) => category.key === 'concept')?.options || []), [characters, categories])
  const body = useMemo(() => {
    const category = categories.find((item) => item.key === 'body')
    const options = category?.options.filter((option) => characters?.some((character) => character.tags?.includes(option.value))) || []
    return options.length ? { label: category.label, options } : null
  }, [characters, categories])
  const pickedConcepts = selected.filter((tag) => tag.startsWith('concept:'))
  const full = pickedConcepts.length >= MAX_FAVORITE_CONCEPTS
  const toggle = (tag) => setSelected((tags) => tags.includes(tag) ? tags.filter((value) => value !== tag) : [...tags, tag])

  const submit = () => {
    window.gtag?.('event', 'taste_select', { count: selected.length })
    setResults(recommendByTaste(characters, selected, 4))
    onSave(selected)
  }
  const openCharacter = (id) => {
    window.gtag?.('event', 'taste_character_click')
    // 환영 창이 뒤로가기용으로 쌓아둔 기록을 대체한다
    navigate(`/characters/${id}`, { replace: true })
    onClose()
  }

  if (results) {
    return (
      <div className="taste-panel" role="dialog" aria-modal="true" aria-labelledby="taste-title">
        <div className="taste-head">
          <h2 id="taste-title">{t('taste.resultTitle')}</h2>
          <p>{t('taste.resultSubtitle')}</p>
        </div>
        <div className="taste-body">
          <div className="taste-results">
            {results.map((character) => (
              <button key={character.id} type="button" style={NO_TAP} onClick={() => openCharacter(character.id)}>
                <img src={resizedImageUrl(character.profileImage, 400)} alt="" draggable={false} />
                <span><b>{character.name}</b>{character.description}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="taste-foot">
          <button type="button" style={NO_TAP} className="is-primary" onClick={onClose}>{t('taste.browse')}</button>
        </div>
      </div>
    )
  }

  return (
    <div className="taste-panel" role="dialog" aria-modal="true" aria-labelledby="taste-title">
      <div className="taste-head">
        <h2 id="taste-title">{t('taste.title')}</h2>
        <p>{t('taste.subtitle', { count: MAX_FAVORITE_CONCEPTS })}</p>
      </div>
      <div className="taste-body">
        {concepts.length === 0 ? (
          <div className="taste-concepts" role="status" aria-label={t('common.loading')}>{Array.from({ length: 9 }, (_, i) => <div key={i} className="taste-placeholder" />)}</div>
        ) : (
          <div className="taste-concepts" role="group" aria-labelledby="taste-title">
            {concepts.map((option) => {
              const picked = selected.includes(option.value)
              return (
                <button key={option.value} type="button" style={NO_TAP} aria-pressed={picked} disabled={full && !picked} onClick={() => toggle(option.value)}>
                  <img src={resizedImageUrl(option.cover.profileImage, 400)} alt="" draggable={false} />
                  <span>{option.label}</span>
                  {picked && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                </button>
              )
            })}
          </div>
        )}
        {body && (
          <div role="group" aria-labelledby="taste-body-title">
            <h3 id="taste-body-title">{t('taste.bodyTitle')}</h3>
            <div className="taste-chips">
              {body.options.map((option) => (
                <button key={option.value} type="button" style={NO_TAP} aria-pressed={selected.includes(option.value)} onClick={() => toggle(option.value)}><span>{option.label}</span></button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="taste-foot">
        <button type="button" style={NO_TAP} onClick={onSkip}>{t('taste.skip')}</button>
        <button type="button" style={NO_TAP} className="is-primary" disabled={!selected.length} onClick={submit}>{t('taste.submit')}</button>
      </div>
    </div>
  )
}
