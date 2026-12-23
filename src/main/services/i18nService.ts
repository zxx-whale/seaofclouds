import { app } from 'electron'
import { resolveLanguage } from '../../shared/i18n'
import type { Locale } from '../../shared/i18n/types'
import type { AppLanguage } from '../../shared/constants'

class I18nService {
  private locale: Locale = 'en-US'

  initialize(language: AppLanguage): Locale {
    this.locale = this.resolve(language)
    return this.locale
  }

  resolve(language: AppLanguage): Locale {
    const languages = app.isReady() ? app.getPreferredSystemLanguages() : []
    return resolveLanguage(language, languages)
  }

  setLocale(language: AppLanguage): Locale {
    this.locale = this.resolve(language)
    return this.locale
  }

  getLocale(): Locale {
    return this.locale
  }
}

export const i18nService = new I18nService()
