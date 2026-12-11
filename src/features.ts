/*
 * What the site shows at launch (owner's walk-through, 2026-10-13). A part switched off here is hidden everywhere
 * (its slide, its links in the header and the sections menu, the ways into it) but not deleted: set it back to
 * true and it returns as it was.
 */
export const FEATURES = {
  lunchHours: false, // the Lunch Hours slide (12:00 to 17:00) and its pre-order slide
  shop: true, // Mars Shop on Home: the Mars socks from the menu (on since 2026-12-10)
  barista: false, // Be the barista: the six drink-making games. The mood game stays.
  wallet: false, // the wallet in the account (balance, top-ups) and "Pay with wallet" at checkout: demo money
  gifts: false, // Surprise Your Friend (#gift), gift cards, Gifts for you, gift links
  community: false, // the Mars Community screen, its links, the account's posts card and "Rate this" after the mood words box
}
