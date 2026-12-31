import { iqd, localPhone } from '../account'
import type { Order } from '../account'
import { groupLines } from '../orders'
import { ALL_ITEMS } from '../menu'
import { itemState } from '../menuAdmin'

/*
 * The order receipt for the counter's receipt printer (owner, 2026-10-23: "print the receipt of the order as soon as
 * the order arrives"). Laid out for 80 mm paper (it also prints fine on A4): logo, branch, number and time, how the
 * order is fulfilled, the customer, the lines (combos grouped), the note, the address, the total and how it is paid. (No "location shared" line: owner, 2026-10-24.)
 * Since 2026-12-22 (staff's video beside the till's own receipt: the thin serif print was faint and hard to read) it is set in
 * a heavy sans-serif, larger, with solid rules and the logo in solid black; the item lines are the largest text after the number.
 * It is printed from a hidden frame so the dashboard itself never changes. A browser shows its print window each
 * time; to print without it, the counter's Chrome is started with --kiosk-printing (see HANDOFF).
 */
export interface ReceiptText {
  branch: string
  dir: 'ltr' | 'rtl'
  when: string // date and time the order was placed
  how: string // Delivery / Pickup
  scheduled?: string // "Scheduled for …" / "Arriving at …"
  customer: string
  combo: (n: number) => string
  more?: string // the heading of items added from the menu after the combos (2026-10-28)
  note: string
  deliverTo: string
  pay: string
  fee?: string
  thanks: string
}

/** an order line with its size as a letter (owner, 2026-12-22: "when the customer selects size as 12 oz or 14 oz or 16 oz,
 *  in the printed receipt type it as S and M for the staff to easily recognise it"): the item's first size is S, its
 *  second M (only S and M: owner, 2026-12-22). Only a bracket that is one of that item's own sizes changes, so "Turkey Sandwich (Lightly
 *  Spiced)" and a one-size item stay as they are; so does a line whose item is no longer on the menu. */
