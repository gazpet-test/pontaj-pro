// Mișcările de stoc din Producție: câmpurile care depind de tip (șantierul la ieșirea pe proiect, beneficiarul la vânzare / custodie, valoarea
// în lei doar la vânzare) pleacă spre bază DOAR când tipul ales le are pe ecran. Schimbarea tipului NU șterge ce a scris omul: vânzare →
// custodie → vânzare păstrează valoarea (review #1527 r4, P2: golirea la schimbare pierdea valoarea și lăsa salvarea cu NULL); filtrarea pe
// tip se face o singură dată, la salvare (campuriMiscare).
import { citesteSumaRo, citesteCantitateRo } from './sumeRo.js'

/**
 * Cantitatea scrisă de om pe lot (componenta / consumul din stoc), prin cititorul comun (review r3 #1527: „1,5” pleca drept NULL
 * fără avertisment, „1 250” drept NaN). → { eroare: '' | mesaj, valoare: număr > 0 | null }
 *  - gol / 0: la componentă (opțională) → valoare null, fără eroare; la consum (obligatorie) → eroare
 *  - neînțeleasă / ambiguă → eroare (nimic nu pleacă tăcut)
 */
export function cantitateProductie(text, { obligatorie = false } = {}) {
  const c = citesteCantitateRo(text)
  if (c.eroare) return { eroare: 'Cantitate: ' + c.eroare, valoare: null }
  if (!(c.valoare > 0)) return obligatorie ? { eroare: 'Completează cantitatea (mai mare ca 0).', valoare: null } : { eroare: '', valoare: null }
  return { eroare: '', valoare: c.valoare }
}

/** Valoarea în lei are sens doar la vânzare. → { eroare: '' | mesaj, valoare: număr | null } */
export function valoareMiscare(tip, text) {
  if (tip !== 'iesire_vanzare') return { eroare: '', valoare: null }
  const v = citesteSumaRo(text)
  if (v.eroare) return { eroare: 'Valoare vânzare: ' + v.eroare, valoare: null }
  return { eroare: '', valoare: v.valoare || null }
}

const ARE_SANTIER = tip => tip === 'iesire_proiect'
const ARE_BENEFICIAR = tip => tip === 'iesire_vanzare' || tip === 'iesire_custodie'

/**
 * Câmpurile dependente de tip, așa cum pleacă spre bază: doar cele pe care tipul ales le are pe ecran; restul null (o valoare rămasă
 * dintr-un tip ales înainte nu pleacă și nu blochează). → { eroare: '' | mesaj, site_id, beneficiar, valoare_lei }
 */
export function campuriMiscare(f) {
  const val = valoareMiscare(f.tip, f.valoare_lei)
  if (val.eroare) return { eroare: val.eroare, site_id: null, beneficiar: null, valoare_lei: null }
  return {
    eroare: '',
    site_id: ARE_SANTIER(f.tip) && f.site_id ? Number(f.site_id) : null,
    beneficiar: ARE_BENEFICIAR(f.tip) ? (String(f.beneficiar ?? '').trim() || null) : null,
    valoare_lei: val.valoare,
  }
}

/** La schimbarea tipului se schimbă DOAR tipul: ce a scris omul rămâne în formular (revine când alege iar tipul care îl are pe ecran). */
export function laSchimbareTip(f, tipNou) {
  return { ...f, tip: tipNou }
}
