// Fees (Dashboard → Website since 2026-12-12; the branch's own numbers are feesFor in staff/store.ts). What the code
// did before, and still does for a branch that saved nothing: Erbil (owner, 2026-12-11: "500 service fee always, if the
// order is under 6000 add delivery fee, if exceeds 6000 only service fee without delivery fee"), Kirkuk free delivery
// from 6,000 IQD of the Christmas Collection. The database sets the same service fee on every order
// (supabase/migrations/20261212000200_service_fee_from_settings.sql).
import { iqd } from './account'

/** a sentence written with "6,000" in it, with the branch's own amount instead */
export const withFrom = (text: string, from: number) => text.replace(/6,000|٦٬٠٠٠|٦،٠٠٠/, iqd(from))
