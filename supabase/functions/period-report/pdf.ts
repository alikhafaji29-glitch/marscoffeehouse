// The weekly / monthly report as a PDF, one per branch (HANDOFF decision 244). Figures come worked out from index.ts; no customer names.
import { PDFDocument, rgb } from 'npm:pdf-lib@1.17.1'
import type { PDFFont, PDFPage } from 'npm:pdf-lib@1.17.1'
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1'

export type Compare = { label: string; perDay: boolean; sales: [string, number, number][]; up: [string, number, number][]; down: [string, number, number][] } | null
export type Figures = {
  kind: 'weekly' | 'monthly'; branch: string; period: string; footer: string; phone: string; made: string
  sold: number; revenue: number; delivery: number; pickup: number; combos: { n: number; rev: number }
  days: [string, number, number][]; hours: [number, number][]; top: [string, number][]; low: [string, number][]
  weeks: [string, number, number, number][]
  cancel: { n: number; lost: number }; reasons: [string, number][]; gifts: number; disc: { n: number; amt: number }
  companies: [string, number, number, number][]; customers: { all: number; twice: number }
  wait: number | null; prep: number | null; over10: number; timed: number; compare: Compare
  stock?: StockRow[] | null // weekly: items switched out of stock; null = not in this report
  extra?: Extra | null // weekly: the sections after Service speed (database: report_extras); null = not in this report
}
// as public.report_extras returns it (owner, 2026-12-18)
export type Extra = {
  ratings: { asked: number; rated: number; avg: number | null; dist: [number, number][]; tags: [string, number][]; comments: [string | null, string, number | null, string, string | null, string | null][] }
  lost: [string, number, number, number | null][] // item, hours out, about not sold, menu price
  customers: { all: number; new: number; newRev: number; back: number; backRev: number; lapsed: number; regulars: number }
  top: [string | null, string, number, number][] // name, phone, orders, spent
  lateDays: [string, number, number, number][]; lateOrders: [string, string, string, string, number][] // day, order, received, started, minutes
  events: { name: string; units: number; orders: number; items: [string, number][] }[]; shop: { units: number; orders: number; items: [string, number][] }
}
// one item's time out of stock in the period. A spell: went off at (null = before the period), came back at (null = still out), minutes out inside the period
export type StockRow = { item: string; times: number; min: number; spells: [number | null, number | null, number][] }

/** Items switched out of stock in the period, from the stock log (owner, 2026-12-13: "add the items switched out of stock
 *  in the weekly report", then "add how many times and date and time"): per item, how many times it was switched off in
 *  the period, the minutes out inside the period, and each spell with its times; longest out first.
 *  `from` / `end` are Iraq days as UTC numbers, as in index.ts. An item that was already out when the period began counts
 *  from the period's start; one still out counts up to now. The log began on 12 Dec 2026: nothing is known before it. */
// deno-lint-ignore no-explicit-any
export async function stockOut(db: { from: (t: string) => any }, branch: string, from: number, end: number, now = Date.now()): Promise<StockRow[]> {
  const IRAQ = 3 * 3600e3
  const a = from - IRAQ, z = end - IRAQ, b = Math.min(z, now)
  const { data } = await db.from('stock_log').select('item,went,at').eq('branch', branch).gte('at', new Date(a - 35 * 86400e3).toISOString()).lt('at', new Date(z).toISOString()).order('at').limit(5000)
  type S = { off: number | null; row: StockRow }
  const m = new Map<string, S>()
  const close = (s: S, on: number | null) => {
    const start = Math.max(s.off!, a), stop = on ?? b
    if (stop > start) { const min = Math.round((stop - start) / 60000); s.row.min += min; s.row.spells.push([s.off! >= a ? s.off : null, on, min]) }
    s.off = null
  }
  for (const r of (data ?? []) as { item: string; went: string; at: string }[]) {
    const t = Date.parse(r.at), s: S = m.get(r.item) ?? { off: null, row: { item: r.item, times: 0, min: 0, spells: [] } }
    if (r.went === 'off') { if (s.off === null) s.off = t; if (t >= a) s.row.times++ }
    else if (s.off !== null) { if (t > a) close(s, t); else s.off = null }
    m.set(r.item, s)
  }
  for (const s of m.values()) if (s.off !== null) close(s, null)
  return [...m.values()].map((s) => s.row).filter((r) => r.spells.length).sort((x, y) => y.min - x.min || y.times - x.times)
}

