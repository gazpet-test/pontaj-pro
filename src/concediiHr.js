/* concediiHr.js — reguli comune pentru scrierile din TabConcedii.jsx (RPC-urile fn_concediu_hr_*, migrările 20270304a și 20270305a) și din
   tabul „Concedii de aprobat” al managerului de proiect (ConcediiDeAprobat.jsx, fn_concediu_mp_*).
   Fără React și fără clientul Supabase, ca să poată fi testate direct (src/tabConcediiSecurizare.test.js, src/concediiF1b.test.js). */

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
  // 20270305a (RPC-urile cu versiune, triggerul de stare)
  CONCEDIU_CONFLICT: 'Cererea a fost modificată între timp de altcineva. Am reîncărcat lista.',
  CONCEDIU_NEGASITA: 'Cererea nu mai există. Am reîncărcat lista.',
  CONCEDIU_ACCES_REFUZAT: 'Nu ai drept pe această cerere (sau nu mai ești aprobatorul ei).',
  CONCEDIU_ARGUMENTE: 'Acțiunea nu se potrivește cu starea cererii. Reîncarcă lista.',
  CONCEDIU_MOTIV: 'Scrie motivul (cel mult 500 de caractere).',
  CONCEDIU_MOTIV_PAS_MP: 'La cererile din portal, semnarea în locul managerului de proiect cere un motiv.',
  CONCEDIU_CERERE_PROPRIE: 'Nu poți decide sau modifica propria cerere de concediu.',
  CONCEDIU_CALEA_HR: 'Ești în HR: decizia se ia din HR → Concedii, nu din lista managerului de proiect.',
  CONCEDIU_INTERVAL: 'Perioadă invalidă: sfârșitul e înaintea începutului sau perioada trece în alt an.',
  CONCEDIU_FARA_ZILE_LUCRATOARE: 'Perioada aleasă nu are nicio zi lucrătoare.',
  CONCEDIU_SUPRAPUNERE: 'Angajatul are deja o cerere activă care se suprapune cu această perioadă.',
  CONCEDIU_REASIGNARE_FARA_SCHIMBARE: 'Aprobatorul nou e același cu cel actual.',
  CONCEDIU_APROBATOR_INVALID: 'Aprobatorul ales nu poate aproba această cerere (cont neeligibil, fără fișă unică sau chiar solicitantul).',
  CONCEDIU_REASIGNARE_REFUZATA: 'Reasignarea nu e permisă în starea actuală a cererii.',
  CONCEDIU_TRANZITIE_REFUZATA: 'Schimbarea de stare nu e permisă.',
  CONCEDIU_PERIOADA_INGHETATA: 'Perioada nu se mai poate schimba în starea actuală a cererii.',
  CONCEDIU_SEMNATURA: 'Semnătura nu corespunde contului logat.',
  CONCEDIU_IMUABIL: 'Câmpul nu se poate modifica.',
  CONCEDIU_COLOANE_REFUZATE: 'Modificare nepermisă pe cerere.',
  CONCEDIU_CREARE_REFUZATA: 'Nu ai drept să creezi această cerere.',
  CONCEDIU_PROVENIENTA: 'Cererea nouă nu poate avea deja un motiv de semnare.',
  CONCEDIU_STARE_INITIALA: 'O cerere nouă pornește din „depusă”, fără semnături.',
  CONCEDIU_ANULARE_REFUZATA: 'Anularea nu e permisă pentru acest cont.',
  CONCEDIU_CALE_NEAUTORIZATA: 'Acces refuzat.',
  CONCEDIU_LIMITA: 'Cerere invalidă (pagina listei).',
  PORTAL_OBS_CONFLICT: 'Observația a fost modificată între timp (preluată sau rezolvată de altcineva). Am reîncărcat lista.',
  PORTAL_OBS_NEGASITA: 'Observația nu mai există. Am reîncărcat lista.',
  PORTAL_OBS_ACCES_REFUZAT: 'Doar HR sau administratorul pot prelua și răspunde observațiilor.',
  PORTAL_OBS_PROPRIE: 'Nu poți prelua sau răspunde propriei observații.',
  PORTAL_OBS_ARGUMENTE: 'Acțiunea nu se potrivește cu starea observației. Reîncarcă lista.',
  PORTAL_OBS_RASPUNS: 'Scrie răspunsul (1–1000 de caractere, fără caractere speciale).',
  RETEA: 'Nu știm dacă acțiunea a ajuns (problemă de legătură). Am reîncărcat lista: verifică starea.',
}
export function mesajConcedii(e) {
  if (!e) return 'Eroare necunoscută'
  return TEXTE[e.message] || e.hint || e.message || String(e)
}
// Refuz care înseamnă „lista de pe ecran e veche”: se reîncarcă (L01: conflict = reîncarci)
const REINCARCA = new Set(['CONFLICT_STARE', 'CERERE_INEXISTENTA', 'CONCEDIU_CONFLICT', 'CONCEDIU_NEGASITA', 'CONCEDIU_ARGUMENTE',
  'PORTAL_OBS_CONFLICT', 'PORTAL_OBS_NEGASITA', 'PORTAL_OBS_ARGUMENTE'])
