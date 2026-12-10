import type { Order } from './account'
import { backendOn, ensureUser, getClerkClient, getClient } from './backend'

/*
 * Customer surveys after an online order (owner, 2026-12-10). The first one: the owner is thinking of a lentil soup
 * (شوربة عدس), the traditional soup made a new way. Would the customer try it, would they want it in the morning offer,
 * and if not, what would they like instead? Asked once per device, right after an order is placed; the answer is
 * stored against that order (table survey_answers) and the branch's staff see the totals on their Overview.
 * Asked once per customer (owner, 2026-12-10): the database keeps the order's phone number with the answer, and "Not now"
 * is kept too (try 'skip'), so the same number is not asked again on any device (survey_seen).
 * Without the backend (the demo build) the answers stay on this device.
 */
export const SURVEY = 'lentil-soup'
export type Try = 'yes' | 'maybe' | 'no' | 'skip'
/** which version customers see after an order (owner to choose, 2026-12-10): Yes / Not for me, or 1 to 5 */
export type SurveyStyle = 'choice' | 'scale'
export const SURVEY_STYLE: SurveyStyle = 'scale'
export type Morning = 'yes' | 'other' | 'unsure'
export interface SurveyAnswer { order: string; branch: string; try: Try; score?: number; morning?: Morning; tags: string[]; comment?: string; at: number }
/** what a customer who would not try it may suggest instead; the words are in strings.ts as sv_<id> */
export const SURVEY_TAGS = ['soup', 'sandwich', 'salad', 'sweet', 'drink', 'breakfast']

const DONE = 'mars-survey-done' // surveys answered or skipped on this device
const LOCAL = 'mars-survey-local' // the demo build's answers
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) || 'null') as T) ?? d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } }
export const surveyDone = () => read<string[]>(DONE, []).includes(SURVEY)
export const markSurveyDone = () => { if (!surveyDone()) write(DONE, [...read<string[]>(DONE, []), SURVEY]) }

/** send it; true when stored (or kept locally without a backend) */
export async function sendSurvey(o: Order, a: { try: Try; score?: number; morning?: Morning; tags: string[]; comment?: string; lang: 'en' | 'ar' | 'ku' }): Promise<boolean> {
  markSurveyDone()
  const comment = a.comment?.trim().slice(0, 500) || undefined
  const morning = a.try === 'no' ? undefined : a.morning
  const tags = a.try === 'no' ? a.tags.filter((t) => SURVEY_TAGS.includes(t)) : []
  if (!backendOn || !o.uid) {
    write(LOCAL, [{ order: o.uid ?? o.id, branch: o.branch ?? '', try: a.try, score: a.score, morning, tags, comment, at: Date.now() }, ...localSurvey()].slice(0, 200))
    return true
  }
  const sb = o.clerk ? await getClerkClient() : await getClient()
  if (!sb || (!o.clerk && !(await ensureUser(sb)))) return false
  const row = { survey: SURVEY, order_uid: o.uid, try: a.try, score: a.score ?? null, morning: morning ?? null, tags, comment: comment ?? null, lang: a.lang }
  // the order may still be on its way to the database (answered seconds after placing it): a few tries
  for (let i = 0; i < 4; i++) {
    const { error } = await sb.from('survey_answers').insert(row)
    if (!error || error.code === '23505') return true
    if (i === 3) { console.warn('[backend] survey not sent:', error.message); return false }
    await new Promise((r) => setTimeout(r, 2500))
  }
  return false
}
/** the phone number on this order already answered or skipped the survey (any device): the database decides, so a
 *  number taken out of the answers is asked again (2026-12-10). The survey opens right after the order is placed, so
 *  the order may still be on its way to the database: asked again a few times until it is there. null when it cannot
 *  tell (no backend, or the order never showed): then this device's own memory decides. */
export async function surveySeen(o: Order): Promise<boolean | null> {
  if (!backendOn || !o.uid) return null
  const sb = o.clerk ? await getClerkClient() : await getClient()
  if (!sb || (!o.clerk && !(await ensureUser(sb)))) return null
  for (let i = 0; i < 8; i++) {
    const { data, error } = await sb.rpc('survey_seen', { p_survey: SURVEY, p_order: o.uid })
    if (error) return null
    if (data !== null) return data === true
    await new Promise((r) => setTimeout(r, 1200))
  }
  return null
}
/** the demo build's answers, newest first */
export const localSurvey = (): SurveyAnswer[] => read<SurveyAnswer[]>(LOCAL, [])
