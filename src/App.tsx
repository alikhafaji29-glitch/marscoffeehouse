import { onCheckout, onOpenCombo, openBuild } from './bus'
import { ComboFlow } from './components/ComboFlow'
import { TimeChanger } from './components/TimeChanger'
import { Suspense, lazy, useEffect, useState } from 'react'
import { Header } from './components/Header'
import { HomeDeck } from './components/HomeDeck'
import { MenuSection } from './components/MenuSection'
import { Community } from './components/Community'
import { OrderModal } from './components/OrderModal'
import { ItemScreen } from './components/ItemScreen'
import { CartBar, CartModal } from './components/Cart'
import { TrackBar } from './components/TrackBar'
import { AccountScreen } from './components/AccountScreen'
import { GiftLanding } from './components/GiftLanding'
import { offersFor, useStaff } from './staff/store'
import { FEATURES } from './features'
import { CartProvider } from './cart'
import { BranchPicker } from './components/BranchPicker'
import { FeedbackPrompt } from './components/FeedbackPrompt'
import { SurveyPrompt } from './components/SurveyPrompt'
import { useMenuVersion } from './menuAdmin'
import type { Deal, MenuItem } from './menu'

/*
 * One page on desktop; on phones the same sections behave like app screens:
 * the URL hash picks the screen (#menu, #community, #account, else home; old #build links open Build Your Drink;
 * the mood question lives on the Home slide #mood-home since 2026-09-13)
 * and the header's Order now / Home pill (the bottom tab bar is gone, owner 2026-09-14) switches between them. Anchors inside the home screen
 * (#hours, #about, #locations) still scroll there.
 */
export type View = 'home' | 'menu' | 'community' | 'account' | 'staff'
const VIEWS: View[] = ['menu', 'community', 'account', 'staff']
const GIFT = 'gift' // #gift: the Menu screen in "send a drink to a friend" mode
// anchors inside the home deck: a link to one of these from another screen goes home first
const HOME_ANCHORS = ['hours', 'lunch', 'night', 'seasonal', 'mood-home', 'shop', 'about', 'locations']
const isPhone = () => window.matchMedia('(max-width: 760px)').matches
const viewFromHash = (): View => {
  const h = location.hash.replace('#', '')
  if (h === 'mood') { history.replaceState(null, '', '#mood-home'); return 'home' } // old links to the removed Mood screen
  if (h === GIFT) return 'menu'
  if (h === 'community' && !FEATURES.community) return 'home' // hidden for launch (features.ts)
  if (h === 'join') return 'account' // Join now: the account screen on the new-customer (code) step
  return (VIEWS as string[]).includes(h) ? (h as View) : 'home'
}

// the staff dashboard is most of the site's code and only staff open it: it loads when asked for (2026-12-23), so a
// customer's phone no longer downloads it with the menu
const StaffScreen = lazy(() => import('./staff/StaffScreen').then((m) => ({ default: m.StaffScreen })))

