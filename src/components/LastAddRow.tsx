import { nameOf, useMenuVersion } from '../menuAdmin'
import { useLang } from '../i18n'
import { lastAddItems } from '../lastAdd'
import type { LastAddPick } from '../lastAdd'
import { ItemPic } from './MenuSection'
import { useStaff } from '../staff/store'

/** "Add to your order": staff's row of items (src/lastAdd.ts), at the bottom of the Your order sheet and of the Positive
 *  Hours details. `taken`: the items the customer already has, which are not offered again. `edge`: the row runs to
 *  the edges of a sheet with its own side padding. Draws nothing when there is nothing to offer. */
export function LastAddRow({ taken, onAdd, edge }: { taken: string[]; onAdd: (p: LastAddPick) => void; edge?: boolean }) {
  const { t, lang } = useLang()
  useStaff(); useMenuVersion() // the row follows the branch's settings and the menu's stock as they change
  const more = lastAddItems().filter((x) => !taken.includes(x.it.name))
  if (!more.length) return null
  return (
    <section className={'last-add' + (edge ? ' edge' : '')} aria-label={t('lastAddTitle')}>
      <h3>{t('lastAddTitle')}</h3>
      <ul>
        {more.map((p) => (
          <li key={p.it.name}>
            <span className="last-add-pic" aria-hidden="true"><ItemPic name={p.it.name} size={56} /></span>
            <span className="last-add-name">{nameOf(p.it.name, lang)}{p.size && <small dir="ltr"> {p.size}</small>}</span>
            <span className="last-add-price" dir="ltr">{p.now < p.was && <s>{p.was.toLocaleString('en-US')}</s>} <b>{p.now.toLocaleString('en-US')}</b> <small>IQD</small></span>
            {p.now < p.was && <span className="last-add-off">{t('lastAddOff').replace('{n}', String(Math.round((1 - p.now / p.was) * 100)))}</span>}
            <button type="button" className="last-add-btn" aria-label={`${t('lastAddAdd')}: ${nameOf(p.it.name, lang)}`} onClick={() => onAdd(p)}>+ {t('lastAddAdd')}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
