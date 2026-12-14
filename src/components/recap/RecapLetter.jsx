import { useTranslation } from 'react-i18next'
import { recapFormatters } from '../../lib/yearRecap'
import RecapAvatar from './RecapAvatar'

export default function RecapLetter({ data, nickname, onShare, onChat }) {
  const { t, i18n } = useTranslation()
  const f = recapFormatters(i18n.resolvedLanguage || i18n.language)
  return <>
    <section className="recap-hero">
      <p className="recap-eyebrow">{t('recap.eyebrow', { year: data.year })}</p>
      <h2>{t(data.simple ? 'recap.simpleTitle' : 'recap.letterTitle')}</h2>
      <p className="recap-intro">{data.simple ? t('recap.simpleIntro') : nickname ? t('recap.intro', { nickname }) : t('recap.hiddenIntro')}</p>
    </section>
    {data.simple ? <p className="recap-simple-outro">{t('recap.simpleOutro')}</p> : <>
      <section className="recap-section recap-stats">
        <div><p>{t('recap.daysLabel')}</p><strong>{data.daysTogether === null ? t('recap.noRecord') : t('recap.daysValue', { value: f.number(data.daysTogether) })}</strong></div>
        <div><p>{t('recap.messagesLabel')}</p><strong>{t('recap.messagesValue', { value: f.number(data.userMessages) })}</strong></div>
      </section>
      {data.topCharacters.length > 0 && <section className="recap-section">
        <h3>{t('recap.topTitle')}</h3>
        <ol className="recap-characters">{data.topCharacters.map((c, index) => <li key={c.characterId}>
          <RecapAvatar character={c} /><div className="recap-character-text"><strong>{c.name}</strong><p>{t(index === 0 ? 'recap.topFirst' : 'recap.topOther')}</p></div>
          <span className="recap-rank">{t('recap.rank', { value: index + 1 })}</span>
        </li>)}</ol>
        <p className="recap-note">{t('recap.publicOnly')}</p>
      </section>}
      <section className="recap-section recap-stats">
        <div><p>{t('recap.affinityLabel')}</p><strong>{data.affinityMaxCount === null ? t('recap.noRecord') : t('recap.affinityValue', { value: f.number(data.affinityMaxCount) })}</strong></div>
        <div><strong>{data.peakHourKst === null ? t('recap.noRecord') : f.hour(data.peakHourKst)}</strong><p>{t('recap.peakDescription')}</p></div>
      </section>
      {data.firstCharacter && <section className="recap-section">
        <p>{t('recap.firstLabel')}</p>
        <div className="recap-first"><RecapAvatar character={data.firstCharacter} /><strong>{data.firstCharacter.name}</strong></div>
        <p className="recap-note">{t('recap.publicOnly')}</p>
      </section>}
    </>}
    <div className="recap-actions">
      {data.simple && <button className="recap-button" onClick={onChat}>{t('recap.chat')}</button>}
      <button className={`recap-button ${data.simple ? 'recap-button-outline' : ''}`} onClick={onShare}>{t(data.simple ? 'recap.save' : 'recap.makeImage')}</button>
      <p className="recap-note">{t('recap.private')}</p>
      <p className="recap-note">{t('recap.asOf', { date: f.date(data.asOfDate) })}</p>
    </div>
  </>
}
