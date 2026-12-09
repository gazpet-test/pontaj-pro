// Deducerea personală din fișa de salariu (SalariiPage, App.jsx).
// În BD există doar employee_salaries.personal_deduction (numeric(10,2), DEFAULT 587), fără coloană
// separată pentru bifa „Aplică Deducere Personală”. Convenția (aceeași ca la deschiderea fișei):
//   valoare > 0  = bifa pornită, cu acea valoare
//   0            = bifa oprită (sau 0 explicit: același efect în calcul)
//   NULL / lipsă = valoare absentă → implicitul 587, aplicat (exact ce salva și codul vechi)

export const DEDUCERE_PERSONALA_IMPLICITA = 587

const absent = (v) => v === null || v === undefined

// Ce arată fișa la deschidere, pornind de la valoarea salvată.
export function deducereLaDeschidere(valoareSalvata) {
  if (absent(valoareSalvata)) {
    return { personal_deduction: DEDUCERE_PERSONALA_IMPLICITA, use_personal_deduction: true }
  }
  const n = Number(valoareSalvata)
  return { personal_deduction: valoareSalvata, use_personal_deduction: Number.isFinite(n) && n > 0 }
}

// Ce se salvează din fișă. Întoarce { ok: true, valoare } sau { ok: false, mesaj } (nu se salvează nimic).
export function deducerePentruSalvare(useDeducere, valoare) {
  if (useDeducere !== true) return { ok: true, valoare: 0 }
  if (absent(valoare)) return { ok: true, valoare: DEDUCERE_PERSONALA_IMPLICITA }
  if (typeof valoare === 'string' && valoare.trim() === '') {
    return { ok: false, mesaj: 'Completează deducerea personală sau debifează „Aplică Deducere Personală”' }
  }
  if (typeof valoare !== 'string' && typeof valoare !== 'number') {
    return { ok: false, mesaj: 'Deducerea personală nu este un număr valid' }
  }
  const n = Number(valoare)
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, mesaj: 'Deducerea personală trebuie să fie un număr pozitiv sau 0' }
  }
  // numeric(10,2): mai mult de 2 zecimale ar fi rotunjite în tăcere de BD → refuz, verificat EXACT pe textul zecimal
  const zec = zecimaleExacte(typeof valoare === 'string' ? valoare.trim() : String(valoare))
  if (zec === null) return { ok: false, mesaj: 'Deducerea personală trebuie să fie un număr pozitiv sau 0' }
  if (zec > 2) return { ok: false, mesaj: 'Deducerea personală poate avea cel mult 2 zecimale' }
  if (n >= 1e8) return { ok: false, mesaj: 'Deducerea personală este prea mare' }
  return { ok: true, valoare: n }
}

// Numărul de zecimale semnificative ale unui text zecimal fără semn („412.50” → 1, „1e-9” → 9, „5.87e2” → 0);
// null dacă textul nu e un număr zecimal fără semn. Fără aritmetică în virgulă mobilă.
function zecimaleExacte(text) {
  const m = /^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,4}))?$/.exec(text)
  if (!m) return null
  const intreg = m[1], frac = m[2] || ''
  if (intreg === '' && frac === '') return null
  const exp = m[3] ? Number(m[3]) : 0
  const cifre = intreg + frac
  const virgula = intreg.length + exp // poziția virgulei în șirul de cifre
  const dupaVirgula = virgula >= 0 ? cifre.slice(virgula) : '0'.repeat(-virgula) + cifre
  return dupaVirgula.replace(/0+$/, '').length
}
