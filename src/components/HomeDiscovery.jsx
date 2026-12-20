import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useTagCategories } from '../lib/useTagCategories'
import { api } from '../lib/api'
import { goToLogin } from '../lib/auth'
import useStore from '../store/useStore'
import { buildHomeGroups, filterByFacets, homeCharacterMedia, loadHomeFilter, saveHomeFilter, HIDDEN_FACET_TAGS, HOME_FACETS, NEIGHBOR_CONCEPT } from '../lib/homeDiscovery'
import { resizedImageUrl } from '../lib/imageUrl'
import HomeIcon from './HomeIcon'
import HomeStoryGrid from './HomeStoryGrid'
import HomeOutfitGrid from './HomeOutfitGrid'
import HomeFollowFilter from './HomeFollowFilter'
import HomeFilterSheet from './HomeFilterSheet'
import HomeBannerSlider from './HomeBannerSlider'
import NewOutfitsRow from './NewOutfitsRow'
import LazyVideo from './LazyVideo'
import './HomeDiscovery.css'

function CharacterMedia({ character, reducedData, safetyMode, hero = false }) {
  const { t } = useTranslation()
  const src = homeCharacterMedia(character, reducedData, safetyMode)
  const [failedUrls, setFailedUrls] = useState([])
  const displaySrc = [src, character.profileImage].find((url) => url && !failedUrls.includes(url))
  if (!displaySrc) return <span className="home-media-empty">{t('home.discovery.noPortrait')}</span>
  if (/\.(mp4|webm)(\?|$)/i.test(displaySrc)) {
    return <LazyVideo src={displaySrc} poster={resizedImageUrl(character.profileImage, 400)} className="h-full w-full" rootMargin="40px" />
  }
  return (
    <img src={resizedImageUrl(displaySrc, hero ? 360 : 400)} alt="" draggable={false}
      loading={hero ? 'eager' : 'lazy'} decoding="async"
      onError={() => setFailedUrls((urls) => [...urls, displaySrc])} />
  )
}

