// The owner's posters for Home's event sections (2026-12-12: "use this photo for creamy line, when user presses on it
// then show the creamy line items, same for christmas collection"). An event whose English name matches gets its poster
// in place of the heading; a tap on it shows the event's items under it, another tap hides them.
// TEST COPY ONLY until Mars confirms (owner: "put that only for test site, don't push until we get a confirmation from
// their side"): www.marscoffeehouse.com keeps the sections as they were. To go live, make POSTERS_ON true.
import type { EventX } from './staff/store'
import { mediaUrl } from './menuAdmin'

export const POSTERS_ON = typeof location !== 'undefined' && !/(^|\.)marscoffeehouse\.com$/.test(location.hostname)
const POSTERS: { match: RegExp; img: string; bg: string }[] = [
  { match: /creamy/i, img: '/assets/featured/poster-creamy-line.jpg', bg: '#ffffff' },
  { match: /christmas/i, img: '/assets/featured/poster-christmas.jpg', bg: '#14285c' },
]
/** the poster that came with the site for an event of this name (Creamy Line, Christmas), if any */
export const builtInPoster = (ev: EventX) => POSTERS.find((p) => p.match.test(ev.name.en))
// Since 2026-12-12 staff upload an event's poster themselves (Dashboard → Events) and may switch it off; an event without
// its own keeps the one that came with the site for its name. Still shown on the test copy only (POSTERS_ON).
export const posterOf = (ev: EventX): { img: string; bg: string } | undefined => {
  if (!POSTERS_ON || ev.noPoster) return undefined
  return ev.poster ? { img: mediaUrl(ev.poster), bg: '#ffffff' } : builtInPoster(ev)
}
