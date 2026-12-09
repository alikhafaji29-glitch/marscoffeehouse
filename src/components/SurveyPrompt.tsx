import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../i18n'
import { useMyOrders } from '../account'
import { SURVEY_STYLE, markSurveyDone, sendSurvey, surveyDone, surveySeen } from '../survey'
import type { SurveyStyle, Try } from '../survey'
import { useS } from '../staff/strings'

/*
 * The lentil soup survey (owner, 2026-12-10): it pops up as soon as the customer places an online order, over the
 * order's thank-you and tracking, which show once it is answered or closed. Asked once per customer: Send or Not now,
 * either way not again, on this device nor for the same phone number on another order or device (survey.ts).
 * Two versions, for the owner to choose (SURVEY_STYLE in survey.ts):
 *  - choice: Would you try it? Yes / Not for me (Maybe and the morning-offer question taken out, 2026-12-10)
 *  - scale:  How much would you like to try it? 1 (not at all) to 5 (very much)
 * A low answer (Not for me, or 1-2) asks "Do you have other suggestions?", typed in their own words (no options to
 * pick, 2026-12-10); a high one may say how they would like it.
 * Preview without ordering, nothing saved: #survey-preview (scale) and #survey-preview-choice.
 */
const LOADED = Date.now() // only an order placed on this visit asks
const PREVIEW = /^#survey-preview(-choice|-scale)?$/
const previewStyle = (): SurveyStyle | null => {
  const m = location.hash.match(PREVIEW)
  return m ? (m[1] === '-choice' ? 'choice' : 'scale') : null
}

export function SurveyPrompt() {
  const { lang } = useLang()
  const s = useS()
  const orders = useMyOrders()
  const fresh = orders.find((o) => o.at >= LOADED)
  const [preview, setPreview] = useState<SurveyStyle | null>(previewStyle)
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState<Try | null>(null)
  const [score, setScore] = useState(0)
  const [comment, setComment] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const asked = useRef('') // the order it opened for: never again for that one, even while the answer is being saved
  useEffect(() => {
    const on = () => { const p = previewStyle(); setPreview(p); setAnswer(null); setScore(0); setComment(''); setSent(false) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  // a new order on this visit, not answered before: asked at once, before the order's tracking
  useEffect(() => {
    const key = fresh?.uid ?? fresh?.id ?? ''
    if (!fresh || open || asked.current === key) return
    let stop = false
    // the same number answered or skipped before (another order or device): not asked again. The database decides;
    // this device's memory only when the database cannot tell
    void surveySeen(fresh).then((seen) => { if (stop) return; if (seen === true || (seen === null && surveyDone())) markSurveyDone(); else { asked.current = key; setOpen(true) } })
    return () => { stop = true }
  }, [fresh, open])
  if (!preview && (!open || !fresh)) return null

  const style = preview ?? SURVEY_STYLE
  const shut = () => {
    if (preview) { history.replaceState(null, '', location.pathname + location.search); setPreview(null); return }
    setOpen(false)
  }
  // Not now: kept, so not asked again (a preview keeps nothing)
  const close = () => { if (!sent && !preview && fresh) void sendSurvey(fresh, { try: 'skip', tags: [], lang }); shut() }
  const low = style === 'scale' ? score > 0 && score <= 2 : answer === 'no'
  const ready = style === 'scale' ? score > 0 : !!answer
  const send = async () => {
    if (!ready || busy) return
    setBusy(true)
    if (!preview && fresh) await sendSurvey(fresh, { try: style === 'scale' ? (score >= 3 ? 'yes' : 'no') : answer!, score: style === 'scale' ? score : undefined, tags: [], comment, lang })
    setBusy(false)
    setSent(true)
  }

  return createPortal(
    <div className="modal-overlay survey-overlay" onClick={close}>
      <div className="modal feedback-box survey-box" role="dialog" aria-modal="true" aria-labelledby="sv-title" onClick={(e) => e.stopPropagation()}>
        {preview && <p className="sv-preview">{s('svPreview')}</p>}
        {sent ? (
          <>
            <h3 id="sv-title">{s('svThanks')}</h3>
            <p className="modal-line small">{s('svThanksSub')}</p>
            <button type="button" className="btn-pill" onClick={shut}>{s('svClose')}</button>
          </>
        ) : (
          <>
            <p className="sv-eyebrow">{s('svEyebrow')}</p>
            <h3 id="sv-title">{s('svTitle')}</h3>
            <p className="modal-line small sv-lead">{s('svLead')}</p>

            {style === 'scale' ? (
              <>
                <p className="sv-q">{s('svQScale')}</p>
                <div className="sv-scale" role="radiogroup" aria-label={s('svQScale')}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={score === n} className={'sv-num' + (score === n ? ' on' : '')} onClick={() => setScore(n)}>{n}</button>
                  ))}
                </div>
                <p className="sv-scale-ends"><span>{s('svScaleLow')}</span><span>{s('svScaleHigh')}</span></p>
              </>
            ) : (
              <>
                <p className="sv-q">{s('svQTry')}</p>
                <div className="sv-opts" role="radiogroup" aria-label={s('svQTry')}>
                  {(['yes', 'no'] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={answer === v} className={'sv-opt' + (answer === v ? ' on' : '')} onClick={() => setAnswer(v)}>{s(v === 'yes' ? 'svTryYes' : 'svTryNo')}</button>
                  ))}
                </div>
              </>
            )}

            {low && <p className="sv-q">{s('svQOther')}</p>}
            {ready && (
              <textarea className="fb-comment" rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)}
                placeholder={low ? s('svCommentNo') : s('svCommentYes')} aria-label={low ? s('svQOther') : s('svCommentYes')} />
            )}
            <button type="button" className="btn-pill fb-send" disabled={!ready || busy} onClick={send}>{s('fbSend')}</button>
            <button type="button" className="fb-later" onClick={close}>{s('fbLater')}</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
