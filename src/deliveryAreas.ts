/* Kirkuk's delivery areas and what each costs to deliver to, from the Baghdad Road branch (the delivery company's
 * price list, "تسعيرة التوصيل حسب المناطق", given by the owner on 2026-12-25): 80 areas in three bands.
 * A typed address cannot be trusted to name its area (measured on 1,542 past orders: under half name one), so the
 * customer picks the area at checkout; the name goes to the delivery company exactly as written here. */
export interface Area { name: string; fee: number }
const band = (fee: number, names: string): Area[] => names.split('|').map((name) => ({ name, fee }))
const KIRKUK: Area[] = [
  ...band(1000, 'طريق بغداد|غرناطة|حي المعلمين|شارع القدس|حي البعث|تسعين|أوف كركوك|المحافظة القديمة|ساحة الاحتفالات|كراج بغداد|الخضراء'),
  ...band(2000, 'حي الواسطي|حي عدن|حي حزيران|واحد آذار|الأسرى والمفقودين|حي النصر|الحي العسكري|القادسية|الحرية|روناكي|حي الوحدة|العروبة|دوميز|رأس دوميز|حمزلي|المعارض|ساحة الطيران|الإسكان|آزادي|قصب خانة|المصلى|الشورجة|كراج الشمال|رحيم آوا|الممدودة|شقق صدام|مستشفى الشفاء|مستشفى دار الحكمة|مستشفى الجمهوري|مستشفى الأطفال|مستشفى آزادي|المطار|رأس الجسر|شارع الجمهورية|شارع الأطباء|الكورنيش|غرفة التجارة|القورية|الحديديين|الألماس|قلعة كركوك|مودرن ستي|شارع المحافظة|المحافظة الجديدة|منطقة 55|حي بدر|الفيلق|تبة|دروازة|مجمع مدينتي|شركة طارق|ألفين دار|عرفة|باروتخانة'),
  ...band(3000, 'شوراو|بنجا علي|العمل الشعبي|صيادة|كوباني|القادسية الأولى|العمليات|سيطرة حزيران|مجمعات الحولي|الحي الصناعي|كيوان|فلكة تكريت|سيكانيان|مرور جيمن|كلية القلم'),
]
export const AREA_FEES = [1000, 2000, 3000] as const
/** the customer's choice when their area is not in the list: no area is kept, staff set the fee */
export const AREA_OTHER = '-'

/** a branch's delivery areas; none = the branch has no list and checkout asks for none */
export const areasFor = (branch: string | undefined): Area[] => (branch === 'kirkuk' ? KIRKUK : [])
export const areaFee = (branch: string | undefined, name: string | undefined): number | undefined => areasFor(branch).find((a) => a.name === name)?.fee

/** a name or an address as it is compared: no marks, one form of each letter, no "ال" before a word */
export const plain = (s: string): string => s.toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىیێ]/g, 'ي').replace(/[ؤۆ]/g, 'و').replace(/ئ/g, 'ي').replace(/ک/g, 'ك').replace(/ە/g, 'ه').replace(/ڕ/g, 'ر').replace(/ڵ/g, 'ل')
  .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[^\u0621-\u064Aa-z0-9پچژگڤ]+/g, ' ').trim()
  .replace(/(^| )ال/g, '$1')
const key = (name: string) => plain(name).replace(/^حي /, '')

/** the areas whose name holds what was typed, the list's order kept */
export function searchAreas(branch: string | undefined, typed: string): Area[] {
  const q = key(typed)
  const all = areasFor(branch)
  return q ? all.filter((a) => key(a.name).includes(q)) : all
}
/** the one area a typed address names, when it names exactly one; a suggestion only, the customer confirms it */
export function guessArea(branch: string | undefined, address: string): Area | undefined {
  const a = ` ${plain(address)} `
  if (a.trim().length < 3) return undefined
  const hits = areasFor(branch).filter((x) => a.includes(` ${key(x.name)} `))
  // a longer name wins over a shorter one inside it (القادسية الأولى over القادسية)
  const top = hits.filter((x) => !hits.some((y) => y !== x && ` ${key(y.name)} `.includes(` ${key(x.name)} `)))
  return top.length === 1 ? top[0] : undefined
}
