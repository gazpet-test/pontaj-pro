// ctcSubtraversari.js — logica PURĂ a filei „🛣️ Subtraversări” (CTC S6, migrarea 20270129a; contractul: docs/ctc/S6_SUBTRAVERSARI.md).
// Fără React și fără Supabase direct: testată cu vitest (ctcSubtraversari.test.js); fluxul acțiunilor stă în ctcSubtraversariControler.js.
//   * listele vin DOAR din BD (fn_ctc_subtraversari_optiuni): forma minimă se verifică, nu se inventează valori (L19); forma codului = cod_re din BD;
//   * numerele se citesc cu helper-ul EXISTENT (numarOptional din ctcSudare.js → parseNumar: separatori RO / EN) și se refuză zecimalele în plus (L17);
//   * km se scriu ca pe planșe („14+355” = 14355 m); altă formă = eroare, nu ghicire (un „14,355” poate fi km sau metri);
//   * NULL = necunoscut; lungimea tubului „nu se aplică” la lest / fir curent (derivat din tip, nu din NULL);
//   * legătura cu sudurile Izometriei: DOAR categoriile cu traversarea în cheia sudurii (izometrie_cheie din BD; azi TD → sufixul „…@TD14…”), potrivire
//     exactă pe număr (TD1 ≠ TD14); doar citire;
//   * L05: argumentele RPC-urilor au O SINGURĂ formă (aceeași la retrimitere); decizia după un apel = decizieSudare (registrul S0b + 40001 al CAS-ului).
import { numarOptional, decizieSudare } from './ctcSudare.js'

export const PREFIX_SUBTRAVERSARI = 'ctc_subtraversari_intentie:'

export function optiuniSubtraversariValide(o) {
  if (!o || typeof o !== 'object') return false
  const lista = (x) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string')
  if (!lista(o.categorii) || !lista(o.tipuri) || !lista(o.metode) || !lista(o.executie) || !Array.isArray(o.tipuri_cu_tub)) return false
  if (!o.tipuri_cu_tub.every(t => o.tipuri.includes(t)) || !o.tipuri.includes('necunoscut') || !o.metode.includes('necunoscut')) return false
  if (typeof o.cod_re !== 'string' || !Number.isFinite(o.lungime_max_m) || !o.izometrie_cheie || typeof o.izometrie_cheie !== 'object') return false
  try { new RegExp(o.cod_re) } catch (_) { return false }
  return true
}

export const ETICHETE_CATEGORIE = { TA: 'apă', TD: 'drum', THC: 'THC', CF: 'cale ferată' }
export const ETICHETE_TIP = { lest: 'cu lest', tub_protectie: 'tub de protecție', fir_curent: 'fir curent (îngropat)', necunoscut: 'necunoscut' }
export const ETICHETE_METODA = { sapatura_deschisa: 'săpătură deschisă', foraj_orizontal: 'foraj orizontal', necunoscut: 'necunoscută' }
export const ETICHETE_EXECUTIE = { planificat: 'planificată', executat: 'executată' }
export const eticheta = (harta, v) => harta[v] || v || '—'

// ── codul: majuscule, fără spații („ td 15 ” → „TD15”); forma = cod_re din BD ──
export const normalizeazaCod = (text) => String(text ?? '').replace(/\s+/g, '').toUpperCase()
export function categorieCod(cod, optiuni) {
  const c = normalizeazaCod(cod)
  if (!optiuni?.cod_re || !new RegExp(optiuni.cod_re).test(c)) return null
  // prefixul cel mai lung întâi (THC înaintea lui TA / TD, L13)
  return [...(optiuni.categorii || [])].sort((a, b) => b.length - a.length).find(k => c.startsWith(k)) || null
}

// ── km ca pe planșe: „14+355” ↔ 14355 m; gol = necunoscut ──
export function fmtKm(m) {
  if (m == null || m === '') return '—'
  const n = Number(m)
  if (!Number.isInteger(n) || n < 0) return '?'
  return `${Math.floor(n / 1000)}+${String(n % 1000).padStart(3, '0')}`
}
export function parseKm(text) {
  const t = String(text ?? '').trim()
  if (!t) return { valoare: null }
  const m = /^(\d{1,4})\+(\d{3})$/.exec(t)
  if (!m) return { eroare: `km „${t}”: forma este km+metri, ex. 14+355` }
  return { valoare: Number(m[1]) * 1000 + Number(m[2]) }
}
export const fmtLungime = (v) => (v == null || v === '' ? null : `${String(Number(v)).replace('.', ',')} m`)