const iqd = (n: number) => Math.round(n).toLocaleString('en-US')
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-')
const change = (a: number, b: number) => (a ? `${b >= a ? '+' : ''}${Math.round(((b - a) / a) * 100)}%` : '-')
const REASON: Record<string, string> = { customer: 'Customer asked', other: 'Other (typed by staff)', area: 'Outside the area', unreachable: 'No answer', closed: 'Branch closed', stock: 'Out of stock', paused: 'Orders paused' }
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`
const dayLabel = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export async function buildReport(d: Figures, fonts: [Uint8Array, Uint8Array]) {
  const NAVY = rgb(0.13, 0.19, 0.42), INK = rgb(0.12, 0.12, 0.18), MUTED = rgb(0.42, 0.44, 0.5), LINE = rgb(0.86, 0.87, 0.9), SOFT = rgb(0.95, 0.96, 0.98), ORANGE = rgb(0.91, 0.51, 0.23), WHITE = rgb(1, 1, 1), PALE = rgb(0.85, 0.88, 0.96), RED = rgb(0.7, 0.16, 0.12)
  const RTL = /[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const reg = await doc.embedFont(fonts[0], { subset: true })
  const bold = await doc.embedFont(fonts[1], { subset: true })
  const W = 595, H = 842, M = 36, CW = W - 2 * M
  let page!: PDFPage, y = 0
  type Opt = { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' | 'center' }
  // one line; Arabic / Kurdish is shaped by fontkit, number and Latin runs inside it are laid out right to left
  const text = (raw: string | number, x: number, yy: number, { size = 9, f = reg, color = INK, align = 'left' }: Opt = {}) => {
    const t = String(raw).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    const w = f.widthOfTextAtSize(t, size)
    let at = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    if (!RTL.test(t)) return page.drawText(t, { x: at, y: yy, size, font: f, color })
    for (const run of t.split(/([0-9A-Za-z+][0-9A-Za-z.,:/+-]*)/).filter(Boolean).reverse()) { page.drawText(run, { x: at, y: yy, size, font: f, color }); at += f.widthOfTextAtSize(run, size) }
  }
  const newPage = () => {
    page = doc.addPage([W, H]); y = H - M
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: NAVY })
    text(d.footer, W - M, 18, { size: 7.5, color: MUTED, align: 'right' })
    text(`Page ${doc.getPageCount()}`, M, 18, { size: 7.5, color: MUTED })
  }
  const need = (h: number) => { if (y - h < M + 16) newPage() }
  const section = (t: string, room = 46) => { need(room); y -= 6; text(t, M, y - 11, { size: 11.5, f: bold, color: NAVY }); y -= 17; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: LINE }); y -= 12 }
  type Col = [number, boolean]
  const rows = (lines: string[][], cols: Col[]) => {
    lines.forEach((cells, i) => {
      need(16)
      if (i % 2) page.drawRectangle({ x: M, y: y - 4, width: CW, height: 15, color: SOFT })
      cols.forEach(([x, right], c) => text(cells[c], x, y, { size: 8.5, align: right ? 'right' : 'left' }))
      y -= 15
    })
    y -= 4
  }
  const head = (labels: string[], cols: Col[]) => { need(32); cols.forEach(([x, right], c) => text(labels[c], x, y, { size: 7.5, f: bold, color: MUTED, align: right ? 'right' : 'left' })); y -= 14 }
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
  // The weekly report's added sections, on pages of their own after the report itself (owner, 2026-12-18)
  const TAG: Record<string, string> = { tasty: 'Delicious', quick: 'Quick', friendly: 'Friendly staff', packed: 'Well packed', slow: 'Took too long', temp: 'Not hot / cold enough', missing: 'Something missing', wrong: 'Wrong item', ok: 'No problem', sad: 'Disappointed', sooner: 'Tell me sooner next time', alt: 'Offer me something else', call: 'Please call me' }
  const drawExtra = (x: Extra) => {
    const note = (t: string) => { need(14); text(t, M, y, { size: 7.8, color: MUTED }); y -= 14 }
    const line = (t: string, b = false) => { need(16); text(t, M, y, { size: 9, f: b ? bold : reg }); y -= 16 }
    const c4: Col[] = [[M + 4, false], [M + 290, true], [M + 400, true], [W - M - 4, true]]
    const c2: Col[] = [[M + 4, false], [M + 300, true]]
    newPage()

    section('Customer ratings', 120)
    if (x.ratings.rated || x.ratings.tags.length || x.ratings.comments.length) {
      line(x.ratings.rated ? `${x.ratings.avg} out of 5, from ${x.ratings.rated} customer${x.ratings.rated === 1 ? '' : 's'} who rated.` : 'No customer gave a star rating.', true)
      if (x.ratings.rated) bars(x.ratings.dist.map(([r, n]) => [`${r} star${r > 1 ? 's' : ''}`, n, `${n}`]))
      if (x.ratings.tags.length) { head(['What customers ticked', 'Times'], c2); rows(x.ratings.tags.map(([t, n]) => [TAG[t] ?? t, String(n)]), c2) }
      if (x.ratings.comments.length) {
        head(['Comments', ''], c2)
        for (const [code, kind, r, c, nm, ph] of x.ratings.comments) {
          need(32)
          text(`${nm || '-'} · ${ph || '-'} · order #${code ?? '-'} · ${kind === 'cancelled' ? 'cancelled order' : r ? `${r} star${r > 1 ? 's' : ''}` : 'no rating'}`, M + 4, y, { size: 8.5, f: bold }); y -= 13
          const words = `"${c.replace(/\s+/g, ' ').trim()}"`.split(' ')
          let ln = ''
          for (const w of words) { if (ln && reg.widthOfTextAtSize(`${ln} ${w}`, 8.5) > CW - 8) { need(13); text(ln, M + 4, y, { size: 8.5 }); y -= 12; ln = w } else ln = ln ? `${ln} ${w}` : w }
          need(17); text(ln, M + 4, y, { size: 8.5 }); y -= 17
        }
        y -= 2
      }
    } else line('No customer left a rating or a comment.')

    section('Sales missed while out of stock', 110)
    const lost = x.lost.filter((l) => l[2] >= 0.5)
    if (lost.length) {
      note('An estimate: what each item usually sells in the same hours of the week (average of the 4 weeks before), for the hours it was out.')
      head(['Item', 'Hours out', 'About not sold', 'At menu price IQD'], c4)
      rows(lost.map(([n, h, u, p]) => [n, `${Math.round(h)} h`, `${Math.round(u)}`, p ? iqd(Math.round(u) * p) : '-']), c4)
      line(`About ${iqd(lost.reduce((n, l) => n + Math.round(l[2]), 0))} items, ${iqd(lost.reduce((n, l) => n + Math.round(l[2]) * (l[3] ?? 0), 0))} IQD at menu price.`, true)
      if (x.lost.length > lost.length) note(`${x.lost.length - lost.length} more item${x.lost.length - lost.length === 1 ? ' was' : 's were'} out but usually sell under one in those hours.`)
    } else line(x.lost.length ? 'Items were out of stock, but only in hours when they usually sell under one.' : 'No item was out of stock.')

    section('New and returning customers', 90)
    const c = x.customers
    head(['', 'Customers', 'Share', 'Spent IQD'], c4)
    rows([['Ordered for the first time', String(c.new), pct(c.new, c.all), iqd(c.newRev)], ['Came back', String(c.back), pct(c.back, c.all), iqd(c.backRev)]], c4)
    line(`${c.lapsed} of ${c.regulars} regulars (3 orders or more) have not ordered for 14 days or longer.`, true)

    section('Late orders', 130)
    note('Late = waited over 10 minutes from received to preparing, as staff tapped it.')
    head(['Day', 'Orders timed', 'Late', 'Middle wait'], c4)
    rows(x.lateDays.map(([dd, n, l, m]) => [dayLabel(dd), String(n), `${l} (${pct(l, n)})`, `${m} min`]), c4)
    if (x.lateOrders.length) {
      const cO: Col[] = [[M + 4, false], [M + 200, false], [M + 330, true], [M + 430, true], [W - M - 4, true]]
      head(['Each late order: day', 'Order', 'Received', 'Started', 'Waited'], cO)
      rows(x.lateOrders.slice(0, 40).map(([dd, code, r, p, m]) => [dayLabel(dd), `#${code}`, r, p, m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`]), cO)
      if (x.lateOrders.length > 40) note(`and ${x.lateOrders.length - 40} more late orders.`)
    } else line('No order waited over 10 minutes.')

    section('Events and Mars Shop', 110)
    const cE: Col[] = [[M + 4, false], [M + 300, true], [W - M - 4, true]]
    for (const e of x.events) {
      need(40)
      text(`${e.name}: ${e.units} item${e.units === 1 ? '' : 's'} in ${e.orders} order${e.orders === 1 ? '' : 's'}`, M, y, { size: 9, f: bold }); y -= 15
      if (e.items.length) rows(e.items.map(([n, u]) => [n, String(u), pct(u, e.units)]), cE); else y -= 3
    }
    if (!x.events.length) line('No event was switched on.')
    line(`Mars Shop: ${x.shop.units} item${x.shop.units === 1 ? '' : 's'} in ${x.shop.orders} order${x.shop.orders === 1 ? '' : 's'}.`, true)
    if (x.shop.items.length) rows(x.shop.items.map(([n, u]) => [n, String(u), pct(u, x.shop.units)]), cE)

    section('Top customers', 190)
    if (x.top.length) {
      const cP: Col[] = [[M + 4, false], [M + 250, false], [M + 400, true], [W - M - 4, true]]
      head(['Name', 'Phone', 'Orders', 'Spent IQD'], cP)
      rows(x.top.map(([n, ph, o, sp]) => [n || '-', ph, String(o), iqd(sp)]), cP)
    } else line('No orders.')
  }
  const closing = () => {
    need(14)
    text(`Test orders left out. Questions: Mars CoffeeHouse ${d.branch}${d.phone ? `, ${d.phone}` : ''}. Made automatically on ${d.made}.`, M, Math.max(y, M + 14), { size: 7.5, color: MUTED })
  }
  newPage()

  text('Mars CoffeeHouse', M, y - 14, { size: 18, f: bold, color: NAVY })
  text(d.kind === 'weekly' ? 'Weekly report' : 'Monthly report', M, y - 33, { size: 12 })
  text(d.branch, W - M, y - 14, { size: 18, f: bold, color: ORANGE, align: 'right' })
  text(d.period, W - M, y - 33, { size: 10, align: 'right' })
  y -= 54

  const boxes = [['Orders', `${d.sold}`, `delivery ${d.delivery}, pickup ${d.pickup}`], ['Revenue', iqd(d.revenue), 'IQD, gifts not counted'], ['Average order', d.sold ? iqd(d.revenue / d.sold) : '-', 'IQD'], ['Cancelled', `${d.cancel.n}`, `${pct(d.cancel.n, d.sold + d.cancel.n)} of orders placed`]]
  const bw = (CW - 24) / 4
  boxes.forEach(([k, v, sub], i) => {
    const x = M + i * (bw + 8), last = i === 3
    page.drawRectangle({ x, y: y - 56, width: bw, height: 56, color: last ? NAVY : SOFT, borderColor: last ? NAVY : LINE, borderWidth: 0.8 })
    text(k, x + 9, y - 15, { size: 8, color: last ? PALE : MUTED })
    text(v, x + 9, y - 34, { size: 14, f: bold, color: last ? WHITE : INK })
    text(sub, x + 9, y - 47, { size: 6.8, color: last ? PALE : MUTED })
  })
  y -= 68

  const cG: Col[] = [[M + 4, false], [M + 290, true], [M + 400, true], [W - M - 4, true]]
  section('Sales growth')
  if (d.compare) {
    text(`Compared with ${d.compare.label}${d.compare.perDay ? ', average per day because that period was shorter' : ''}.`, M, y, { size: 7.8, color: MUTED })
    y -= 14
    head(['', 'Before', 'Now', 'Change'], cG)
    rows(d.compare.sales.map(([k, a, b]) => [k, iqd(a), iqd(b), change(a, b)]), cG)
    section('Items growing', 110)
    if (d.compare.up.length) { head(['Item', 'Before', 'Now', 'Change'], cG); rows(d.compare.up.map(([k, a, b]) => [k, iqd(a), iqd(b), change(a, b)]), cG) } else { text('No main item grew.', M, y, { size: 9 }); y -= 18 }
    section('Items dropping', 60)
    if (d.compare.down.length) { head(['Item', 'Before', 'Now', 'Change'], cG); rows(d.compare.down.map(([k, a, b]) => [k, iqd(a), iqd(b), change(a, b)]), cG) } else { text('No main item dropped.', M, y, { size: 9 }); y -= 18 }
  } else { text('No earlier period to compare with.', M, y, { size: 9 }); y -= 18 }

  if (d.kind === 'monthly') {
    section('Revenue each day', 170)
    const chartH = 110, base = y - chartH, gap = CW / d.days.length, max = Math.max(...d.days.map((x) => x[2]), 1)
    d.days.forEach(([day, , r], i) => {
      const x = M + i * gap + gap * 0.14, w = gap * 0.72, h = (r / max) * (chartH - 18)
      page.drawRectangle({ x, y: base, width: w, height: Math.max(1, h), color: r === max ? ORANGE : NAVY })
      if (d.days.length <= 12) text(`${Math.round(r / 1000)}k`, x + w / 2, base + h + 4, { size: 7.5, align: 'center' })
      text(Number(day.slice(8)), x + w / 2, base - 11, { size: 6.5, color: MUTED, align: 'center' })
    })
    page.drawLine({ start: { x: M, y: base }, end: { x: W - M, y: base }, thickness: 0.6, color: LINE })
    y = base - 24
    const cW: Col[] = [[M + 4, false], [M + 225, true], [M + 325, true], [M + 415, true], [W - M - 4, true]]
    section('Each week', 110)
    head(['Week (Saturday to Friday)', 'Orders', 'Revenue IQD', 'Average', 'Cancelled'], cW)
    rows(d.weeks.map(([lab, n, r, c]) => [lab, String(n), iqd(r), n ? iqd(r / n) : '-', `${c} (${pct(c, n + c)})`]), cW)
  } else {
    section('Each day', 150)
    bars(d.days.map(([day, n, r]) => [dayLabel(day), r, `${iqd(r)} IQD · ${n} orders`]))
  }
  const sorted = [...d.days].sort((a, b) => b[2] - a[2])
  if (sorted.length) {
    need(16)
    text(`Best day: ${dayLabel(sorted[0][0])}, ${iqd(sorted[0][2])} IQD.  Quietest day: ${dayLabel(sorted[sorted.length - 1][0])}, ${iqd(sorted[sorted.length - 1][2])} IQD.`, M, y, { size: 8.5, f: bold })
    y -= 14
  }

  section('Busiest hours', 100)
  bars(d.hours.filter(([, n]) => n >= (d.kind === 'weekly' ? 5 : 15)).map(([h, n]) => [`${hour(h)} to ${hour(h + 1)}`, n, `${n} orders`]))

  const cA: Col[] = [[M + 4, false], [M + 300, true]]
  section('Best sellers', 190)
  head(['Item', 'Sold'], cA)
  rows(d.top.map(([n, q]) => [n, iqd(q)]), cA)
  section('Lowest sellers', 100)
  rows(d.low.map(([n, q]) => [n, iqd(q)]), cA)

  if (d.stock) {
    const cS: Col[] = [[M + 4, false], [M + 258, true], [M + 352, true], [M + 446, true], [W - M - 4, true]]
    const dur = (min: number) => (min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${Math.floor(min / 1440)} d${Math.floor((min % 1440) / 60) ? ` ${Math.floor((min % 1440) / 60)} h` : ''}`)
    const at = (t: number) => new Date(t + 3 * 3600e3).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
    const lines = d.stock.flatMap((r) => r.spells.map(([off, on, min], i) => [i ? '' : r.item, i ? '' : `${r.times ? `${r.times} time${r.times > 1 ? 's' : ''}` : 'already out'}, ${dur(r.min)}`, off === null ? 'before this period' : at(off), on === null ? 'still out' : at(on), dur(min)]))
    section('Out of stock', 90)
    if (lines.length) {
      text('Each time an item was switched out of stock, from the stock log, in Iraq time. Time out counts only the time inside this period.', M, y, { size: 7.8, color: MUTED })
      y -= 14
      head(['Item', 'Times, total out', 'Went off', 'Came back', 'Time out'], cS)
      rows(lines.slice(0, 60), cS)
      if (lines.length > 60) { text(`and ${lines.length - 60} more switches. The Stock log in the dashboard has them all.`, M, y, { size: 8.5, color: MUTED }); y -= 16 }
    } else { text('No item was switched out of stock.', M, y, { size: 9 }); y -= 18 }
  }

  section('Combos and offers')
  text(`Combos were ${d.combos.n} of ${d.sold} orders (${pct(d.combos.n, d.sold)}), ${iqd(d.combos.rev)} IQD, ${pct(d.combos.rev, d.revenue)} of revenue.`, M, y, { size: 9 })
  y -= 18

  section('Cancellations', 120)
  text(`${d.cancel.n} orders, ${iqd(d.cancel.lost)} IQD of orders not completed.`, M, y, { size: 9, f: bold, color: RED })
  y -= 15
  const cB: Col[] = [[M + 4, false], [M + 300, true], [W - M - 4, true]]
  if (d.reasons.length) { head(['Reason', 'Orders', 'Share'], cB); rows(d.reasons.map(([r, n]) => [REASON[r] ?? r, String(n), pct(n, d.cancel.n)]), cB) }

  section('Gifts and discounts')
  text(`${d.gifts} free gifts · ${d.disc.n} discounts, ${iqd(d.disc.amt)} IQD off.`, M, y, { size: 9 })
  y -= 18

  section('Delivery companies', 100)
  const cC: Col[] = [[M + 4, false], [M + 210, true], [M + 330, true], [W - M - 4, true]]
  head(['Company', 'Orders', 'Collected IQD', 'To Mars IQD'], cC)
  rows(d.companies.map(([c, n, col, mars]) => [c || 'No company set', String(n), iqd(col), iqd(mars)]), cC)

  section('Customers')
  text(`${d.customers.all} different customers. ${d.customers.twice} of them (${pct(d.customers.twice, d.customers.all)}) ordered more than once.`, M, y, { size: 9 })
  y -= 18

  section('Service speed', 80)
  const cD: Col[] = [[M + 4, false], [W - M - 4, true]]
  rows([['Waiting: received to preparing, middle order', d.wait === null ? '-' : `${d.wait} min`], ['Preparing: preparing to done, middle order', d.prep === null ? '-' : `${d.prep} min`], ['Orders that waited over 10 minutes', `${d.over10} of ${d.timed} (${pct(d.over10, d.timed)})`]], cD)
  text('Road time is left out: staff mark orders delivered in batches, so it would not be true.', M, y, { size: 7.8, color: MUTED })
  y -= 18

  if (d.extra) drawExtra(d.extra)
  closing()
  return await doc.save()
}
