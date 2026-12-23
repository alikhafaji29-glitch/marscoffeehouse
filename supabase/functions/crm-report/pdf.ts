// The customers (CRM) report as a PDF, one per branch (owner, 2026-12-23). Figures come worked out by the database
// (public.crm_report); this file only draws them. Same look as the weekly report (period-report/pdf.ts).
import { PDFDocument, rgb } from 'npm:pdf-lib@1.17.1'
import type { PDFFont, PDFPage } from 'npm:pdf-lib@1.17.1'
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1'

// name, phone, orders, spent, favourite item, one more thing (orders ever / days away / day of the last order)
export type Person = [string | null, string, number, number, string | null, string | null]
// as public.crm_report returns it
export type Crm = {
  customers: { all: number; orders: number; revenue: number; new: number; newRev: number; back: number; backRev: number; prev: { all: number; new: number; back: number } }
  newList: Person[]; top: Person[]; wonAll: number; won: Person[]
  quiet: { regulars: number; all: number; newlyAll: number; newly: Person[]; list: Person[] }
  ratings: { asked: number; rated: number; avg: number | null; low: number; dist: [number, number][] }
  comments: [string | null, string, number | null, string, string | null, string | null][] // order, kind, stars, words, name, phone
}
// the AI analyst's first page (agent.ts), customers already printed by name and number
export type Ai = { headline: string; findings: { title: string; detail: string }[]; actions: { what: string; why: string }[]; noted?: boolean }
export type Sheet = { kind: 'daily' | 'weekly' | 'evening'; branch: string; period: string; footer: string; phone: string; made: string; before: string; d: Crm; ai?: Ai | null; calm?: boolean }

const iqd = (n: number) => Math.round(n).toLocaleString('en-US')
const change = (a: number, b: number) => (!a ? '-' : a === b ? '0%' : `${b > a ? '+' : ''}${Math.round(((b - a) / a) * 100)}%`)
const s = (n: number) => (n === 1 ? '' : 's')