// lungimea tubului: valoarea / „nu se aplică” (tip fără tub) / „necunoscută”
export function stareTub(s, optiuni) {
  if (!(optiuni?.tipuri_cu_tub || []).includes(s?.tip)) return s?.tip === 'necunoscut' ? { text: 'necunoscută (tipul e necunoscut)', c: 'yellow' } : { text: 'nu se aplică', c: 'muted' }
  return s.lungime_tub_m == null ? { text: 'necunoscută', c: 'yellow' } : { text: fmtLungime(s.lungime_tub_m), c: 'green' }
}

// data de azi în Europe/Bucharest (AAAA-LL-ZZ), pentru „nu în viitor” (L17: nu UTC)
export function aziBucuresti(acum = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(acum).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s

// formularul → payload-ul intenției (sau eroarea de afișat); serverul verifică oricum totul. existenta = rândul citit (modificare: CAS pe id + versiune)
export function payloadSubtraversare(f, optiuni, existenta = null, azi = aziBucuresti()) {
  if (!optiuniSubtraversariValide(optiuni)) return { eroare: 'Listele subtraversărilor nu s-au încărcat.' }
  const cod = normalizeazaCod(f?.cod)
  if (!categorieCod(cod, optiuni)) return { eroare: 'Codul = TA / TD / THC / CF + numărul (1…999, fără zerouri în față), ex. TA4, TD14, THC.' }
  const denumire = String(f.denumire ?? '').trim()
  if (!denumire || denumire.length > 200) return { eroare: 'Denumirea e obligatorie (max. 200).' }
  const k1 = parseKm(f.km_start), k2 = parseKm(f.km_end)
  if (k1.eroare || k2.eroare) return { eroare: k1.eroare || k2.eroare }
  if ((k1.valoare == null) !== (k2.valoare == null)) return { eroare: 'Km: ambele capete sau niciunul (necunoscut).' }
  if (k1.valoare != null && k1.valoare > k2.valoare) return { eroare: 'Km: „de la” e după „până la”.' }
  const teava = numarOptional(f.lungime_teava, 2, 'Lungimea țevii'); if (teava.eroare) return { eroare: teava.eroare }
  const tub = numarOptional(f.lungime_tub, 2, 'Lungimea tubului'); if (tub.eroare) return { eroare: tub.eroare }
  if ([teava.valoare, tub.valoare].some(v => v != null && v > optiuni.lungime_max_m)) return { eroare: `Lungimile au cel mult ${optiuni.lungime_max_m} m.` }
  if (!optiuni.tipuri.includes(f.tip)) return { eroare: 'Alege tipul (sau „necunoscut”).' }
  if (tub.valoare != null && !optiuni.tipuri_cu_tub.includes(f.tip)) return { eroare: 'Lungimea tubului se dă doar la tipul „tub de protecție” (la lest / fir curent nu se aplică).' }
  if (!optiuni.metode.includes(f.metoda)) return { eroare: 'Alege metoda (sau „necunoscută”).' }
  if (!optiuni.executie.includes(f.executie)) return { eroare: 'Alege starea execuției.' }
  const data = String(f.data_executie ?? '').trim() || null
  if (data && (f.executie !== 'executat' || !dataValida(data))) return { eroare: 'Data execuției se dă doar la „executată” (AAAA-LL-ZZ; gol = necunoscută).' }
  if (data && (data > azi || data < '2000-01-01')) return { eroare: 'Data execuției nu poate fi în viitor sau înainte de 2000.' }
  const plansa = String(f.plansa ?? '').trim() || null
  if (plansa && plansa.length > 60) return { eroare: 'Planșa are cel mult 60 de caractere.' }
  const observatii = String(f.observatii ?? '').trim() || null
  if (observatii && observatii.length > 500) return { eroare: 'Observațiile au cel mult 500 de caractere.' }
  const motiv = String(f.motiv ?? '').trim()
  if (existenta && !motiv) return { eroare: 'Modificarea cere motivul (rămâne în istoric).' }
  if (motiv.length > 500) return { eroare: 'Motivul are peste 500 de caractere.' }
  return { payload: { carte: Number(f.carte), cod, denumire, unitate: f.unitate ? Number(f.unitate) : null, tronson: f.tronson ? Number(f.tronson) : null,
    km_start_m: k1.valoare, km_end_m: k2.valoare, lungime_teava_m: teava.valoare, tip: f.tip, lungime_tub_m: tub.valoare, metoda: f.metoda, plansa,
    executie: f.executie, data_executie: data, observatii,
    // modificarea = CAS pe subtraversarea CITITĂ (id) și pe versiunea ei: una anulată și recreată cu același cod nu primește modificarea celei vechi
    subtraversare: existenta ? existenta.id : null, versiune: existenta ? existenta.versiune : null, motiv: existenta ? motiv : null } }
}
// formularul pornit dintr-un rând (editare) sau gol (creare)
export function formularDin(s, carte) {
  if (!s) return { carte, cod: '', denumire: '', unitate: '', tronson: '', km_start: '', km_end: '', lungime_teava: '', tip: 'necunoscut', lungime_tub: '', metoda: 'necunoscut',
    plansa: '', executie: 'planificat', data_executie: '', observatii: '', motiv: '' }
  return { carte, cod: s.cod, denumire: s.denumire, unitate: s.unitate_id ? String(s.unitate_id) : '', tronson: s.tronson_id ? String(s.tronson_id) : '',
    km_start: s.km_start_m == null ? '' : fmtKm(s.km_start_m), km_end: s.km_end_m == null ? '' : fmtKm(s.km_end_m),
    lungime_teava: s.lungime_teava_m == null ? '' : String(Number(s.lungime_teava_m)).replace('.', ','), tip: s.tip,
    lungime_tub: s.lungime_tub_m == null ? '' : String(Number(s.lungime_tub_m)).replace('.', ','), metoda: s.metoda, plansa: s.plansa || '', executie: s.executie,
    data_executie: s.data_executie || '', observatii: s.observatii || '', motiv: '' }
}
export function payloadAnulare(s, motiv) {
  const m = String(motiv ?? '').trim()
  if (!m) return { eroare: 'Motivul anulării e obligatoriu.' }
  if (m.length > 500) return { eroare: 'Motivul are peste 500 de caractere.' }
  return { payload: { subtraversare: s.id, versiune: s.versiune, motiv: m } }
}

// ── legătura cu sudurile Izometriei (doar citire): marcajul din sufixul cheii (v3.1: „#SW@TD14”, „@TD14A”), urmat de o NE-cifră ──
export function marcajIzometrie(cod, optiuni) {
  const c = normalizeazaCod(cod)
  const cat = categorieCod(c, optiuni)
  const prefix = cat ? optiuni.izometrie_cheie?.[cat] : null
  const nr = cat ? c.slice(cat.length) : ''
  if (!prefix || !/^[1-9][0-9]{0,2}$/.test(nr)) return null
  return prefix + nr
}
export function sudurePeTraversare(suduri, cod, optiuni) {
  const mk = marcajIzometrie(cod, optiuni)
  if (!mk) return null
  const re = new RegExp(mk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![0-9])')
  return (suduri || []).filter(s => typeof s.sufix === 'string' && re.test(s.sufix))
}

// ── argumentele RPC-urilor: O SINGURĂ formă pe operație, folosită și la retrimitere (aceeași cerere pe aceeași cheie) ──
export const OPERATII = {
  salveaza: { rpc: 'fn_ctc_subtraversare_salveaza', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_subtraversare: p.subtraversare, p_versiune: p.versiune,
    p_cod: p.cod, p_denumire: p.denumire, p_unitate: p.unitate, p_tronson: p.tronson, p_km_start_m: p.km_start_m, p_km_end_m: p.km_end_m,
    p_lungime_teava_m: p.lungime_teava_m, p_tip: p.tip, p_lungime_tub_m: p.lungime_tub_m, p_metoda: p.metoda, p_plansa: p.plansa, p_executie: p.executie,
    p_data_executie: p.data_executie, p_observatii: p.observatii, p_motiv: p.motiv }),
  succes: (d) => `✓ Subtraversarea ${d?.cod || ''} a fost salvată (versiunea ${d?.versiune ?? '?'}).` },
  anuleaza: { rpc: 'fn_ctc_subtraversare_anuleaza', args: (i, p) => ({ p_cheie: i.cheie, p_subtraversare: p.subtraversare, p_versiune: p.versiune, p_motiv: p.motiv }),
    succes: (d) => `✓ Subtraversarea ${d?.cod || ''} a fost anulată.` },
}
export const argumenteOperatie = (i) => OPERATII[i.operatie].args(i, i.payload)
export const decizieSubtraversare = decizieSudare
export function mesajRefuzSubtraversare(error) {
  const cod = String(error?.code || '')
  if (cod === '42501') return 'Nu ai dreptul de scriere în modulul CTC (sau proiectul cărții nu e permis contului).'
  if (cod === '40001') return 'Subtraversarea s-a schimbat între timp (alt utilizator): formularul s-a închis și lista s-a recitit; deschide-l din nou pe versiunea nouă și reia modificarea, dacă mai e cazul.'
  if (cod === '23505') return error?.message || 'Codul sau unitatea sunt deja folosite de o subtraversare activă a cărții.'
  return error?.message || 'Serverul a refuzat scrierea.'
}
