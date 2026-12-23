import { Component } from 'react'
import type { ReactNode } from 'react'

/* The page's safety net (2026-12-23). Before, one unexpected value anywhere (a menu row, a saved order, a setting) took
 * the whole page down to a blank white screen, for customers and for the staff tablet alike. Now the error stops here:
 * a short message in the site's three languages and a button that loads the page again. It reads no translations and
 * no storage, since either may be what failed. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { console.error('[page] stopped by an error:', error) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f3f5fa', color: '#203469', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ maxWidth: 420 }}>
          <img src="/assets/logo.png" alt="Mars CoffeeHouse" style={{ width: 180, maxWidth: '60%', marginBottom: 20 }} />
          <p style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700 }}>Something went wrong. Please load the page again.</p>
          <p dir="rtl" style={{ margin: '0 0 6px', fontSize: 17 }}>حدث خطأ. يرجى إعادة تحميل الصفحة.</p>
          <p dir="rtl" style={{ margin: '0 0 20px', fontSize: 17 }}>هەڵەیەک ڕوویدا. تکایە پەڕەکە دووبارە بار بکەوە.</p>
          <button type="button" onClick={() => location.reload()} style={{ border: 0, borderRadius: 999, padding: '12px 28px', background: '#203469', color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
            Reload · إعادة التحميل · بارکردنەوە
          </button>
        </div>
      </div>
    )
  }
}
