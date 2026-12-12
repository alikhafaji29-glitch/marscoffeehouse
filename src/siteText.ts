// The site's sentences staff may reword (Dashboard → Website; owner, 2026-12-12): the branch's own words in the customer's
// language, else the site's (i18n.tsx). `{n}` in the Christmas slide's line is the branch's free-delivery amount.
import { dict } from './i18n'
import type { Lang } from './i18n'
import { settingsFor } from './staff/store'
import type { SiteText } from './staff/store'

/** the site's own words, as staff see them to start from: the amount written as {n} */
export const siteTextDefault = (k: SiteText, lang: Lang): string => (k === 'xmasFreeDelivery' ? dict[lang][k].replace('6,000', '{n}') : dict[lang][k])
export const siteText = (k: SiteText, lang: Lang, branch?: string): string => settingsFor(branch).texts?.[k]?.[lang]?.trim() || siteTextDefault(k, lang)
