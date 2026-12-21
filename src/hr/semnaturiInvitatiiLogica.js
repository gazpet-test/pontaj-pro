// HR → 🖋️ Semnături → „📱 Invitații pe telefon”: logica pură a ecranului (testată în semnaturiInvitatiiLogica.test.js).
// Starea fiecărui om o calculează BD-ul (fn_hr_semnaturi_invitatii_lista, migrarea 20270308a; L19): aici doar o afișăm, pe o listă albă de stări.
import { MARCAJ_LINK } from '../../supabase/functions/_shared/semnaturaLink.mjs'

// stările din BD (lista albă: o stare necunoscută = răspuns invalid, nu „fără semnătură”; L18)
export const STARI = {
  asteptare: { eticheta: 'De verificat', culoare: '#D29922', descriere: 'A semnat pe telefon; semnătura așteaptă verificarea HR.' },
  sms_in_coada: { eticheta: 'SMS în coadă', culoare: '#A371F7', descriere: 'Lotul SMS e creat, dar nu a plecat încă (aprobare / trimitere în pagina SMS).' },
  sms_in_lucru: { eticheta: 'Se trimite', culoare: '#A371F7', descriere: 'SMS-ul e chiar acum în trimitere; rezultatul vine în câteva minute.' },
  sms_necunoscut: { eticheta: 'SMS neconfirmat', culoare: '#D29922', descriere: 'Linkul a fost generat, dar nu știm dacă SMS-ul a ajuns. Nu se retrimite până nu se lămurește în pagina SMS sau până expiră linkul.' },
  invitat: { eticheta: 'Link trimis', culoare: '#1F6FEB', descriere: 'Are un link valabil (SMS confirmat de furnizor sau link de telefon / tabletă); încă nu a semnat.' },
  sms_esuat: { eticheta: 'SMS netrimis', culoare: '#F85149', descriere: 'SMS-ul nu a plecat sau a eșuat; se poate retrimite.' },
  respins: { eticheta: 'Respinsă', culoare: '#F0883E', descriere: 'Semnătura trimisă a fost respinsă; se poate retrimite invitația.' },
  expirat: { eticheta: 'Link expirat', culoare: '#F0883E', descriere: 'Linkul a expirat nefolosit; se poate retrimite.' },
  fara: { eticheta: 'Fără semnătură', culoare: '#8B949E', descriere: 'Nicio semnătură și nicio invitație.' },
  aprobat: { eticheta: 'Aprobată', culoare: '#2EA043', descriere: 'Semnătura venită pe telefon a fost aprobată.' },
  are_semnatura: { eticheta: 'Are semnătură', culoare: '#2EA043', descriere: 'Are semnătură activă (încărcată din HR).' },
}
export const ARE_SEMNATURA = new Set(['aprobat', 'are_semnatura'])
export const DE_RETRIMIS = new Set(['expirat', 'sms_esuat', 'respins'])

export const FILTRE = [
  { id: 'fara', eticheta: 'Fără semnătură', test: r => !ARE_SEMNATURA.has(r.stare) },
  { id: 'de_verificat', eticheta: 'De verificat', test: r => r.stare === 'asteptare' },
  { id: 'de_retrimis', eticheta: 'De retrimis', test: r => DE_RETRIMIS.has(r.stare) },
  { id: 'toti', eticheta: 'Toți', test: () => true },
]
export const FILTRU_IMPLICIT = 'fara'

const RX_CALE = /^([0-9]+)\/[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8,32}\.png$/
/** Calea semnăturii în așteptare e a ACESTUI om (prefixul = id-ul lui) și are forma decisă de server. */
export const caleSigura = (cale, employeeId) => {
  const m = RX_CALE.exec(String(cale || ''))
  return !!m && Number(m[1]) === Number(employeeId)
}

const eData = v => v === null || v === undefined || (typeof v === 'string' && !Number.isNaN(Date.parse(v)))
function randValid(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false
  if (!Number.isInteger(r.id) || r.id <= 0 || typeof r.nume !== 'string' || !Object.hasOwn(STARI, r.stare)) return false
  if (typeof r.mobil !== 'boolean' || typeof r.optout !== 'boolean' || typeof r.activa_din_link !== 'boolean' || !Number.isInteger(r.invitatii_active)) return false
  if (r.mobil && typeof r.telefon_mascat !== 'string') return false
  if (r.stare === 'asteptare') {
    const a = r.asteptare
    if (!a || !Number.isInteger(a.id) || !caleSigura(a.cale, r.id) || !eData(a.la)) return false
  } else if (r.asteptare !== null) return false
  if (r.invitatie !== null && (!r.invitatie || typeof r.invitatie.canal !== 'string' || !eData(r.invitatie.expira_la))) return false
  if (r.sms !== null && (!r.sms || typeof r.sms.stare !== 'string')) return false
  return true
}

/** Răspunsul RPC-ului de listă: UN obiect {total, randuri}. Orice abatere (trunchiere, stare necunoscută, formă greșită) = EROARE vizibilă (L18 / L23). */
export function validareLista(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || !Number.isInteger(j.total) || !Array.isArray(j.randuri)) throw new Error('Răspuns neașteptat de la server (lista semnăturilor).')
  if (j.randuri.length !== j.total) throw new Error(`Lista e incompletă (${j.randuri.length} din ${j.total}); reîncarcă pagina.`)
  const ids = new Set()
  for (const r of j.randuri) {
    if (!randValid(r)) throw new Error('Răspuns incomplet de la server (un rând al listei nu are forma așteptată).')
    if (ids.has(r.id)) throw new Error('Răspuns neașteptat: un angajat apare de două ori.')
    ids.add(r.id)
  }
  return j.randuri
}

