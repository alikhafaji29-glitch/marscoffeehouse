// Erbil (owner, 2026-12-11: "500 service fee always, if the order is under 6000 add delivery fee, if exceeds 6000 only
// service fee without delivery fee"): every order pays the service fee, delivery or pickup; a delivery whose items come to
// FREE_DELIVERY_FROM or more is delivered free, under that the usual delivery fee is added (the driver collects it, as before).
// The database sets the same service fee (supabase/migrations/20261211000200_order_service_fee_check.sql): change both together.
export const SERVICE_FEE = 500
export const FREE_DELIVERY_FROM = 6000
