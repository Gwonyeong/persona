import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useTranslation } from 'react-i18next'
import { createRecapImage, recapImageLabels } from '../../lib/recapImage'
import { recapExportSnapshot } from '../../lib/yearRecap'

export default function RecapSharePreview({ data, nickname, accountKey }) {
  const { t, i18n } = useTranslation()
  const [hideNickname, setHideNickname] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const language = i18n.resolvedLanguage || i18n.language
  const key = JSON.stringify([accountKey, language, hideNickname, hideNickname ? '' : nickname, data.asOfDate, data.generatedAt, attempt])
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl
    setResult(null)
    const snapshot = recapExportSnapshot(data, nickname, hideNickname)
    const labels = recapImageLabels(snapshot, i18n.getFixedT(language), language)
    createRecapImage(snapshot, labels, { signal: controller.signal }).then((blob) => {
      if (controller.signal.aborted) return
      objectUrl = URL.createObjectURL(blob)
      setResult({ key, url: objectUrl })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ key, error: error.message })
    })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [key, data, nickname, hideNickname, language, i18n])
  const current = result?.key === key ? result : null
  const isNative = Capacitor.isNativePlatform()
  return <section className="recap-share" aria-label={t('recap.preview')}>
    <label className="recap-hide-name"><span>{t('recap.hideNickname')}</span><input type="checkbox" checked={hideNickname} onChange={(event) => setHideNickname(event.target.checked)} /></label>
    <div className="recap-preview-area" aria-live="polite" aria-busy={!current}>
      {current?.url ? <img src={current.url} alt={t(hideNickname ? 'recap.imageAltHidden' : 'recap.imageAlt', { nickname })} width="1080" height="1350" />
        : current?.error ? <div className="recap-status"><p role="alert">{t(current.error === 'CARD_CONTENT_TOO_LONG' ? 'recap.tooLong' : 'recap.exportError')}</p><button className="recap-button recap-button-outline" onClick={() => setAttempt((a) => a + 1)}>{t('recap.retry')}</button></div>
          : <p className="recap-status" role="status">{t('recap.creating')}</p>}
    </div>
    {current?.url && !isNative && <a className="recap-button" href={current.url} download={`pesona-year-recap-${data.year}.png`}>{t('recap.download')}</a>}
    {isNative && <p className="recap-note">{t('recap.appSavePending')}</p>}
    <p className="recap-note">{t('recap.exportPrivacy')}</p>
  </section>
}
