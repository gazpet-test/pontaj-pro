// Mișcările de stoc din Producție: valoarea în lei are sens DOAR la vânzare (câmpul apare pe ecran doar atunci). Pe celelalte tipuri
// nu pleacă nicio valoare ascunsă (rămasă dintr-un tip ales înainte) și nicio valoare nu blochează salvarea (review #1527, 26.12.2026).
import { citesteSumaRo } from './sumeRo.js'

/** → { eroare: '' | mesaj, valoare: număr | null } */
export function valoareMiscare(tip, text) {
  if (tip !== 'iesire_vanzare') return { eroare: '', valoare: null }
  const v = citesteSumaRo(text)
  if (v.eroare) return { eroare: 'Valoare vânzare: ' + v.eroare, valoare: null }
  return { eroare: '', valoare: v.valoare || null }
}

/** La schimbarea tipului, câmpurile care nu mai sunt pe ecran se golesc (valoarea doar la vânzare, beneficiarul la vânzare / custodie). */
export function laSchimbareTip(f, tipNou) {
  return {
    ...f, tip: tipNou,
    valoare_lei: tipNou === 'iesire_vanzare' ? f.valoare_lei : '',
    beneficiar: tipNou === 'iesire_vanzare' || tipNou === 'iesire_custodie' ? f.beneficiar : '',
    site_id: tipNou === 'iesire_proiect' ? f.site_id : '',
  }
}
