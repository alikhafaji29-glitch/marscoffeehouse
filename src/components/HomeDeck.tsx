import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { onOpenBarista, onOpenBuild, openCombo } from '../bus'
import { XmasFlow } from './XmasFlow'
import { useLang } from '../i18n'
import type { TKey } from '../i18n'
import { MENU } from '../menu'
import type { Deal, MenuItem } from '../menu'
import { activeEvents, cotdFor, feesFor, homeFor, positiveOffer, useStaff, xmasFor, xmasHours } from '../staff/store'
import type { HomeSec } from '../staff/store'
import { siteText } from '../siteText'
import { siteUrl } from '../menuAdmin'
import { settingsFor } from '../staff/store'
import type { SlideId } from '../staff/store'
import type { EventX } from '../staff/store'
import { mediaUrl, nameOf, photoOf, photoStyle } from '../menuAdmin'
import { SEASON } from '../seasonCards'
import { shopItems } from '../shop'
import { posterOf } from '../eventPosters'
import { CoffeeOfTheDay } from './CoffeeOfTheDay'
import { PositiveHoursMark } from './PositiveHoursMark'
import { FEATURES } from '../features'
import { useCountdown, LUNCH_HOURS } from './useCountdown'
import { clockNow } from '../clock'
import { MoodDialog } from './MoodAsk'
import { periodOf } from './MoodGame'
import { MoodJourney } from './MoodJourney'
import { BaristaJourney } from './BaristaJourney'
import type { Cat } from './BaristaJourney'
import { SidePanel } from './SidePanel'
import { PHOTOS } from '../photos'
import { Logo } from './Header'
import { useS } from '../staff/strings'
import { iqd } from '../account'
import { festive } from '../christmas'

// Build Your Drink card photo: a finished iced build in the Mars cup (the builder's last frame)
const BUILD_PHOTO = '/assets/featured/build.jpg'

/*
 * Home = a deck of full-screen slides (after the Blank Street app the owner sent, 2026-09-10):
 * welcome / Positive Hours (cream) → Lunch Hours (photo) → new & seasonal drinks → Your Mood Drink →
 * Shop (Mars products) → coffee Mars is proud of → brand + locations. Each slide: eyebrow, big
 * headline, one pill button, bottom-start.
 */
const item = (name: string) => MENU.flatMap((c) => c.items).find((i) => i.name === name && !i.hidden) // not when the branch does not sell it

// short descriptions for the side panel, by menu item name
const DESC: Record<string, TKey> = {
  'Lemon-Mint Mojito': 'descLemonMint', 'Mango with Orange Smoothie': 'descSmoothie', 'Nutella Milkshake': 'descNutella',
  'Strawberry Milkshake': 'descStrawberry', 'Pistachio Milkshake': 'descPistachio', 'Lotus Milkshake': 'descLotus',
}

// Demo products from the owner's photos; prices are placeholders until Mars confirms (TODO B)
/* Build Your Drink asks how (owner, 2026-09-27): from your mood (the mood game) or be the barista (the drink builder) */
function BuildAsk({ onClose, onMood, onBarista }: { onClose: () => void; onMood: () => void; onBarista: () => void }) {
  const { t } = useLang()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.classList.add('build-ask-open')
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('build-ask-open') }
  }, [onClose])
  return (
    <div className="build-ask" role="dialog" aria-modal="true" aria-labelledby="build-ask-q" onClick={onClose}>
      <div className="build-ask-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="build-ask-close" aria-label={t('close')} onClick={onClose}>×</button>
        <h2 id="build-ask-q">{t('buildAskQ')}</h2>
        <div className="build-ask-options">
          <button type="button" className="build-ask-opt" onClick={onMood} autoFocus>
            <img src={PHOTOS.mood} alt="" draggable={false} />
            <span className="build-ask-text"><b>{t('buildAskMood')}</b><small>{t('buildAskMoodSub')}</small></span>
          </button>
          <button type="button" className="build-ask-opt" onClick={onBarista}>
            <img src={BUILD_PHOTO} alt="" draggable={false} />
            <span className="build-ask-text"><b>{t('buildAskBarista')}</b><small>{t('buildAskBaristaSub')}</small></span>
          </button>
        </div>
      </div>
    </div>
  )
}


/*
 * A row of cards that drifts right-to-left on its own and follows the finger: a native horizontal
 * scroller (so flicks and drags just work) nudged forward by requestAnimationFrame; a touch, drag or
 * wheel pauses the drift for a few seconds. The content is rendered twice so the loop is seamless.
 */