const LETTERS = ['S', 'M']
export function sizeLetter(line: string): string {
  for (const m of line.matchAll(/ \(([^()]+)\)/g)) {
    const name = line.slice(0, m.index)
    const i = ALL_ITEMS.find((x) => x.name === name && (x.sizes?.length ?? 0) > 1)?.sizes?.indexOf(m[1]) ?? -1
    if (i >= 0 && LETTERS[i]) return `${name} (${LETTERS[i]})${line.slice(m.index! + m[0].length)}`
  }
  return line
}

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function receiptHtml(o: Order, L: ReceiptText): string {
  const phone = localPhone(o.delivery?.phone ?? o.customer?.phone ?? '')
  const gs = groupLines(o.items)
  // one block per item with its amount at the end of the line (owner, 2026-12-22: "separate each item, type each one's
  // price"); a combo's own price stands on its heading line, and its picks show only what they add to it
  const priceOf: Record<string, number> = Object.fromEntries(Object.entries(o.linePrices ?? {}).map(([k, v]) => [k.replace(/ · Combo \d+( ×\d+)$/, '$1'), v]))
  // Erbil's slips carry the item's Kurdish name from the branch's menu, in brackets after the name and its size
  // (owner, 2026-12-31: "add the kurdish name to online order slips too"). No Kurdish name on the menu = as before.
  const named = (x: string): string => {
    const line = sizeLetter(x)
    if ((o.branch ?? 'erbil') !== 'erbil') return esc(line)
    const end = / · |\s*×\d+\s*$/.exec(line)?.index ?? line.length
    const head = x.slice(0, / · |\s*×\d+\s*$/.exec(x)?.index ?? x.length)
    const ku = (itemState(head, 'erbil') ?? itemState(head.replace(/ \([^()]+\)$/, ''), 'erbil'))?.names?.ku?.trim()
    return ku ? `${esc(line.slice(0, end))} <bdi>(${esc(ku)})</bdi>${esc(line.slice(end))}` : esc(line)
  }
  const row = (x: string, plus = false) => { const p = priceOf[x]; return `<div class="it"><span>${named(x)}</span>${p ? `<b class="ltr">${plus ? '+' : ''}${iqd(p)}</b>` : ''}</div>` }
  const offerRow = o.offer ? `<div class="it"><span>${esc(o.offer.name)} ×${o.offer.count ?? 1}</span><b class="ltr">${iqd(o.offer.price * (o.offer.count ?? 1))}</b></div>` : ''
  const lines = offerRow + gs.map((g) => `${g.combo ? `<p class="combo">${esc(L.combo(g.combo))}</p>` : L.more && gs.some((x) => x.combo) ? `<p class="combo">${esc(L.more)}</p>` : ''}${g.lines.map((x) => row(x, !!g.combo || (!!o.offer && gs.length === 1))).join('')}`).join('')
  return `<!doctype html><html dir="${L.dir}"><head><meta charset="utf-8"><title>#${esc(o.id)}</title><style>
@page { size: 80mm auto; margin: 4mm; }
* { box-sizing: border-box; }
body { margin: 0; width: 72mm; font: 600 15px/1.35 Arial, 'Segoe UI', 'Cairo', 'Vazirmatn', Tahoma, sans-serif; color: #000; }
.c { text-align: center; } img { display: block; width: 46mm; margin: 0 auto 2mm; filter: brightness(0); }
h1 { font-size: 26px; font-weight: 800; margin: 2mm 0 0; letter-spacing: 0.5px; } .big { font-size: 19px; font-weight: 800; }
hr { border: 0; border-top: 2px solid #000; margin: 2.5mm 0; }
p { margin: 0.8mm 0; }
.it { display: flex; justify-content: space-between; align-items: flex-start; gap: 3mm; padding: 1.8mm 0; border-bottom: 1px dashed #000; font-size: 18px; font-weight: 700; line-height: 1.25; }
.it:last-of-type { border-bottom: 0; } .it b { white-space: nowrap; font-weight: 800; }
.combo { font-size: 16px; font-weight: 800; margin-top: 1.5mm; } .note { border: 2px solid #000; padding: 1.5mm 2mm; margin-top: 2mm; font-size: 16px; }
.total { font-size: 24px; font-weight: 800; } .ltr { direction: ltr; unicode-bidi: embed; }
</style></head><body>
<div class="c"><img src="${location.origin}/assets/logo.png" alt=""><p>${esc(L.branch)}</p>
<h1 class="ltr">#${esc(o.id)}</h1><p>${esc(L.when)}</p></div>
<hr><p class="big">${esc(L.how)}</p>${L.scheduled ? `<p class="big">${esc(L.scheduled)}</p>` : ''}
${o.customer ? `<p>${esc(L.customer)}: <b>${esc(o.customer.name)}</b></p>` : ''}${phone ? `<p class="ltr">${esc(phone)}</p>` : ''}
<hr>${lines}${o.note ? `<p class="note"><b>${esc(L.note)}:</b> ${esc(o.note)}</p>` : ''}
${o.delivery?.address ? `<hr><p><b>${esc(L.deliverTo)}:</b></p><p>${esc(o.delivery.address)}</p>` : ''}
<hr><p class="total"><span class="ltr">${iqd(o.total)} IQD</span></p><p>${esc(L.pay)}${L.fee ? ` · ${esc(L.fee)}` : ''}</p>
<hr><p class="c">${esc(L.thanks)}</p>
</body></html>`
}

// one print window at a time: several orders arriving together print one after the other
let queue: Promise<void> = Promise.resolve()

// Inside one of the Mars apps the app prints the page itself, on the Sunmi's built-in printer (MarsAndroid.printHtml).
// The staff app also catches the hidden frame's print() below, but the till (Mars POS) shows this screen inside a frame of
// its own page, where that catch cannot reach, so receipts did not print there (owner, 2026-12-26). Asking the app
// directly works in both.
type AppBridge = { printHtml?: (html: string, title: string) => void }
const appBridge = (): AppBridge | undefined => (window as unknown as { MarsAndroid?: AppBridge }).MarsAndroid

export function printReceipt(o: Order, L: ReceiptText): Promise<void> {
  queue = queue.then(() => new Promise<void>((done) => {
    const app = appBridge()
    if (app?.printHtml) {
      try { app.printHtml(receiptHtml(o, L), `Mars ${o.id}`) } catch { /* the app could not take it: nothing else to try in a WebView */ }
      setTimeout(done, 2000) // room for the printer between two receipts
      return
    }
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    document.body.appendChild(frame)
    const finish = () => { setTimeout(() => { frame.remove(); done() }, 500) }
    const doc = frame.contentDocument!
    doc.open(); doc.write(receiptHtml(o, L)); doc.close()
    const go = () => {
      const w = frame.contentWindow!
      w.addEventListener('afterprint', finish, { once: true })
      w.focus(); w.print()
      setTimeout(finish, 60000) // in case afterprint never comes
    }
    // print once the logo (and fonts) have loaded, so it is on the paper
    const img = doc.querySelector('img')
    if (img && !img.complete) { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }) } else go()
  }))
  return queue
}
