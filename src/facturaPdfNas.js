// Facturi emise: legarea PDF-ului (re)generat de rândul facturii.
// Containerul de sincronizare NAS ia rândurile cu pdf_path nenul și nas_synced = false, scrie fișierul pe NAS, apoi pune
// nas_synced = true + nas_path. Un PDF refăcut (același număr sau număr nou) trebuie deci să pună înapoi nas_synced = false,
// altfel pe NAS rămâne PDF-ul vechi. nas_path NU se atinge: îl rescrie containerul.
// Rezultatul update-ului se verifică (L01/L02/L05): eroare sau 0 rânduri = PDF nelegat → fără „PDF generat”, fără email automat.
// CAS (L01/L03, review #1504 r1): legarea se face DOAR dacă rândul are încă versiunea (updated_at) întoarsă de salvarea din care
// s-a generat PDF-ul; altă salvare între timp (altă fereastră / alt coleg) = 0 rânduri = conflict, fără succes și fără email.

// { ok:true } | { ok:false, necunoscut:bool, mesaj } — necunoscut = rețea / server (5xx): nu știm dacă rândul s-a scris.
export async function legaPdfDeFactura(client, idFactura, pdfPath, versiune) {
  if (!idFactura) return { ok: false, necunoscut: false, mesaj: 'Factura nu are încă un număr de înregistrare: salvează întâi factura.' }
  if (typeof versiune !== 'string' || !versiune) {
    return { ok: false, necunoscut: false, mesaj: mesajNelegat(false, 'versiunea salvată a facturii nu e cunoscută') }
  }
  let res
  try {
    res = await client.from('facturi_emise')
      .update({ pdf_path: pdfPath, status: 'emisa', nas_synced: false })
      .eq('id', idFactura)
      .eq('updated_at', versiune)
      .select('id')
  } catch (e) {
    return { ok: false, necunoscut: true, mesaj: mesajNelegat(true, (e && e.message) || 'fără răspuns') }
  }
  const { data, error, status } = res || {}
  if (error) {
    const cert = Number.isInteger(status) && status >= 400 && status < 500   // doar 4xx = refuz sigur (L05)
    return { ok: false, necunoscut: !cert, mesaj: mesajNelegat(!cert, error.message || 'eroare necunoscută') }
  }
  if (!Array.isArray(data) || data.length !== 1) {
    return { ok: false, necunoscut: false, conflict: true,
      mesaj: mesajNelegat(false, 'factura a fost modificată între timp (altă fereastră sau alt coleg), ștearsă, sau nu ai drept s-o modifici') }
  }
  return { ok: true }
}

function mesajNelegat(necunoscut, detaliu) {
  return necunoscut
    ? `PDF-ul a fost urcat, dar nu știm dacă factura a fost actualizată (${detaliu}). Emailul NU a fost trimis. Redeschide factura și verifică PDF-ul înainte să reîncerci „Salvează + PDF”.`
    : `PDF-ul a fost urcat, dar factura NU a fost actualizată (${detaliu}). Emailul NU a fost trimis și PDF-ul nu ajunge pe NAS. Redeschide factura, verifică datele și refă „Salvează + PDF”.`
}

// ── Obiect Storage unic per generare (review #1504 r2 P1) ──────────────────────────────────────────────────────────────
// Înainte toate generările aceleiași facturi scriau ACELAȘI obiect (upsert): o generare întârziată, cu date vechi, putea
// suprascrie PDF-ul deja legat de generarea nouă. Acum fiecare generare urcă la <an>/<id generare>/<nume fișier>, fără
// suprascriere (upsert:false), și leagă rândul de calea ei, cu garda de versiune. Containerul NAS scrie fișierul în
// „Facturi <an>/” + DOAR numele (ultimul segment al căii), deci numele de pe NAS rămâne exact cel de până acum.
// Căile vechi (<an>/<nume>) rămân valabile: deschiderea, emailul și containerul folosesc calea întreagă / ultimul segment.
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Identificator unic per generare: UUID aleator (L04). Fără generator criptografic = refuz (nu inventăm un id previzibil).
export function idGenerareNou(c = globalThis.crypto) {
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  if (c && typeof c.getRandomValues === 'function') {
    const b = c.getRandomValues(new Uint8Array(16))
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  }
  throw new Error('browserul nu poate genera un identificator sigur pentru PDF')
}

