// The owner's posters for Home's event sections (2026-12-12: "use this photo for creamy line, when user presses on it
// then show the creamy line items, same for christmas collection"). An event whose English name matches gets its poster
// in place of the heading; a tap on it shows the event's items under it, another tap hides them.
// TEST COPY ONLY until Mars confirms (owner: "put that only for test site, don't push until we get a confirmation from
// their side"): www.marscoffeehouse.com keeps the sections as they were. To go live, make POSTERS_ON true.
import type { EventX } from './staff/store'

export const POSTERS_ON = typeof location !== 'undefined' && !/(^|\.)marscoffeehouse\.com$/.test(location.hostname)
const POSTERS: { match: RegExp; img: string; bg: string }[] = [
  { match: /creamy/i, img: '/assets/featured/poster-creamy-line.jpg', bg: '#ffffff' },
  { match: /christmas/i, img: '/assets/featured/poster-christmas.jpg', bg: '#14285c' },
]
export const posterOf = (ev: EventX) => (POSTERS_ON ? POSTERS.find((p) => p.match.test(ev.name.en)) : undefined)
