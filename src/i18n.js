import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import HttpBackend from 'i18next-http-backend'
import { resolveJosa } from './lib/josa'

const SUPPORTED_LANGS = ['ko', 'en', 'ja']

i18n
  .use(HttpBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .use({ type: 'postProcessor', name: 'josa', process: resolveJosa })
  .init({
    supportedLngs: SUPPORTED_LANGS,
    load: 'languageOnly',
    fallbackLng: 'en',
    // 이름을 채운 뒤 "이(가)" 같은 표기를 앞 글자에 맞는 조사로 바꾼다.
    postProcess: ['josa'],
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
    backend: {
      loadPath: '/locales/{{lng}}/translation.json',
    },
  })

export default i18n