function CharacterTile({ character, labels, reducedData, safetyMode }) {
  const navigate = useNavigate()
  const concept = character.tags?.find((tag) => tag.startsWith('concept:') && tag !== 'concept:other' && labels.has(tag))
  // '#금기 #금기·불륜' 처럼 컨셉과 같은 말이 겹치는 분위기 태그는 건너뛴다
  const repeated = { 'concept:forbidden': 'mood:forbidden', 'concept:married': 'mood:forbidden', 'concept:fantasy': 'mood:fantasy' }[concept]
  const mood = character.tags?.find((tag) => tag.startsWith('mood:') && tag !== repeated && labels.has(tag))
  const tags = [concept, mood].filter(Boolean)
  return (
    <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-character-tile" onClick={() => navigate(`/characters/${character.id}`)}>
      <div className="home-character-photo"><CharacterMedia character={character} reducedData={reducedData} safetyMode={safetyMode} /></div>
      <div className="home-character-caption">
        <h3>{character.name}</h3>
        <p className="home-character-premise">{character.description}</p>
        {tags.length > 0 && <p className="home-character-tags">{tags.map((tag) => <span key={tag}>#{labels.get(tag)}</span>)}</p>}
      </div>
    </button>
  )
}

// flat: 컨셉·필터로 좁힌 결과 — 접지 않고 처음부터 전부 2열로 보여준다.
function CharacterShelf({ title, characters, labels, reducedData, safetyMode, flat = false }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const expanded = flat || open
  if (!characters.length) return null
  return (
    <section className="home-character-shelf" aria-label={title}>
      <div className="home-section-heading">
        <h2>{title}</h2>
        {!flat && <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-expanded={expanded} onClick={() => setOpen(!open)}>
          {expanded ? t('common.collapse') : t('common.seeMore')}<HomeIcon name="chevron" />
        </button>}
      </div>
      <div className={expanded ? 'home-character-grid' : 'home-character-track'}>
        {characters.map((character) => <CharacterTile key={character.id} character={character} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
      </div>
    </section>
  )
}

const HOME_TABS = ['characters', 'stories', 'outfits']

export default function HomeDiscovery({ characters, search, loading, error, onRetry, reducedData, safetyMode }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [tab, setTab] = useState('characters')
  const userId = useStore((s) => s.user?.id)
  const [followFilter, setFollowFilter] = useState(null)
  const [filter, setFilter] = useState(loadHomeFilter)
  const [filterOpen, setFilterOpen] = useState(false)
  const categories = useTagCategories()
  const sectionRef = useRef(null)
  const tabRefs = useRef({})
  const labels = useMemo(() => new Map(categories.flatMap((category) => category.options.map((option) => [option.value, option.label]))), [categories])
  const groups = useMemo(() => buildHomeGroups(characters, categories.find((category) => category.key === 'concept')?.options || []), [characters, categories])
  // 실제로 가진 캐릭터가 있는 값만 고를 수 있게 한다
  const facets = useMemo(() => HOME_FACETS.map((key) => categories.find((category) => category.key === key)).filter(Boolean).map((category) => ({
    ...category,
    options: category.options.filter((option) => !HIDDEN_FACET_TAGS.has(option.value) && characters.some((character) => character.tags?.includes(option.value))),
  })).filter((category) => category.options.length), [characters, categories])
  // 저장된 값 중 지금 고를 수 있는 것만 적용 (세이프티 모드 전환 등으로 사라진 태그 무시)
  const activeFacets = useMemo(() => filter.facets.filter((tag) => facets.some((facet) => facet.options.some((option) => option.value === tag))), [filter.facets, facets])
  const activeGroup = groups.find((group) => group.id === filter.concept && group.allItems.length)
  const narrowed = !!activeGroup || activeFacets.length > 0
  const scope = activeGroup ? activeGroup.allItems : characters
  const results = useMemo(() => filterByFacets(scope, activeFacets), [scope, activeFacets])
  const visibleGroups = groups.filter((group) => group.items.length)
  const featured = groups.find((group) => group.id === NEIGHBOR_CONCEPT)?.allItems[0]
  const titleFor = (group) => group.titleKey ? t(`home.discovery.shelves.${group.titleKey}`) : group.label
  const updateFilter = (changes) => {
    const next = { ...filter, ...changes }
    setFilter(next)
    saveHomeFilter(next)
  }
  const chooseConcept = (concept) => updateFilter({ concept })

  // 상세에서 돌아오거나 배너로 컨셉을 고르면 선택된 칩이 화면 밖일 수 있다 — 칩 줄만 가로로 맞춘다
  const chipsRef = useRef(null)
  const activeId = activeGroup?.id
  useEffect(() => {
    const row = chipsRef.current
    const chip = activeId && row?.querySelector('[aria-pressed="true"]')
    if (chip) row.scrollLeft += chip.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - chip.offsetWidth) / 2
  }, [activeId])

  const selectTab = (next) => {
    setTab(next)
    sectionRef.current?.scrollIntoView({ block: 'start' })
    // 스토리 탭을 열면 "확인함" — 배지를 바로 지우고 서버에 기록. 이후 새로 공개되는 스토리만 다시 센다.
    if (next === 'stories' && token) {
      setUnstarted({ key: storyKey, count: 0 })
      api.post('/storylines/seen').catch(() => {})
    }
  }
  const handleTabKey = (event, current) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const i = HOME_TABS.indexOf(current)
    const next = event.key === 'Home' ? HOME_TABS[0]
      : event.key === 'End' ? HOME_TABS[HOME_TABS.length - 1]
      : HOME_TABS[(i + (event.key === 'ArrowRight' ? 1 : HOME_TABS.length - 1)) % HOME_TABS.length]
    selectTab(next)
    tabRefs.current[next]?.focus()
  }

  // '스토리' 탭 배지 — 스토리 탭을 마지막으로 연 뒤 새로 공개됐고 아직 시작 안 한 스토리 수(한 번도 안 열었으면 시작 안 한 전체).
  // 비로그인·0 이면 숨김, 10 이상은 9+.
  // Home 은 라우트라 스토리를 보고 돌아오면 다시 마운트되며 새로 읽는다.
  // 응답을 요청 키와 함께 저장 — SAFE 를 켠 직후 첫 렌더에 OFF 기준 숫자가 남지 않게 한다.
  const token = useStore((s) => s.token)
  const followedOnly = !!token && followFilter?.userId === userId && !!followFilter?.enabled
  const selectFollowed = (enabled) => {
    if (enabled && !token) return goToLogin(navigate)
    setFollowFilter({ userId, enabled })
  }
  const storyKey = `${token || ''}:${safetyMode ? 1 : 0}`
  const [unstarted, setUnstarted] = useState(null)
  useEffect(() => {
    if (!token) return
    let cancelled = false
    api.get(`/storylines/unstarted-count${safetyMode ? '?safe=1' : ''}`)
      .then(({ count }) => { if (!cancelled) setUnstarted({ key: storyKey, count }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [token, safetyMode, storyKey])
  const newStoryCount = token && unstarted?.key === storyKey ? unstarted.count || 0 : 0

  return (
    <div className="home-discovery" ref={sectionRef}>
      <div className="home-content-tabs" role="tablist" aria-label={t('home.discovery.browse')}>
        {HOME_TABS.map((value) => (
          <button key={value} ref={(element) => { tabRefs.current[value] = element }} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} role="tab"
            id={`home-tab-${value}`} aria-selected={tab === value} aria-controls={`home-panel-${value}`}
            tabIndex={tab === value ? 0 : -1} onKeyDown={(event) => handleTabKey(event, value)} onClick={() => selectTab(value)}
            aria-label={value === 'stories' && newStoryCount > 0 ? t('home.discovery.storiesTabAria', { count: newStoryCount }) : undefined}>
            {t(`home.discovery.tabs.${value}`)}
            {value === 'stories' && newStoryCount > 0 && <span className="home-tab-badge" aria-hidden="true">{newStoryCount > 9 ? '9+' : newStoryCount}</span>}
          </button>
        ))}
      </div>

      {tab !== 'characters' && (
        <HomeFollowFilter followedOnly={followedOnly} onChange={selectFollowed} panelId={`home-panel-${tab}`} />
      )}

      <div role="tabpanel" id="home-panel-characters" aria-labelledby="home-tab-characters" hidden={tab !== 'characters'}>
        <div className="home-filter-row">
          <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-filter-button" aria-haspopup="dialog" disabled={!facets.length}
            aria-label={activeFacets.length ? t('filter.openActive', { count: activeFacets.length }) : t('filter.title')} onClick={() => setFilterOpen(true)}>
            <span className={activeFacets.length ? 'is-active' : ''}><HomeIcon name="filter" />{activeFacets.length > 0 && <b>{activeFacets.length}</b>}</span>
          </button>
          <div ref={chipsRef} className="home-relation-filters" role="group" aria-label={t('home.discovery.relationships')}>
            <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-pressed={!activeGroup} onClick={() => chooseConcept(null)}><span>{t('home.discovery.filters.all')}</span></button>
            {groups.filter((group) => group.label && group.allItems.length > 0).map((group) => (
              <button key={group.id} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-pressed={activeGroup?.id === group.id} onClick={() => chooseConcept(group.id)}><span>{group.label}</span></button>
            ))}
          </div>
        </div>
        {filterOpen && <HomeFilterSheet facets={facets} characters={scope} selected={activeFacets} onApply={(tags) => updateFilter({ facets: tags })} onClose={() => setFilterOpen(false)} />}

        {search && !loading && !error && <p className="home-search-summary" role="status">{t('home.discovery.searchResults', { query: search, count: results.length })}</p>}

        {loading ? (
          <div className="home-loading" role="status"><span>{t('home.discovery.loading')}</span><div className="home-loading-tiles" aria-hidden="true"><div /><div /><div /></div></div>
        ) : error ? (
          <div className="home-discovery-empty" role="alert"><p>{t('home.discovery.loadError')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={onRetry}>{t('home.discovery.retry')}</button></div>
        ) : characters.length === 0 ? (
          <div className="home-discovery-empty"><p>{t(search ? 'home.discovery.noResults' : 'home.emptyCharacters')}</p></div>
        ) : (
          <div id="home-character-shelves">
            {!narrowed && !search && <>
              <HomeBannerSlider />
              <CharacterShelf title={t('home.recentJoined')} characters={characters.filter((character) => character.publishedAt).slice(0, 4)} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
            </>}
            {!narrowed && !search && featured && (
              <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-discovery-hero" onClick={() => chooseConcept(NEIGHBOR_CONCEPT)}>
                <div className="home-hero-photo"><CharacterMedia character={featured} reducedData={reducedData} safetyMode={safetyMode} hero /></div>
                <div className="home-hero-copy"><h2>{t('home.discovery.heroTitle')}</h2><span>{t('home.discovery.heroAction')}<HomeIcon name="chevron" /></span></div>
              </button>
            )}
            {narrowed ? (
              results.length > 0 ? (
                <CharacterShelf flat title={activeGroup?.label || t('filter.results')} characters={results} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
              ) : (
                <div className="home-discovery-empty" role="status"><p>{t('filter.noMatch')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={() => updateFilter({ facets: [] })}>{t('filter.reset')}</button></div>
              )
            ) : visibleGroups.map((group) => <CharacterShelf key={group.id} title={titleFor(group)} characters={group.items} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
          </div>
        )}
        {!search && !narrowed && !loading && !error && <div className="home-secondary-content"><NewOutfitsRow hideWhenEmpty safetyMode={safetyMode} /></div>}
      </div>

      <div role="tabpanel" id="home-panel-stories" aria-labelledby="home-tab-stories" hidden={tab !== 'stories'} className="home-stories-panel">{tab === 'stories' && <HomeStoryGrid showEmpty safetyMode={safetyMode} followedOnly={followedOnly} />}</div>

      <div role="tabpanel" id="home-panel-outfits" aria-labelledby="home-tab-outfits" hidden={tab !== 'outfits'}>{tab === 'outfits' && <HomeOutfitGrid key={`${userId || 'guest'}:${followedOnly}`} safetyMode={safetyMode} followedOnly={followedOnly} />}</div>
    </div>
  )
}
