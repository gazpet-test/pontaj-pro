// Bug hunt 09.12.2026, #13 — finalizarea lotului de producție folosea cantitatea din FORMULAR (posibil nesalvată):
// lotul avea 10 buc în BD, omul scria 12 și apăsa direct „Finalizează” → 12 bucăți / serii / mișcare de 12, dar lotul rămânea cu 10.
// Acum finalizarea recitește lotul și folosește DOAR cantitatea salvată; o diferență față de formular = refuz (salvează întâi).
// UPDATE-ul de status e condiționat (CAS) pe starea și cantitatea recitite, deci două finalizări (dublu-click, două taburi) nu
// mai creează de două ori bucățile. Finalizarea atomică (status + bucăți + serii + mișcare într-o tranzacție) rămâne propunere
// separată (RPC / migrare, constatarea #1).

// L05: eșec SIGUR = răspuns 4xx (cererea refuzată, nimic scris); rețea / 5xx / fără status = rezultat NECUNOSCUT.
export const esecSigur = r => Number.isInteger(r?.status) && r.status >= 400 && r.status < 500

// lotBD = rândul recitit { id, cantitate, status }; cantitateFormular = valoarea din câmpul „Cantitate (buc)”.
// Întoarce { ok:true, cant } sau { ok:false, eroare }.
export function verificaFinalizare(lotBD, cantitateFormular) {
  if (!lotBD) return { ok: false, eroare: 'Lotul nu mai există sau nu îl poți vedea. Reîncarcă lista.' }
  if (lotBD.status === 'finalizat') return { ok: false, eroare: 'Lotul e deja finalizat (din alt ecran sau dintr-o încercare anterioară). Reîncarcă lista; nu se finalizează a doua oară.' }
  const cant = typeof lotBD.cantitate === 'number' ? lotBD.cantitate : Number(String(lotBD.cantitate ?? '').trim() || NaN)
  if (!Number.isInteger(cant) || cant <= 0) return { ok: false, eroare: `Cantitatea salvată a lotului (${lotBD.cantitate ?? '—'}) nu e un număr întreg de bucăți mai mare ca 0. Corectează și salvează lotul înainte de finalizare.` }
  const f = String(cantitateFormular ?? '').trim()
  if (f === '' || Number(f) !== cant) return { ok: false, eroare: `Cantitatea din formular (${f || 'goală'}) diferă de cea salvată (${cant} buc). Apasă întâi „Salvează”, apoi finalizează: se finalizează doar cantitatea salvată.` }
  return { ok: true, cant }
}