/** De ce NU poate fi bifat un om (null = se poate). Retrimiterea respectă aceleași reguli. */
export function motivNebifabil(r) {
  if (!r.mobil) return 'Nu are un număr de mobil valid în fișă.'
  if (r.optout) return 'Numărul e în lista „nu mai primește SMS”.'
  if (r.stare === 'asteptare') return 'Are deja o semnătură de verificat.'
  if (r.stare === 'sms_in_coada') return 'Are deja un SMS în coadă.'
  if (r.stare === 'sms_in_lucru') return 'SMS-ul lui e chiar acum în trimitere.'
  if (r.stare === 'sms_necunoscut') return 'Nu știm încă dacă SMS-ul anterior a ajuns; verifică în pagina SMS.'
  if (r.invitatii_active >= 5) return 'Are deja 5 linkuri valabile.'
  return null
}
export const poateFiBifat = r => motivNebifabil(r) === null
export const deRetrimis = r => DE_RETRIMIS.has(r.stare) && poateFiBifat(r)

/** Rândurile vizibile: filtrul + căutarea (fără diacritice, fără majuscule), în ordinea din BD. */
const simplu = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function filtreaza(randuri, filtruId, cautare) {
  const f = FILTRE.find(x => x.id === filtruId) || FILTRE[0]
  const q = simplu(cautare).trim()
  return randuri.filter(r => f.test(r) && (!q || simplu(r.nume).includes(q) || simplu(r.departament).includes(q)))
}
export function numarPeStari(randuri) {
  const n = Object.fromEntries(Object.keys(STARI).map(k => [k, 0]))
  for (const r of randuri) n[r.stare]++
  return n
}

/** Textul SMS-ului așa cum îl vede HR-ul (linkul fiecăruia se pune la trimitere). */
export const textAfisat = sablon => String(sablon || '').replace(MARCAJ_LINK, '[link personal]')

/** Rezumatul previzualizării lotului (din fn_sms_lot_intern_creeaza, prin RPC-ul HR). */
export function rezumatPrevizualizare(p) {
  const n = x => (Number.isFinite(Number(x)) ? Number(x) : 0)
  const linii = [`${n(p?.nr_destinatari)} SMS-uri (câte unul de om, cu linkul lui)`]
  if (n(p?.excluse_fara_mobil)) linii.push(`${n(p.excluse_fara_mobil)} fără mobil valid — nu primesc`)
  if (n(p?.excluse_optout)) linii.push(`${n(p.excluse_optout)} cu numărul blocat la SMS — nu primesc`)
  if (n(p?.excluse_duplicat)) linii.push(`${n(p.excluse_duplicat)} cu același telefon ca altcineva ales — primește doar unul`)
  if (p?.depaseste_plafon_zi) linii.push('Atenție: lotul depășește plafonul zilnic de SMS; restul pleacă mâine.')
  return linii
}

/** Rezultatul trimiterii (edge sms-trimite): doar numere + motivul. */
export function rezumatTrimitere(r) {
  const motive = { gata: 'toate mesajele au fost procesate', kill_switch: 'trimiterea SMS e oprită din pagina SMS (comutatorul general)', plafon_zi: 'plafonul zilnic de SMS e atins; restul pleacă după', plafon_luna: 'plafonul lunar de SMS e atins', timp: 'mai sunt mesaje; apasă din nou „Trimite” din pagina SMS', acces_refuzat: 'contul tău nu poate trimite acest lot', eroare_rezervare: 'eroare la rezervare; verifică lotul în pagina SMS' }
  const n = x => (Number.isFinite(Number(x)) ? Number(x) : 0)
  return { trimise: n(r?.trimise), esuate: n(r?.esuate), necunoscute: n(r?.necunoscute), motiv: motive[r?.motiv] || String(r?.motiv || 'necunoscut') }
}

/** Mesajul pentru om al unei erori de server (fără coduri tehnice în față). */
export function mesajEroare(e) {
  const m = String(e?.message || e?.details || e || '')
  if (/nu ai acces la modulul SMS/i.test(m)) return 'Trimiterea SMS cere acces în modulul SMS (nivel utilizator). Cere-l coordonatorului sau trimite lotul din pagina SMS.'
  if (/fara drept: invitatiile de semnatura/i.test(m)) return 'Nu ai dreptul pentru invitațiile de semnătură (cere „Acces date personale” și modulul HR).'
  const k = /(\d+) dintre angajatii alesi au deja o semnatura de verificat sau un SMS/.exec(m)
  if (k) return `${k[1]} dintre oamenii aleși au deja o semnătură de verificat sau un SMS în coadă / în trimitere / neconfirmat. Reîncarcă lista.`
  if (/cheia intentiei a fost folosita/i.test(m)) return 'Cererea s-a schimbat față de prima încercare. Închide fereastra și pornește din nou.'
  if (/nu mai e activ; reincarca/i.test(m)) return 'Un om ales nu mai e activ. Reîncarcă lista și alege din nou.'
  return m || 'Eroare necunoscută.'
}