/* Positive Hours background: the owner's reel clips, one after another, crossfaded, muted, looping.
 * Two stacked <video>s: while one plays, the other is loaded with the next clip. Phones get the
 * portrait crops, wide screens the full-frame versions; reduced motion keeps the photo.
 * Since 2026-12-06 one reel (owner's "ساندويش حلوم مينا": the Mars bag, a halloumi sandwich and an iced coffee outside);
 * the wide cut is the portrait reel centred over a blurred copy of itself. */
const HOURS_CLIPS_PHONE = ['/assets/featured/hours-reel-hd.mp4']
const HOURS_CLIPS_WIDE = ['/assets/featured/hours-reel-hd-wide.mp4']
const HOURS_POSTER_PHONE = '/assets/featured/hours-reel-hd.jpg'
const HOURS_POSTER_WIDE = '/assets/featured/hours-reel-hd-wide.jpg'
// Lunch Hours (owner, 2026-09-27): the owner's lunch reel; the phone cut follows the food shot by shot, the mute icon is blurred
const LUNCH_CLIPS_PHONE = ['/assets/featured/lunch-hours.mp4']
const LUNCH_CLIPS_WIDE = ['/assets/featured/lunch-hours-wide.mp4']
const LUNCH_POSTER_PHONE = '/assets/featured/lunch-hours.jpg'
const LUNCH_POSTER_WIDE = '/assets/featured/lunch-hours-wide.jpg'
// Positive Hours when it has ended (pre-order): the owner's full flat-lay photo, Instagram's carousel arrow removed
const PREORDER_PHOTO = '/assets/featured/positive-hours-preorder.jpg'
// Lunch Hours after 17:00 (pre-order): the owner's wrapped-sandwich photo, Instagram's arrows and dots removed
const LUNCH_PREORDER_PHOTO = '/assets/featured/lunch-preorder.jpg'
// after both windows close (17:00-7:30): the owner's iced-coffee pour reel (portrait, 2026-09-28), every burned-in text,
// the logo and the Instagram icons painted out frame by frame. Phones play it full screen; desktop centres it over a blurred copy
// since 2026-10-22 the owner's IMG_0068 (coffee poured over ice, 8.6 s); the wide cut = the portrait clip over a blurred copy
const NIGHT_CLIPS_PHONE = ['/assets/featured/night-pour.mp4']
const NIGHT_CLIPS_WIDE = ['/assets/featured/night-pour-wide.mp4']
// Kirkuk's Christmas Collection, 4:00 pm - 12:00 am (owner's "christmas edition video_1", 2026-12-08; christmas.ts): the reel
// carries its own words, the wide cut is it centred over a blurred copy; the poster is its title frame (5 s)
const XMAS_CLIPS_PHONE = ['/assets/featured/christmas-reel.mp4']
const XMAS_CLIPS_WIDE = ['/assets/featured/christmas-reel-wide.mp4']
function HoursVideo({ poster, phone = HOURS_CLIPS_PHONE, wide = HOURS_CLIPS_WIDE }: { poster: string; phone?: string[]; wide?: string[] }) {
  const [list] = useState(() => (window.matchMedia('(max-width: 760px)').matches ? phone : wide))
  // the photo alone for reduced motion, and on a data-saver or 2G connection (2026-12-23): the clips are 1 to 3 MB
  const [still] = useState(() => { const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection; return window.matchMedia('(prefers-reduced-motion: reduce)').matches || !!c?.saveData || /(^|-)2g$/.test(c?.effectiveType ?? '') })
  const [front, setFront] = useState(0) // which of the two players is visible
  const [srcs, setSrcs] = useState<[string, string]>([list[0], list[1 % list.length]])
  const next = useRef(2 % list.length)
  const refs = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)]
  const ended = (i: number) => {
    if (i !== front) return
    const other = 1 - i
    refs[other].current?.play().catch(() => {})
    setFront(other)
    // the player that just finished loads the clip after the one now playing
    setSrcs((s) => { const copy: [string, string] = [...s] as [string, string]; copy[i] = list[next.current]; return copy })
    next.current = (next.current + 1) % list.length
  }
  // React does not reflect `muted` to the attribute; browsers only allow silent autoplay when it is there
  const arm = (el: HTMLVideoElement | null, i: number) => { (refs[i] as React.MutableRefObject<HTMLVideoElement | null>).current = el; if (el) { el.muted = true; el.setAttribute('muted', ''); el.defaultMuted = true } }
  useEffect(() => {
    const kick = () => { const v = refs[0].current; if (v && v.paused && front === 0) v.play().catch(() => {}) }
    kick()
    document.addEventListener('visibilitychange', kick)
    window.addEventListener('touchstart', kick, { passive: true, once: true })
    return () => { document.removeEventListener('visibilitychange', kick); window.removeEventListener('touchstart', kick) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (still) return <img className="bg" src={poster} alt="" />
  return (
    <>
      <img className="bg" src={poster} alt="" />
      {[0, 1].map((i) => (
        <video key={i} ref={(el) => arm(el, i)} className={'bg bg-video' + (front === i ? ' on' : '')} src={srcs[i]} muted autoPlay={i === 0} playsInline preload={i === front ? 'auto' : 'metadata'} disablePictureInPicture onEnded={() => ended(i)} />
      ))}
    </>
  )
}

/* A top slide's background: the branch's own video or photo when staff uploaded one (Dashboard → Website, 2026-12-12),
 * else the site's reel. The tall cut on phones, the wide one on computers; one alone serves both. */
function SlideBg({ id, poster, phone, wide }: { id: SlideId; poster: string; phone?: string[]; wide?: string[] }) {
  const own = settingsFor().slides?.[id]
  const narrow = window.matchMedia('(max-width: 760px)').matches
  const m = narrow ? own?.phone ?? own?.wide : own?.wide ?? own?.phone
  if (!m) return <HoursVideo poster={poster} phone={phone} wide={wide} />
  if (m.kind === 'image') return <img className="bg" src={mediaUrl(m.src)} alt="" draggable={false} />
  const src = siteUrl(m.src)
  return <HoursVideo key={src} poster={m.poster ? mediaUrl(m.poster) : poster} phone={[src]} wide={[src]} />
}

/* New this season / Mars Shop: a native horizontal scroller the customer moves by finger (or wheel);
 * it does not move on its own (owner, 2026-09-12: "only through touch scrolling"). */
function Track({ children }: { children: React.ReactNode }) {
  return <div className="fav-track" dir="ltr">{children}</div>
}


export function HomeDeck({ onOrder, onPick }: { onOrder: () => void; onPick: (item: MenuItem, o?: { checkout?: boolean; deal?: Deal }) => void }) {
  const { t, lang } = useLang()
  const u = useS()
  const { customerBranch } = useStaff()
  const offer = positiveOffer() // staff dashboard → Offers: its hours (useCountdown reads them), price and switch
  const offerOn = offer?.active !== false
  const cotd = cotdFor()
  const cotdItems = cotd.items.map(item).filter((x): x is MenuItem => !!x)
  const count = useCountdown()
  const active = count.active && offerOn
  // while Positive Hours runs, the menu's Order now (band + its header copy) is hidden: the slide's own Order now leads
  // to the combo (owner, 2026-10-22); a body class so the header, outside this component, follows it too
  useEffect(() => { document.body.classList.toggle('ph-on', active); return () => document.body.classList.remove('ph-on') }, [active])
  const text = count.text
  const offerText = t('offerText').replace(/5,500|٥٥٠٠/, iqd(offer?.price ?? 5500))
  const lunchClock = useCountdown(LUNCH_HOURS) // 12:00-17:00
  const lunch = FEATURES.lunchHours ? lunchClock : { active: false, text: '' } // hidden for launch (features.ts)
  const xmasClock = useCountdown(xmasHours(customerBranch)) // the branch's own hours (Dashboard → Website)
  const [xmasOpen, setXmasOpen] = useState(false) // the Christmas Collection window (XmasFlow)
  const xmas = xmasClock.active && festive() && xmasFor(customerBranch).on
  const fees = feesFor(customerBranch)
  const home = homeFor(customerBranch) // the sections' order and the ones switched off (Dashboard → Website)
  // the Christmas reel: no Order now to the menu in the band or the header either (owner, 2026-12-08), as Positive Hours
  useEffect(() => { document.body.classList.toggle('xmas-on', xmas); return () => document.body.classList.remove('xmas-on') }, [xmas])
  const [moodOpen, setMoodOpen] = useState(false)
  const [journey, setJourney] = useState(false) // the Based On Your Mood pop-up
  const [buildAsk, setBuildAsk] = useState(false) // Build Your Drink: mood or barista?
  const [barista, setBarista] = useState<Cat | true | false>(false) // Be the barista: true = the categories, or one game (Community "Make this")
  useEffect(() => onOpenBarista((g) => { if (FEATURES.barista) setBarista(g as Cat) }), [])
  // Build Your Drink asks "from your mood, or be the barista?"; with the barista games hidden it is the mood game straight away
  const startBuild = () => (FEATURES.barista ? setBuildAsk(true) : setJourney(true))
  useEffect(() => onOpenBuild(startBuild), []) // the header / sections Build Your Drink links
  // the side panel: a season item (menu item + its card)
  const [panel, setPanel] = useState<{ kind: 'item'; item: MenuItem; img: string; title: string } | null>(null)
  const openItem = (it: MenuItem, img: string, title: string) => setPanel({ kind: 'item', item: it, img, title })
  // the New Season cards: the branch's active event's items, each with its picture (staff's, else the campaign photo
  // that came with the site, else its menu photo) and its name in the customer's language
  // several events may run since 2026-12-10 (owner: "allow more than 1 event"): one section each, in the dashboard's order
  const evs = activeEvents()
  const seasonCards = (ev: EventX | undefined = evs[0]) => {
    if (!ev) return []
    return ev.items.map((n) => {
      const it = item(n)
      if (!it) return null
      const base = SEASON.find((f) => f.names.includes(n)), own = ev.photos?.[n]
      return { it, title: nameOf(it.name, lang), img: (own ? mediaUrl(own) : base?.img ?? photoOf(it.name)) ?? '', plain: !own && !base, bg: own ? '#f1ede7' : base?.bg ?? '#fff' }
    }).filter((c): c is NonNullable<typeof c> => !!c)
  }
  // "You might also like" in an item's side panel: the other cards of the same event (it listed the site's first three
  // campaign cards whatever the event held; owner, 2026-11-23: "it still shows the old new season")
  // a sock from Mars Shop suggests the other socks (2026-12-10); an event's item, the other items of its event
  const shopCards = () => shopItems().map((it) => ({ it, title: nameOf(it.name, lang), img: photoOf(it.name) ?? '' }))
  const related = (except: string) => (shopCards().some((c) => c.title === except) ? shopCards() : evs.map((e) => seasonCards(e)).find((cs) => cs.some((c) => c.title === except)) ?? seasonCards()).filter((c) => c.title !== except).slice(0, 3).map((c) => ({ title: c.title, img: c.img, onClick: () => openItem(c.it, c.img, c.title) }))
  // any other item's panel offers the socks as a gift instead of "You might also like" (owner, 2026-12-10: "put a phrase
  // that refers to gift someone, and put the socks as options"); a sock's own panel still shows the other socks
  const giftSocks = (except: string) => (shopCards().some((c) => c.title === except) ? [] : shopCards().filter((c) => !c.it.soldOut).map((c) => ({ title: c.title, img: c.img, onClick: () => openItem(c.it, c.img, c.title) })))
  const [posterOpen, setPosterOpen] = useState<string[]>([]) // the events whose poster was tapped: their items show (eventPosters.ts)
  const shop = shopItems() // Mars Shop: the branch's socks from the menu (2026-12-10)

  const hoursSlide = (
    <section key={'hours-' + (active ? 'live' : 'pre')} className={'slide slide-photo' + (active ? ' live' : '')} id="hours" aria-labelledby="hours-title" style={{ background: '#d9c9b0' }}>
      {/* after 12:00 (pre-order) the owner's flat-lay photo instead of the video (owner, 2026-09-27) */}
      {active ? <SlideBg id="positive" poster={window.matchMedia('(max-width: 760px)').matches ? HOURS_POSTER_PHONE : HOURS_POSTER_WIDE} /> : <img className="bg" src={PREORDER_PHOTO} alt="" draggable={false} />}
      <div className="slide-text">
        <p className="eyebrow count" dir="auto">{active ? <>{t('offerEndsIn')} <b dir="ltr">{text}</b></> : <>{t('startsAgainAt')} <b dir="ltr">{text}</b></>}</p>
        <h2 className="slide-title" id="hours-title"><PositiveHoursMark /></h2>
        <p className="slide-sub">{active ? offerText : t('preOrderHint')}</p>
        {/* straight into the combo: sandwich, drink, then name / number / address (owner, 2026-10-12) */}
        <button type="button" className="pill soft" onClick={() => openCombo('positive')}>{active ? t('orderNow') : t('preOrder')}</button>
      </div>
    </section>
  )
  // lunch.active: the reel + Order now at the top; after 17:00: the pre-order version (photo + countdown) under Mars Shop
  const lunchSlide = (
    <section key={'lunch-' + (lunch.active ? 'live' : 'pre')} className={'slide slide-photo slide-lunch' + (lunch.active ? ' live' : '')} id="lunch" aria-labelledby="lunch-title" style={{ background: '#c9a77a' }}>
      {lunch.active
        ? <HoursVideo poster={window.matchMedia('(max-width: 760px)').matches ? LUNCH_POSTER_PHONE : LUNCH_POSTER_WIDE} phone={LUNCH_CLIPS_PHONE} wide={LUNCH_CLIPS_WIDE} />
        : <img className="bg" src={LUNCH_PREORDER_PHOTO} alt="" draggable={false} />}
      <div className="slide-text">
        {!lunch.active && <p className="eyebrow count" dir="auto">{t('startsAgainAt')} <b dir="ltr">{lunch.text}</b></p>}
        <h2 className="slide-title" id="lunch-title">Lunch Hours</h2>
        {!lunch.active && <p className="slide-sub">{t('preOrderHint')}</p>}
        <button type="button" className="pill soft" onClick={onOrder}>{lunch.active ? t('headerOrder') : t('preOrder')}</button>
      </div>
    </section>
  )
  const nightSlide = (
    <section key="night" className="slide slide-photo slide-night" id="night" aria-label="Mars CoffeeHouse" style={{ background: '#2a120a' }}>
      <SlideBg id="night" poster={window.matchMedia('(max-width: 760px)').matches ? '/assets/featured/night-pour.jpg' : '/assets/featured/night-pour-wide.jpg'} phone={NIGHT_CLIPS_PHONE} wide={NIGHT_CLIPS_WIDE} />
    </section>
  )
  // Kirkuk 16:00-24:00 in the season: the Christmas Collection reel; Order now opens the collection's window (XmasFlow)
  const xmasSlide = (
    <section key="xmas" className="slide slide-photo slide-xmas live" id="christmas" aria-label="The Christmas Collection" style={{ background: '#13285c' }}>
      <SlideBg id="xmas" poster={window.matchMedia('(max-width: 760px)').matches ? '/assets/featured/christmas-reel.jpg' : '/assets/featured/christmas-reel-wide.jpg'} phone={XMAS_CLIPS_PHONE} wide={XMAS_CLIPS_WIDE} />
      <div className="slide-text">
        {fees.freeOn && fees.freeFrom > 0 && <p className="slide-sub">{siteText('xmasFreeDelivery', lang).replace('{n}', iqd(fees.freeFrom))}</p>}
        <button type="button" className="pill soft" onClick={() => setXmasOpen(true)}>{t('orderNow')}</button>
      </div>
    </section>
  )
  // the top slide: Positive Hours (7:30-12:00), Lunch Hours (12:00-17:00), Kirkuk's Christmas reel (16:00-24:00), then the
  // night reel until 7:30 (owner, 2026-09-27; 2026-12-08)
  const hero = active ? hoursSlide : lunch.active ? lunchSlide : xmas ? xmasSlide : nightSlide

  const sections: Record<HomeSec, ReactNode> = {
    /* 3. New this season: full-bleed photos drifting right-to-left under a fixed title; a tap orders.
       The branch's active event (dashboard → Events) decides it since 2026-11-23: its items are the cards, each with
       the picture staff uploaded for it, else the campaign photo that came with the site, else its menu photo; the
       heading and the small line above it are the event's when staff typed them. */
    events: evs.map((ev, k) => {
        const cards = seasonCards(ev)
        if (!cards.length) return null
        // the first keeps the old anchor (#seasonal links); the others their own; a second event's heading is its name
        const poster = posterOf(ev), shown = !poster || posterOpen.includes(ev.id)
        const evName = ev.name[lang] || ev.name.en
        return (
          <section key={ev.id} className={'slide slide-fav season-ev' + (poster && !shown ? ' has-poster' : '')} id={k ? 'seasonal-' + ev.id : 'seasonal'} aria-labelledby={'fav-title-' + ev.id}>
            {poster && !shown ? (
              // the poster alone; a tap swaps it for the items, with no way back to the poster (owner, 2026-12-12)
              <button type="button" className="ev-poster" style={{ background: poster.bg }} aria-expanded={false} aria-labelledby={'fav-title-' + ev.id}
                onClick={() => setPosterOpen((l) => [...l, ev.id])}>
                <img src={poster.img} alt="" draggable={false} loading="lazy" decoding="async" />
                <span className="sr-only" id={'fav-title-' + ev.id}>{evName}</span>
                <span className="pill soft small ev-poster-cta">{t('posterSee')}</span>
              </button>
            ) : (
            <div className="slide-text fav-head">
              <p className="eyebrow">{ev.eyebrow?.[lang] || ev.eyebrow?.en || t('coffeeEyebrow')}</p>
              <h2 className="slide-title" id={'fav-title-' + ev.id}>{ev.title?.[lang] || ev.title?.en || evName /* every event's own name, the first too (owner, 2026-12-12); it was "New this season" */}</h2>
            </div>
            )}
            {shown && <Track>
              <div className="fav-set">
                {cards.map(({ it, title, img, plain, bg }) => {
                  // plain = no campaign picture: the menu photo on white, as Coffee of the day does
                  const open = () => openItem(it, img, title)
                  return (
                    <article className={'fav-card season-card light' + (plain ? ' menu-pic' : '')} key={it.name} style={{ background: bg }} onClick={open}>
                      {img && <img src={img} alt="" draggable={false} loading="lazy" decoding="async" style={plain ? photoStyle(it.name) : undefined} />}
                      <div className="fav-card-text season-text">
                        <h3>{title}</h3>
                        <button type="button" className="season-plus" aria-label={`${t('orderNow')} ${title}`} onClick={(e) => { e.stopPropagation(); open() }}>
                          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </Track>}
          </section>
        )
      }),
    /* Mars Shop, above Coffee of the day since 2026-12-12 (owner: "put mars shop above coffee of the day"; on since 2026-12-10): the branch's socks from the menu, laid out like the event sections; a tap
       opens the item to order. The old sample products (chocolate box, bouquet, teddy) are gone. */
    shop: FEATURES.shop && shop.length > 0 && (
        <section className="slide slide-fav season-ev" id="shop" aria-labelledby="shop-title">
          <div className="slide-text fav-head">
            <p className="eyebrow">{t('shopEyebrow')}</p>
            <h2 className="slide-title" id="shop-title">{t('shopTitle')}</h2>
          </div>
          <Track>
            <div className="fav-set">
              {shop.map((it) => {
                const title = nameOf(it.name, lang), img = photoOf(it.name) ?? ''
                const open = () => openItem(it, img, title)
                return (
                  <article className="fav-card season-card light menu-pic" key={it.name} style={{ background: '#fff' }} onClick={open}>
                    {img && <img src={img} alt="" draggable={false} loading="lazy" decoding="async" style={photoStyle(it.name)} />}
                    <div className="fav-card-text season-text">
                      <div><h3>{title}</h3>{(() => { const p = Array.isArray(it.price) ? it.price[0] : it.price; return p ? <p className="shop-price" dir="ltr">{iqd(p)} IQD</p> : null })()}</div>
                      <button type="button" className="season-plus" aria-label={`${t('orderNow')} ${title}`} onClick={(e) => { e.stopPropagation(); open() }}>
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          </Track>
        </section>
      ),
    /* Coffee of the day (owner, 2026-10-23): a slide like New this season with Mars' photos (CoffeeOfTheDay.tsx) */
    cotd: <CoffeeOfTheDay items={cotdItems} onPick={onPick} Shelf={Track} />,
    /* 4. Your Mood Drink */
    /* 4. Build Your Drink + Based On Your Mood: two 16:9 photo cards framed by white strokes (owner, 2026-09-25) */
    /* 4. Build Your Drink: ONE card (owner, 2026-09-27); a tap asks: build it from your mood, or be the barista */
    build: (
      <section className="slide slide-duo slide-build-one" id="mood-home" data-period={periodOf(clockNow().getHours())}>
        <article className="duo-card duo-build" onClick={startBuild}>
          {/* the Your Mood Drink photo (owner, 2026-09-28) */}
          <img src={PHOTOS.mood} alt="" draggable={false} />
          <div className="duo-text">
            <h2>{t(FEATURES.barista ? 'cardBuild' : 'sectionsMood')}</h2>
            <button type="button" className="pill soft small" onClick={(e) => { e.stopPropagation(); startBuild() }}>{t('moodStart')}</button>
          </div>
        </article>
      </section>
    ),
  }

  return (
    <div className={'deck' + (hero ? '' : ' no-hero')} id="top">
      {/* Christmas and New Year (owner, 2026-12-02: "add them to website, the website should look like this"): a string
          of lights across the top of the first screen and a gift at its bottom corner. Pictures only (no clicks), and
          they come off by themselves after FESTIVE_UNTIL. They sit behind the words (owner: "the light is in front of
          'it is a great day for positive energy'"): before the order band and the first slide, on a lower layer. */}
      {hero && festive() && !xmas && (
        <>
          <img className="festive-lights" src="/assets/art/drops.png" alt="" aria-hidden="true" draggable={false} loading="lazy" decoding="async" />
          <img className="festive-gift" src="/assets/art/gift.png" alt="" aria-hidden="true" draggable={false} loading="lazy" decoding="async" />
        </>
      )}
      {/* 1. Order band under the header, like Starbucks (owner, 2026-09-25): a line and an Order now pill that opens the menu */}
      <div className="order-band">
        {/* not over Kirkuk's Christmas reel (owner, 2026-12-08: "remove it when this promotion plays") */}
        {!xmas && <p>{siteText('greatDay', lang)}</p>}
        <a className="pill band-pill" href="#menu">{t('headerOrder')}</a>
      </div>
      {/* 2. Positive Hours while it runs (7:30-12:00); once it ends, Lunch Hours takes the top and Positive Hours moves under Mars Shop (owner, 2026-09-27) */}
      {hero}
      {xmasOpen && <XmasFlow onClose={() => setXmasOpen(false)} />}

      {/* The sections under the top slide, in the branch's order, without the ones switched off (Dashboard → Website,
          owner 2026-12-12: "we need more control on staff page"). Until staff change it: the events, Mars Shop, Coffee of
          the day, Build Your Drink. */}
      {home.order.filter((x) => !home.off.includes(x)).map((x) => <Fragment key={x}>{sections[x]}</Fragment>)}

      {/* after 12:00 Positive Hours (pre-order) sits here: under Mars Shop, above the locations (owner, 2026-09-27) */}
      {!active && offerOn && hoursSlide}
      {/* Lunch Hours pre-order (wrapped-sandwich photo) sits here whenever lunch is not running:
          during Positive Hours (owner, 2026-09-27) and after 17:00 */}
      {FEATURES.lunchHours && !lunch.active && lunchSlide}

      {/* 6. brand + locations */}
      <section className="slide slide-brand" id="about">
        <div className="brand-logo"><Logo /></div>
        <p className="brand-line">{t('footer')}</p>
        {/* phones: the menu (its list of sections) from the end of the home page (owner, 2026-10-28: "the main page button
            should show this page"; it first opened every section at once, and sat at the end of the menu too) */}
        <a className="menu-show-all home-show-all" href="#menu">{u('menuShowAll')}</a>
        {/* the two placeholder branch cards ("coming soon") are out until Mars gives the addresses and hours (2026-10-23) */}
        <div id="locations" />
        <p className="brand-copy">© Mars CoffeeHouse</p>
      </section>
      {moodOpen && <MoodDialog onPick={onPick} onClose={() => setMoodOpen(false)} />}
      {journey && <MoodJourney onPick={onPick} onWords={() => setMoodOpen(true)} onClose={() => setJourney(false)} />}
      {barista && <BaristaJourney start={barista === true ? undefined : barista} onClose={() => setBarista(false)} />}
      {buildAsk && <BuildAsk onClose={() => setBuildAsk(false)} onMood={() => { setBuildAsk(false); setJourney(true) }} onBarista={() => { setBuildAsk(false); setBarista(true) }} />}

      {panel?.kind === 'item' && (
        <SidePanel
          title={panel.title}
          img={panel.img}
          desc={DESC[panel.item.name] ? t(DESC[panel.item.name]) : ''}
          primary={t('orderNow')}
          onPrimary={() => { const it = panel.item; setPanel(null); onPick(it, { checkout: true }) }} // New this season: after Add to order, checkout (owner, 2026-09-28)
          related={giftSocks(panel.title).length ? giftSocks(panel.title) : related(panel.title)}
          relatedTitle={giftSocks(panel.title).length ? siteText('giftSocks', lang) : undefined}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  )
}