// <an>/<id generare>/<nume>; null = intrare invalidă (anul din 4 cifre, id UUID, nume fără separatori de cale / caractere de control).
export function caleUnicaPdf(an, idGen, numeFisier) {
  const a = String(an ?? '')
  if (!/^[0-9]{4}$/.test(a)) return null
  if (typeof idGen !== 'string' || !RE_UUID.test(idGen)) return null
  if (typeof numeFisier !== 'string' || !/\.pdf$/i.test(numeFisier) || numeFisier.length > 250
      || /[\/\\\u0000-\u001f\u007f]/.test(numeFisier) || numeFisier === '.pdf') return null
  return `${a}/${idGen}/${numeFisier}`
}

// Urcare + legare pentru O generare. { ok:true, cale } | { ok:false, etapa:'pregatire'|'upload'|'legare', necunoscut, conflict?, sters?, mesaj }.
// - Nimic nu se urcă fără id + versiune + cale validă (fără obiecte orfane inutile).
// - upsert:false: o cale existentă NU se suprascrie niciodată (cu id unic nu ar trebui să existe; dacă există = refuz).
// - Legarea refuzată SIGUR (4xx / 0 rânduri = conflict de versiune): se șterge, best-effort, DOAR obiectul urcat acum
//   (calea acestei generări); PDF-ul legat înainte de factură nu se atinge niciodată.
// - Legarea NECUNOSCUTĂ (rețea / 5xx): fișierul NU se șterge — poate rândul arată deja spre el (L05).
// - După o legare reușită PDF-ul vechi rămâne în Storage (nu se șterge).
export async function urcaSiLeagaPdf(client, { idFactura, an, numeFisier, blob, versiune, idGen }) {
  if (!idFactura) return { ok: false, etapa: 'pregatire', necunoscut: false, mesaj: 'PDF-ul NU a fost urcat: factura nu are încă un număr de înregistrare. Salvează întâi factura.' }
  if (typeof versiune !== 'string' || !versiune) {
    return { ok: false, etapa: 'pregatire', necunoscut: false, mesaj: 'PDF-ul NU a fost urcat: versiunea salvată a facturii nu e cunoscută. Redeschide factura și refă „Salvează + PDF”.' }
  }
  let id = idGen
  if (id === undefined) {
    try { id = idGenerareNou() } catch (e) { return { ok: false, etapa: 'pregatire', necunoscut: false, mesaj: `PDF-ul NU a fost urcat: ${e.message}.` } }
  }
  const cale = caleUnicaPdf(an, id, numeFisier)
  if (!cale) return { ok: false, etapa: 'pregatire', necunoscut: false, mesaj: 'PDF-ul NU a fost urcat: numele fișierului sau anul facturii nu sunt valide (fără „/” în serie sau titlu).' }
  const bucket = client.storage.from('facturi-emise')
  let up
  try {
    up = await bucket.upload(cale, blob, { contentType: 'application/pdf', upsert: false })
  } catch (e) {
    up = { error: e || { message: 'fără răspuns' } }
  }
  if (!up || up.error) {
    // Doar 4xx = refuz sigur (L05); rețea / 5xx / fără status = necunoscut (fișierul poate exista). În ambele cazuri
    // nu se leagă și nu se șterge nimic: obiectul, dacă există, nu e legat de factură.
    const e = (up && up.error) || {}
    const st = Number.isInteger(e.status) ? e.status : parseInt(e.statusCode, 10)
    const cert = Number.isInteger(st) && st >= 400 && st < 500
    const m = e.message || 'fără răspuns'
    return { ok: false, etapa: 'upload', necunoscut: !cert, cale, mesaj: cert
      ? `PDF-ul NU a fost urcat (${m}). Factura a rămas cu PDF-ul de dinainte; emailul NU a fost trimis.`
      : `Urcarea PDF-ului nu a fost confirmată (${m}); legarea de factură nu a fost încercată. Factura a rămas cu PDF-ul de dinainte; emailul NU a fost trimis.` }
  }
  const leg = await legaPdfDeFactura(client, idFactura, cale, versiune)
  if (leg.ok) return { ok: true, cale }
  let sters = false
  if (!leg.necunoscut) {
    try {
      const rm = await bucket.remove([cale])   // DOAR calea acestei generări (conține id-ul ei unic)
      sters = !!(rm && !rm.error && Array.isArray(rm.data) && rm.data.length > 0)
    } catch { /* best-effort: un obiect nelegat nu e citit de nimeni */ }
  }
  const nota = leg.necunoscut ? '' : ' PDF-ul legat înainte de factură a rămas neatins.'
  return { ...leg, etapa: 'legare', cale, sters, mesaj: leg.mesaj + nota }
}

// Versiunea rândului după o salvare: updated_at întors de server (nu cel trimis de client). Lipsă = necunoscută.
export function versiuneSalvata(data) {
  const r = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data
  return r && typeof r.updated_at === 'string' && r.updated_at ? r.updated_at : null
}
