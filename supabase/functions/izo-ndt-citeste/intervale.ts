import type { CitireLipita } from './felii.ts'

// Nu modifică intrarea; refuză înainte de a depăși limitele acceptate de salvare.
export function desfaceIntervale(c: CitireLipita, maxRanduri: number):
  { ok: true; citire: CitireLipita } | { ok: false; detaliu: string } {
  const randuri: Record<string, unknown>[] = [], incerte = [...c.incerte]
  for (const [i, rand] of c.randuri.entries()) {
    const cod = rand.cod_raw as string
    const m = /^(.+?\D)(\d+)-(.*?)(\d+)$/.exec(cod)
    if (!m) {
      randuri.push(rand)
    } else {
      const a = Number(m[2]), b = Number(m[4])
      if ((m[3] && m[3] !== m[1]) || !Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a >= b || b - a >= 500) {
        randuri.push(rand)
        incerte.push(`Rand ${i + 1}: interval ${cod} nu poate fi desfacut`)
      } else {
        if (randuri.length + b - a + 1 > maxRanduri) return { ok: false, detaliu: `randuri: peste ${maxRanduri} după desfacerea intervalelor` }
        for (let n = a; n <= b; n++) randuri.push({ ...rand, cod_raw: `${m[1]}${n}` })
        incerte.push(`Rand ${i + 1}: interval ${cod} desfacut in ${b - a + 1} suduri`)
      }
    }
    if (randuri.length > maxRanduri) return { ok: false, detaliu: `randuri: peste ${maxRanduri} după desfacerea intervalelor` }
    if (incerte.length > 2000) return { ok: false, detaliu: 'incerte: peste 2000 după desfacerea intervalelor' }
  }
  return { ok: true, citire: { ...c, randuri, incerte } }
}