export default function App() {
  useMenuVersion() // staff price / stock changes redraw the site
  useStaff() // and so do the dashboard's events, offers, item details and order settings
  const [orderOpen, setOrderOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [sheetItem, setSheetItem] = useState<MenuItem | null>(null)
  const [sheetDeal, setSheetDeal] = useState<Deal | undefined>() // opened from Coffee of the day: its fixed price
  const [sheetToCheckout, setSheetToCheckout] = useState(false) // opened from New this season: Add to order goes on to checkout
  const [view, setView] = useState<View>(viewFromHash)
  const [gift, setGift] = useState(() => FEATURES.gifts && location.hash === '#' + GIFT)
  const openOrder = () => setOrderOpen(true)
  useEffect(() => onCheckout(() => setCartOpen(true)), []) // the mood game's Order it goes straight to checkout
  useEffect(() => { if (location.hash === '#build') openBuild() }, []) // old links to the removed soda builder screen
  // an offer's combo order: from the Positive Hours slide, or from the offer's own link (#positive-hours)
  const [combo, setCombo] = useState('')
  useEffect(() => onOpenCombo(setCombo), [])
  useEffect(() => {
    const fromLink = () => { const o = offersFor().find((x) => x.active && x.slug && '#' + x.slug === location.hash); if (o) setCombo(o.id) }
    fromLink()
    window.addEventListener('hashchange', fromLink)
    return () => window.removeEventListener('hashchange', fromLink)
  }, [])
  // desktop is one long page: a link that opens the site on a section (#menu, #community, #account, #gift, #join)
  // scrolls there once React has drawn it (the browser's own jump happens before the section exists)
  useEffect(() => {
    if (isPhone()) return
    const h = location.hash.replace('#', '')
    const id = h === GIFT ? 'menu' : h === 'join' ? 'account' : h
    if (!(VIEWS as string[]).includes(id)) return
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' }), 300)
    return () => clearTimeout(t)
  }, [])

  // the header sits over the hero in white; on app screens it needs navy (see styles.css body[data-view])
  useEffect(() => {
    document.body.dataset.view = view
  }, [view])

  useEffect(() => {
    const onHash = () => {
      const v = viewFromHash()
      setView(v)
      setGift(FEATURES.gifts && location.hash === '#' + GIFT)
      if (!isPhone()) return
      const id = location.hash.replace('#', '')
      // a screen switch starts at the top (after React has shown the screen); an anchor inside the
      // home screen scrolls to it instead
      const settle = () => {
        const target = v === 'home' && id && id !== 'top' ? document.getElementById(id) : null
        if (target) target.scrollIntoView({ block: 'start', behavior: 'instant' })
        else window.scrollTo({ top: 0, behavior: 'instant' })
      }
      setTimeout(settle, 0)
      setTimeout(settle, 60)
    }
    // on phones, links to a screen switch without the browser's own anchor jump
    const onClick = (e: MouseEvent) => {
      if (!isPhone() || e.defaultPrevented) return
      const a = (e.target as HTMLElement).closest?.('a[href^="#"]') as HTMLAnchorElement | null
      if (!a) return
      const id = a.getAttribute('href')!.slice(1)
      if (!(VIEWS as string[]).includes(id) && id !== GIFT && id !== 'join' && id !== 'top' && !HOME_ANCHORS.includes(id)) return
      e.preventDefault()
      history.pushState(null, '', '#' + id)
      window.dispatchEvent(new HashChangeEvent('hashchange')) // App and Header both listen
    }
    window.addEventListener('hashchange', onHash)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('click', onClick)
    }
  }, [])

  if (view === 'staff') return <Suspense fallback={null}><StaffScreen /></Suspense>
  return (
    <CartProvider basket={gift ? 'gift' : 'order'}>
      <a className="skip-link" href="#menu">Skip to menu</a>
      <Header />
      <TimeChanger />
      <main data-view={view}>
        <div className="screen screen-home">
          <HomeDeck onOrder={openOrder} onPick={(it, o) => { setSheetToCheckout(!!o?.checkout); setSheetDeal(o?.deal); setSheetItem(it) }} />
        </div>
        <div className="screen screen-menu">
          <MenuSection onPick={(it) => { setSheetDeal(undefined); setSheetItem(it) }} gift={gift} />
        </div>
        {FEATURES.community && (
          <div className="screen screen-community">
            <Community />
          </div>
        )}
        <div className="screen screen-account">
          <AccountScreen />
        </div>
      </main>
      {FEATURES.gifts && <GiftLanding />}
      <TrackBar />
      <CartBar onOpen={() => setCartOpen(true)} />
      {sheetItem && <ItemScreen item={sheetItem} gift={gift} deal={sheetDeal} onClose={() => setSheetItem(null)} onAdded={sheetToCheckout ? () => { setSheetToCheckout(false); setCartOpen(true) } : undefined} />}
      {cartOpen && (
        <CartModal
          onClose={() => setCartOpen(false)}
          onCheckout={() => {
            setCartOpen(false)
            setOrderOpen(true)
          }}
        />
      )}
      {orderOpen && <OrderModal onClose={() => setOrderOpen(false)} />}
      {combo && <ComboFlow offerId={combo} onClose={() => setCombo('')} />}
      <BranchPicker />
      <FeedbackPrompt />
      {/* the lentil soup survey stays on the test copy until the owner says otherwise (2026-12-10: "test site only") */}
      {!/(^|\.)marscoffeehouse\.com$/.test(location.hostname) && <SurveyPrompt />}
    </CartProvider>
  )
}