export async function buildCrm(sh: Sheet, fonts: [Uint8Array, Uint8Array]) {
  const NAVY = rgb(0.13, 0.19, 0.42), INK = rgb(0.12, 0.12, 0.18), MUTED = rgb(0.42, 0.44, 0.5), LINE = rgb(0.86, 0.87, 0.9), SOFT = rgb(0.95, 0.96, 0.98), ORANGE = rgb(0.91, 0.51, 0.23), WHITE = rgb(1, 1, 1), PALE = rgb(0.85, 0.88, 0.96)
  const RTL = /[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/
  const d = sh.d, daily = sh.kind !== 'weekly' // the evening report is laid out like the daily one
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const reg = await doc.embedFont(fonts[0], { subset: true })
  const bold = await doc.embedFont(fonts[1], { subset: true })
  const W = 595, H = 842, M = 36, CW = W - 2 * M
  let page!: PDFPage, y = 0
  type Opt = { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' | 'center'; max?: number }
  const clean = (raw: string | number) => String(raw).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/\s+/g, ' ').trim()
  // one line, cut with … when wider than max; Arabic / Kurdish is shaped by fontkit, number and Latin runs inside it are laid out right to left
  const text = (raw: string | number, x: number, yy: number, { size = 9, f = reg, color = INK, align = 'left', max }: Opt = {}) => {
    let t = clean(raw)
    if (max && f.widthOfTextAtSize(t, size) > max) { while (t && f.widthOfTextAtSize(t + '…', size) > max) t = t.slice(0, -1); t += '…' }
    const w = f.widthOfTextAtSize(t, size)
    let at = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    if (!RTL.test(t)) return page.drawText(t, { x: at, y: yy, size, font: f, color })
    for (const run of t.split(/([0-9A-Za-z+][0-9A-Za-z.,:/+-]*)/).filter(Boolean).reverse()) { page.drawText(run, { x: at, y: yy, size, font: f, color }); at += f.widthOfTextAtSize(run, size) }
  }
  const newPage = () => {
    page = doc.addPage([W, H]); y = H - M
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: NAVY })
    text(sh.footer, W - M, 18, { size: 7.5, color: MUTED, align: 'right' })
    text(`Page ${doc.getPageCount()}`, M, 18, { size: 7.5, color: MUTED })
  }
  const need = (h: number) => { if (y - h < M + 16) newPage() }
  const section = (t: string, room = 70) => { need(room); y -= 6; text(t, M, y - 11, { size: 11.5, f: bold, color: NAVY }); y -= 17; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: LINE }); y -= 12 }
  const note = (t: string) => { need(14); text(t, M, y, { size: 7.8, color: MUTED }); y -= 14 }
  const line = (t: string, b = false) => { need(16); text(t, M, y, { size: 9, f: b ? bold : reg }); y -= 16 }
  const sub = (t: string) => { need(40); y -= 2; text(t, M, y, { size: 9, f: bold }); y -= 15 }
  // a paragraph, wrapped. An Arabic / Kurdish name inside an English sentence is drawn as a run of its own, so the
  // rest of the line stays left to right
  const para = (raw: string, { size = 9, f = reg, color = INK, x = M, after = 4 }: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; after?: number } = {}) => {
    const room = W - M - x, lines: string[] = []
    let ln = ''
    for (const w of clean(raw).split(' ')) { if (ln && f.widthOfTextAtSize(`${ln} ${w}`, size) > room) { lines.push(ln); ln = w } else ln = ln ? `${ln} ${w}` : w }
    if (ln) lines.push(ln)
    for (const l of lines) {
      need(size + 4)
      const runs: string[] = []
      for (const w of l.split(' ')) { const last = runs.length - 1; if (last >= 0 && RTL.test(runs[last]) === RTL.test(w)) runs[last] += ` ${w}`; else runs.push(w) }
      let at = x
      for (const r of runs) { text(r, at, y, { size, f, color }); at += f.widthOfTextAtSize(`${r} `, size) }
      y -= size + 4
    }
    y -= after
  }
  type Col = [number, boolean, number] // x, right-aligned, widest
  const rows = (lines: string[][], cols: Col[]) => {
    lines.forEach((cells, i) => {
      need(16)
      if (i % 2) page.drawRectangle({ x: M, y: y - 4, width: CW, height: 15, color: SOFT })
      cols.forEach(([x, right, max], c) => text(cells[c] ?? '', x, y, { size: 8.3, align: right ? 'right' : 'left', max }))
      y -= 15
    })
    y -= 4
  }
  const head = (labels: string[], cols: Col[]) => { need(32); cols.forEach(([x, right], c) => text(labels[c], x, y, { size: 7.5, f: bold, color: MUTED, align: right ? 'right' : 'left' })); y -= 14 }
  // a list of customers: name, phone, two numbers, one more thing, favourite item
  const cP: Col[] = [[M + 4, false, 112], [M + 122, false, 74], [M + 240, true, 40], [M + 312, true, 66], [M + 372, true, 54], [M + 382, false, CW - 386]]
  const people = (list: Person[], a: string, b: string, extra: string) => {
    head(['Name', 'Phone', a, b, extra, 'Favourite item'], cP)
    rows(list.map(([n, ph, o, sp, fav, x]) => [n || '-', ph, String(o), iqd(sp), x ?? '', fav || '-']), cP)
  }
  const more = (shown: number, all: number, what: string) => { if (all > shown) note(`The ${shown} who ${what} are listed, of ${all}.`) }
  const bars = (items: [string, number, string][]) => {
    const max = Math.max(...items.map((i) => i[1]), 1)
    for (const [lab, v, val] of items) {
      need(16)
      text(lab, M, y, { size: 8.5 })
      page.drawRectangle({ x: M + 92, y: y - 1.5, width: Math.max(1.5, (v / max) * (CW - 190)), height: 9, color: v === max ? ORANGE : NAVY })
      text(val, W - M, y, { size: 8.5, align: 'right' })
      y -= 15
    }
    y -= 4
  }
  newPage()

  text('Mars CoffeeHouse', M, y - 14, { size: 18, f: bold, color: NAVY })
  text(`Customers report · ${sh.kind}`, M, y - 33, { size: 12 })
  text(sh.branch, W - M, y - 14, { size: 18, f: bold, color: ORANGE, align: 'right' })
  text(sh.period, W - M, y - 33, { size: 10, align: 'right' })
  y -= 54

  const c = d.customers, q = d.quiet, when = sh.kind === 'evening' ? 'this evening' : daily ? 'on this day' : 'this week'
  const boxes = [['Customers who ordered', `${c.all}`, `${c.orders} order${s(c.orders)}, ${iqd(c.revenue)} IQD`], ['New customers', `${c.new}`, 'first order ever'], ['Returning customers', `${c.back}`, 'ordered before'], ['Went quiet', `${q.newlyAll}`, `regular${s(q.newlyAll)}, 14 days with no order`]]
  const bw = (CW - 24) / 4
  boxes.forEach(([k, v, under], i) => {
    const x = M + i * (bw + 8), last = i === 3
    page.drawRectangle({ x, y: y - 56, width: bw, height: 56, color: last ? NAVY : SOFT, borderColor: last ? NAVY : LINE, borderWidth: 0.8 })
    text(k, x + 9, y - 15, { size: 8, color: last ? PALE : MUTED })
    text(v, x + 9, y - 34, { size: 14, f: bold, color: last ? WHITE : INK })
    text(under, x + 9, y - 47, { size: 6.8, color: last ? PALE : MUTED, max: bw - 16 })
  })
  y -= 68

  if (sh.ai) {
    section('What stands out', 120)
    note(`Written by the AI assistant after it looked through the orders${sh.ai.noted ? ' and read your notes on the dashboard' : ''}. The tables after it are the exact figures.`)
    para(sh.ai.headline, { size: 10.5, f: bold, after: 8 })
    for (const fi of sh.ai.findings) { need(44); para(fi.title, { f: bold, after: 0 }); para(fi.detail, { after: 7 }) }
    if (sh.ai.actions.length) {
      sub('What to do')
      sh.ai.actions.forEach((ac, i) => { need(34); text(`${i + 1}.`, M, y, { size: 9, f: bold, color: ORANGE }); para(ac.what, { f: bold, x: M + 14, after: 0 }); if (ac.why) para(ac.why, { color: MUTED, size: 8.5, x: M + 14, after: 5 }) })
    }
  }

  if (sh.calm) { section('What stands out', 50); line('Nothing unusual in this period, so the AI assistant did not write a page.'); para('It writes one after a complaint, a sharp change in customers, many regulars going quiet, many cancelled orders, or a note on the dashboard.', { size: 7.8, color: MUTED }) }

  section('New and returning customers')
  note(`Compared with ${sh.before}. A customer is one phone number.`)
  const cG: Col[] = [[M + 4, false, 240], [M + 290, true, 80], [M + 400, true, 80], [W - M - 4, true, 80]]
  head(['', 'Before', 'Now', 'Change'], cG)
  rows([['Customers who ordered', String(c.prev.all), String(c.all), change(c.prev.all, c.all)], ['New customers', String(c.prev.new), String(c.new), change(c.prev.new, c.new)], ['Returning customers', String(c.prev.back), String(c.back), change(c.prev.back, c.back)]], cG)
  line(`New customers spent ${iqd(c.newRev)} IQD, returning customers ${iqd(c.backRev)} IQD.`)
  if (d.newList.length) { sub('New customers'); people(d.newList, 'Orders', 'Spent IQD', ''); more(d.newList.length, c.new, 'spent most') }

  section('Customers going quiet')
  note('A regular is a customer with 3 or more orders. Quiet means no order for 14 days.')
  line(`${q.newlyAll} regular${s(q.newlyAll)} went quiet ${when}. ${q.all} of ${q.regulars} regulars are quiet now.`, true)
  if (q.newly.length) { sub(`Went quiet ${when}`); note('Orders and spent are of all time.'); people(q.newly, 'Orders', 'Spent IQD', 'Last order'); more(q.newly.length, q.newlyAll, 'spent most') }
  if (!daily && q.list.length) { sub('Biggest quiet customers, last order 14 to 60 days ago'); note('Orders and spent are of all time. The ones who spent most come first.'); people(q.list, 'Orders', 'Spent IQD', 'Last order') }

  section('Customers who came back')
  if (d.won.length) {
    line(`${d.wonAll} customer${s(d.wonAll)} ordered again after 14 days or more away.`, true)
    people(d.won, 'Orders', 'Spent IQD', 'Days away'); more(d.won.length, d.wonAll, 'spent most')
  } else line('No customer came back after 14 days or more away.')

  section('Top customers')
  if (d.top.length) { note(`By what they spent ${when}.`); people(d.top, 'Orders', 'Spent IQD', 'Orders ever') } else line('No orders.')

  section('Complaints and ratings', 90)
  const r = d.ratings
  line(r.rated ? `${r.avg} out of 5, from ${r.rated} customer${s(r.rated)} who rated${r.asked ? `, of ${r.asked} asked` : ''}.` : 'No customer gave a star rating.', true)
  if (r.rated) bars(r.dist.map(([st, n]) => [`${st} star${st > 1 ? 's' : ''}`, n, `${n}`]))
  line(r.low ? `${r.low} rating${s(r.low)} of 3 stars or under.` : 'No rating of 3 stars or under.')
  if (d.comments.length) {
    sub('Low ratings and comments')
    for (const [code, kind, st, words, nm, ph] of d.comments) {
      need(32)
      // the name on its own: an Arabic / Kurdish name in the same line would turn the whole line right to left
      const who = clean(nm || '-').slice(0, 40), wide = bold.widthOfTextAtSize(who, 8.5)
      text(who, M + 4, y, { size: 8.5, f: bold })
      text(`· ${ph || '-'} · order #${code ?? '-'} · ${kind === 'cancelled' ? 'cancelled order' : st ? `${st} star${st > 1 ? 's' : ''}` : 'no rating'}`, M + 8 + wide, y, { size: 8.5, f: bold, max: CW - 12 - wide }); y -= 13
      const said = clean(words)
      if (!said) { text('No comment written.', M + 4, y, { size: 8.5, color: MUTED }); y -= 17; continue }
      let ln = ''
      for (const w of `"${said}"`.split(' ')) { if (ln && reg.widthOfTextAtSize(`${ln} ${w}`, 8.5) > CW - 8) { need(13); text(ln, M + 4, y, { size: 8.5 }); y -= 12; ln = w } else ln = ln ? `${ln} ${w}` : w }
      need(17); text(ln, M + 4, y, { size: 8.5, max: CW - 8 }); y -= 17
    }
  }

  need(14)
  text(`Test orders left out. Questions: Mars CoffeeHouse ${sh.branch}${sh.phone ? `, ${sh.phone}` : ''}. Made automatically on ${sh.made}.`, M, Math.max(y, M + 14), { size: 7.5, color: MUTED })
  return await doc.save()
}
