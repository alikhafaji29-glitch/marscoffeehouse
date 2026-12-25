import { useState } from 'react'
import { iqd } from '../account'
import { AREA_OTHER, areasFor, guessArea, searchAreas } from '../deliveryAreas'
import { useS } from '../staff/strings'

/* The delivery area, picked from the branch's list at checkout (Kirkuk, owner 2026-12-25): the delivery company prices
 * a trip by area name, and a typed address does not reliably name one. A search box over the list, each area with
 * its delivery fee; "My area is not in the list" lets the order through, and staff set the fee. When the typed address
 * names exactly one area it is offered, for the customer to confirm. Renders nothing for a branch with no list. */
export function AreaPick({ branch, value, onChange, address, missing }: { branch: string | undefined; value: string; onChange: (v: string) => void; address: string; missing?: boolean }) {
  const s = useS()
  const [typed, setTyped] = useState('')
  const all = areasFor(branch)
  if (!all.length) return null
  const chosen = all.find((a) => a.name === value)
  const guess = !value ? guessArea(branch, address) : undefined
  const found = searchAreas(branch, typed)
  return (
    <div data-field="area" className={'area-pick' + (missing ? ' missing' : '')}>
      <span className="area-pick-label">{s('areaLabel')}</span>
      {value ? (
        <p className="area-chosen">
          <b dir="auto">{chosen ? chosen.name : s('areaOther')}</b>
          {chosen && <span dir="ltr">{iqd(chosen.fee)} IQD</span>}
          <button type="button" className="link-btn" onClick={() => { onChange(''); setTyped('') }}>{s('areaChange')}</button>
        </p>
      ) : (
        <>
          {guess && <button type="button" className="area-guess" onClick={() => onChange(guess.name)}>{s('areaGuess', { name: guess.name })} <span dir="ltr">{iqd(guess.fee)} IQD</span></button>}
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={s('areaSearch')} dir="auto" aria-label={s('areaSearch')} />
          <ul className="area-list" role="listbox" aria-label={s('areaLabel')}>
            {found.map((a) => (
              <li key={a.name}><button type="button" role="option" aria-selected={false} onClick={() => onChange(a.name)}><span dir="rtl">{a.name}</span><small dir="ltr">{iqd(a.fee)} IQD</small></button></li>
            ))}
            {!found.length && <li className="area-none">{s('areaNoMatch')}</li>}
            <li><button type="button" role="option" aria-selected={false} className="area-other" onClick={() => onChange(AREA_OTHER)}>{s('areaOther')}</button></li>
          </ul>
        </>
      )}
      {chosen && <small className="area-fee-note">{s('areaFeeNote', { n: iqd(chosen.fee) })}</small>}
      {value === AREA_OTHER && <small className="area-fee-note">{s('areaOtherNote')}</small>}
    </div>
  )
}
