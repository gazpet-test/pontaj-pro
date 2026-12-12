// instruiriAmprenta.js — amprenta prezenței zilei, trimisă la confirmare (20270225a): sha256 din liniile „<angajat>:<octeți tronson>:<tronson>:<octeți echipă>:<echipă>” ale persoanelor PREZENTE
// (câmpuri cu LUNGIME în octeți UTF-8 = reprezentare NEAMBIGUĂ, orice caracter în tronson / echipă), ordonate după angajat (numeric), unite cu LF. Aceeași formulă ca în fn_instruiri_confirma_zi; valoarea fixă din test (instruiriFlux.test.js) o leagă de proba SQL.
const octeti = s => new TextEncoder().encode(s).length
const camp = s => `${octeti(s)}:${s}`
export const textPrezenta = randuri => randuri.filter(r => r.prezent).slice().sort((a, b) => Number(a.employee_id) - Number(b.employee_id))
  .map(r => `${Number(r.employee_id)}:${camp(r.tronson_cod || '')}:${camp(r.echipa || '')}`).join('\n')
export async function amprentaPrezenta(randuri) {
  const bytes = new TextEncoder().encode(textPrezenta(randuri))
  const h = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
}
