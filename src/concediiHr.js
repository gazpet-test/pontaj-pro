/* concediiHr.js — reguli comune pentru scrierile din TabConcedii.jsx (RPC-urile fn_concediu_hr_*, migrarea 20270304a).
   Fără React și fără clientul Supabase, ca să poată fi testate direct (src/tabConcediiSecurizare.test.js). */

// L05 — urcarea PDF-ului scanat (import cerere de pe hârtie), după ce cererea a fost creată:
//   'definitiv' = serviciul de stocare a refuzat clar cererea (HTTP 4xx, fără 408 / 429): fișierul NU a fost scris → cererea goală se poate
//                 șterge (fn_concediu_hr_sterge);
//   'ambiguu'   = orice altceva (rețea căzută, timeout, 5xx, 408 / 429, excepție necunoscută): fișierul POATE fi scris → cererea NU se șterge;
//                 rămâne „depusă” fără scan_path, cu mesajul „reîncearcă din cerere” (reîncercarea scrie aceeași cale, apoi
//                 fn_concediu_hr_seteaza_fisier; HR o poate și șterge manual).
export function clasificaEroareUpload(err) {
  if (!err) return null
  const status = Number(err.status)
  const refuzClar = err.name === 'StorageApiError' && Number.isInteger(status) && status >= 400 && status < 500 && status !== 408 && status !== 429
  return refuzClar ? 'definitiv' : 'ambiguu'
}

// Calea fișierelor unei cereri în bucket-ul documente-personal (aceeași regulă ca în fn_concediu_hr_seteaza_fisier).
export const caleScan = c => `concedii/${c.employee_id}/scan_${c.id}.pdf`
export const calePdf = c => `concedii/${c.employee_id}/${c.an}_cerere_${c.id}.pdf`

// Refuzurile RPC-urilor: mesajul e codul (RAISE ... USING ERRCODE), HINT-ul e textul fără diacritice din BD.
const TEXTE = {
  CONCEDII_FARA_DREPT: 'Doar HR (modulul HR, editor sau admin) sau administratorul pot modifica cererile de concediu.',
  CONFLICT_STARE: 'Cererea a fost modificată între timp de altcineva. Am reîncărcat lista — verifică și reîncearcă.',
  CERERE_INEXISTENTA: 'Cererea nu mai există (a fost ștearsă între timp). Am reîncărcat lista.',
  PERIOADA_INVALIDA: 'Perioadă invalidă: verifică data de început și de sfârșit (cel mult un an).',
  NR_ZILE_INVALID: 'Numărul de zile lucrătoare trebuie să fie cel puțin 1 și cel mult cât are perioada.',
  SURSA_INVALIDA: 'Sursa cererii nu e permisă din ERP.',
  ANGAJAT_INEXISTENT: 'Angajatul ales nu există.',
  APROBATOR_INVALID: 'Aprobatorul cererii nu există.',
  OBSERVATII_PREA_LUNGI: 'Observațiile sunt prea lungi (cel mult 2000 de caractere).',
  MOTIV_PREA_LUNG: 'Motivul respingerii e prea lung (cel mult 1000 de caractere).',
  CALE_INVALIDA: 'Calea fișierului nu corespunde acestei cereri.',
  IMPORT_MODIFICAT: 'cererea a fost modificată între timp de altcineva, deci nu se mai șterge automat',
}
export function mesajConcedii(e) {
  if (!e) return 'Eroare necunoscută'
  return TEXTE[e.message] || e.hint || e.message || String(e)
}
// Refuz care înseamnă „lista de pe ecran e veche”: se reîncarcă (L01: conflict = reîncarci)
export const ceruReincarcare = e => !!e && (e.message === 'CONFLICT_STARE' || e.message === 'CERERE_INEXISTENTA')
