import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../i18n'
import { useMyOrders } from '../account'
import { SURVEY_TAGS, markSurveyDone, sendSurvey, surveyDone, surveySeen } from '../survey'
import type { Morning, Try } from '../survey'
import { useS } from '../staff/strings'
import type { SKey } from '../staff/strings'

/*
 * The lentil soup survey (owner, 2026-12-10): it pops up after the customer places an online order, once the order's
 * own window (the thank-you and tracking) is closed. Asked once per customer: Send or Not now, either way not
 * again, on this device nor for the same phone number on another order or device (owner, 2026-12-10; survey.ts).
 * Would you try it? → yes / maybe: in the morning offer? → no: what would you like instead? An optional comment.
 */
const LOADED = Date.now() // only an order placed on this visit asks

export function SurveyPrompt() {
  const { lang } = useLang()
  const s = useS()
  const orders = useMyOrders()
  const fresh = orders.find((o) => o.at >= LOADED)
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState<Try | null>(null)
  const [morning, setMorning] = useState<Morning | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [comment, setComment] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  // a new order on this visit, not answered before: wait until no other window is open, then ask
  useEffect(() => {
    if (!fresh || open || surveyDone()) return
    let stop = false
    const id = setInterval(() => {
      if (document.querySelector('.modal-overlay')) return
      clearInterval(id)
      // the same number answered or skipped before (another order or device): not asked again
      void surveySeen(fresh).then((seen) => { if (stop) return; if (seen) markSurveyDone(); else setOpen(true) })
    }, 1200)
    return () => { stop = true; clearInterval(id) }
  }, [fresh, open])
  if (!open || !fresh) return null

  const close = () => { if (!sent) void sendSurvey(fresh, { try: 'skip', tags: [], lang }); setOpen(false) } // Not now: kept, so not asked again
  const toggle = (id: string) => setTags((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))
  const ready = !!answer && (answer === 'no' ? tags.length > 0 || comment.trim().length > 0 : !!morning)
  const send = async () => {
    if (!answer || busy) return
    setBusy(true)
    await sendSurvey(fresh, { try: answer, morning: morning ?? undefined, tags, comment, lang })
    setBusy(false)
    setSent(true)
  }
  const Opt = <V extends string>({ v, on, set, label }: { v: V; on: V | null; set: (v: V) => void; label: string }) => (
    <button type="button" role="radio" aria-checked={on === v} className={'sv-opt' + (on === v ? ' on' : '')} onClick={() => set(v)}>{label}</button>
  )

  return createPortal(
    <div className="modal-overlay" onClick={close}>
      <div className="modal feedback-box survey-box" role="dialog" aria-modal="true" aria-labelledby="sv-title" onClick={(e) => e.stopPropagation()}>
        {sent ? (
          <>
            <h3 id="sv-title">{s('svThanks')}</h3>
            <p className="modal-line small">{s('svThanksSub')}</p>
            <button type="button" className="btn-pill" onClick={() => setOpen(false)}>{s('svClose')}</button>
          </>
        ) : (
          <>
            <p className="sv-eyebrow">{s('svEyebrow')}</p>
            <h3 id="sv-title">{s('svTitle')}</h3>
            <p className="modal-line small sv-lead">{s('svLead')}</p>

            <p className="sv-q">{s('svQTry')}</p>
            <div className="sv-opts" role="radiogroup" aria-label={s('svQTry')}>
              <Opt v="yes" on={answer} set={setAnswer} label={s('svTryYes')} />
              <Opt v="maybe" on={answer} set={setAnswer} label={s('svTryMaybe')} />
              <Opt v="no" on={answer} set={setAnswer} label={s('svTryNo')} />
            </div>

            {(answer === 'yes' || answer === 'maybe') && (
              <>
                <p className="sv-q">{s('svQMorning')}</p>
                <div className="sv-opts" role="radiogroup" aria-label={s('svQMorning')}>
                  <Opt v="yes" on={morning} set={setMorning} label={s('svMorningYes')} />
                  <Opt v="other" on={morning} set={setMorning} label={s('svMorningOther')} />
                  <Opt v="unsure" on={morning} set={setMorning} label={s('svMorningUnsure')} />
                </div>
              </>
            )}

            {answer === 'no' && (
              <>
                <p className="sv-q">{s('svQInstead')}</p>
                <div className="fb-tags" role="group" aria-label={s('svQInstead')}>
                  {SURVEY_TAGS.map((id) => (
                    <button key={id} type="button" aria-pressed={tags.includes(id)} className={'fb-tag' + (tags.includes(id) ? ' on' : '')} onClick={() => toggle(id)}>{s(('sv_' + id) as SKey)}</button>
                  ))}
                </div>
              </>
            )}

            {answer && (
              <textarea className="fb-comment" rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)}
                placeholder={answer === 'no' ? s('svCommentNo') : s('svCommentYes')} aria-label={answer === 'no' ? s('svCommentNo') : s('svCommentYes')} />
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
