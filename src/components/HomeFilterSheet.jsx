import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import LayoutPortal from './LayoutPortal'
import HomeIcon from './HomeIcon'
import useBackHandler from '../hooks/useBackHandler'
import { filterByFacets } from '../lib/homeDiscovery'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

// 나이대·성격·스타일 상세 필터. 고르는 동안은 초안이고 '보기'를 눌러야 홈에 적용된다.
// characters 는 지금 고른 컨셉 안의 캐릭터 — 버튼의 인원수가 실제 결과와 같도록.
export default function HomeFilterSheet({ facets, characters, selected, onApply, onClose }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(selected)
  useBackHandler(true, onClose)
  const count = filterByFacets(characters, draft).length
  const toggle = (value) => setDraft((tags) => tags.includes(value) ? tags.filter((tag) => tag !== value) : [...tags, value])

  return (
    <LayoutPortal>
      <div className="home-filter-overlay" onClick={onClose}>
        <div className="home-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="home-filter-title"
          onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
          <div className="home-filter-head">
            <h2 id="home-filter-title">{t('filter.title')}</h2>
            <button type="button" autoFocus style={NO_TAP} className="home-icon-button" aria-label={t('common.close')} onClick={onClose}><HomeIcon name="close" /></button>
          </div>
          <div className="home-filter-body">
            {facets.map((facet) => (
              <div key={facet.key} role="group" aria-labelledby={`home-filter-${facet.key}`}>
                <h3 id={`home-filter-${facet.key}`}>{facet.label}</h3>
                <div className="home-filter-options">
                  {facet.options.map((option) => (
                    <button key={option.value} type="button" style={NO_TAP} aria-pressed={draft.includes(option.value)} onClick={() => toggle(option.value)}><span>{option.label}</span></button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="home-filter-foot">
            <button type="button" style={NO_TAP} disabled={!draft.length} onClick={() => setDraft([])}>{t('filter.reset')}</button>
            <button type="button" style={NO_TAP} className="is-primary" disabled={!count} onClick={() => { onApply(draft); onClose() }}>
              {count ? t('filter.showCount', { count }) : t('filter.noMatch')}
            </button>
          </div>
        </div>
      </div>
    </LayoutPortal>
  )
}