export const ceruReincarcare = e => !!e && REINCARCA.has(e.message)

// Rezultatul unei decizii / editări cu versiune (supabase-js { data, error, status }; statusul HTTP e pe răspuns):
//   'ok' | 'conflict' (lista e veche: reîncarci și spui ce s-a schimbat) | 'refuz' (4xx cert, nimic scris) |
//   'necunoscut' (rețea / timeout / 5xx / fără status: POATE s-a scris → reîncarci și verifici, nu repeți orb). L05 / L18.
export function rezultatActiune(res) {
  if (!res) return 'necunoscut'
  if (!res.error) return 'ok'
  const st = Number(res.status)
  if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408 || st === 429) return 'necunoscut'
  if (ceruReincarcare(res.error)) return 'conflict'
  return 'refuz'
}

// Motivul pasului MP când îl face HR (fn_concediu_hr_decide cere MEREU motiv la pasul 'mp'): pe cererile din portal sau atribuite altcuiva
// îl scrie omul (spec 4.1: HR semnează în locul MP-ului); pe cererile ERP / mobil la care HR e aprobatorul desemnat (aprobator unic, 1B)
// sau fără aprobator, motivul e fix și adevărat.
export const MOTIV_HR_APROBATOR = 'HR este aprobatorul desemnat al cererii (aprobator unic).'
export function motivPasMpCerut(c, profilId) {
  if (!c) return true
  if (c.sursa === 'portal') return true
  return !!c.aprobator_id && c.aprobator_id !== profilId
}

// Opțiunile de reasignare: „HR” (aprobator gol) + profilurile ERP cu fișă, fără aprobatorul actual și fără solicitant (serverul validează
// oricum: profil unic, eligibil, nu cont teren). Valoarea 'HR' = aprobator NULL; nicio opțiune egală cu aprobatorul actual.
export function optiuniReasignare(cerere, profili = []) {
  const opt = []
  if (cerere?.aprobator_id) opt.push({ valoare: 'HR', eticheta: 'HR (fără manager de proiect)' })
  for (const p of profili) {
    if (!p?.id || p.id === cerere?.aprobator_id || p.employee_id == null || p.employee_id === cerere?.employee_id) continue
    opt.push({ valoare: p.id, eticheta: p.name || p.id })
  }
  return opt
}

const ETICHETE_STARE = { depusa: 'depusă', aprobata_mp: 'aprobată de manager', aprobata: 'aprobată', respinsa: 'respinsă', anulata: 'anulată' }
const fmtIso = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—'
// Ce s-a schimbat la o cerere între ce era pe ecran (vechi) și ce e acum în BD (nou; null = nu mai e în listă).
// Rândurile HR au `status`, cele MP au `stare`; numele aprobatorilor vin din harta profilurilor (opțională).
export function descrieSchimbare(vechi, nou, nume = {}) {
  if (!vechi) return ''
  if (!nou) return 'Cererea nu mai apare în listă (a fost reasignată, ștearsă sau nu mai ești aprobatorul ei).'
  const sv = vechi.status ?? vechi.stare, sn = nou.status ?? nou.stare
  const parti = []
  if (sv !== sn) parti.push(`starea: ${ETICHETE_STARE[sv] || sv} → ${ETICHETE_STARE[sn] || sn}`)
  if ((vechi.aprobator_id ?? null) !== (nou.aprobator_id ?? null)) {
    const n = id => id ? (nume[id] || 'alt aprobator') : 'HR (fără manager de proiect)'
    parti.push(`aprobatorul: ${n(vechi.aprobator_id)} → ${n(nou.aprobator_id)}`)
  }
  if (vechi.data_start !== nou.data_start || vechi.data_sfarsit !== nou.data_sfarsit || vechi.nr_zile_lucratoare !== nou.nr_zile_lucratoare) {
    parti.push(`perioada: ${fmtIso(vechi.data_start)}–${fmtIso(vechi.data_sfarsit)} (${vechi.nr_zile_lucratoare} z) → ${fmtIso(nou.data_start)}–${fmtIso(nou.data_sfarsit)} (${nou.nr_zile_lucratoare} z)`)
  }
  if (!parti.length) return (vechi.versiune !== nou.versiune) ? 'Cererea a fost modificată între timp (alte câmpuri).' : 'Lista a fost reîncărcată; cererea pare neschimbată.'
  return 'S-a schimbat ' + parti.join('; ') + '.'
}
