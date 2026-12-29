// Auditul de teren 26.12.2026 — pontajul pe telefon (T5) și ziua de lucru (T8) în src/App.jsx. Rândul de pontaj (PontajRow) nu e exportat
// din App.jsx (fișier de 9.000 de linii cu tot ERP-ul), iar jsdom nu calculează așezarea, deci proba e pe SURSĂ: regula de împachetare a
// rândului și ziua din Europe/Bucharest. Dovada vizuală (360 px) e captura din paw-data (vezi PR). Pe codul vechi ambele teste pică.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { aziBucuresti } from './hrDeciziiUtil.js'

const src = readFileSync(fileURLToPath(new URL('./App.jsx', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
// corpul unei funcții de nivel superior din App.jsx (până la următoarea `function X(` de la început de rând)
const corp = nume => {
  const i = src.search(new RegExp(`^function ${nume}\\(`, 'm'))
  if (i < 0) throw new Error(nume + ' nu a fost găsit în App.jsx')
  const j = src.slice(i + 1).search(/^(export default )?function [A-Z]/m)
  return src.slice(i, j < 0 ? undefined : i + 1 + j)
}
const randPontaj = () => {
  const i = src.indexOf('function PontajRow(')
  const j = src.indexOf('{/* TKT-2026-0360 r4: starea rândului', i)
  if (i < 0 || j < 0) throw new Error('PontajRow nu a fost găsit în App.jsx')
  return src.slice(i, j)
}

describe('pontajul pe telefon (App.jsx)', () => {
  it('T5: rândul angajatului se împachetează (nu nowrap) și numele are o lățime de bază, ca să rămână vizibil la 360 px', () => {
    const r = randPontaj()
    expect(r).toMatch(/className="pontaj-rand"[^\n]*flexWrap:'wrap'/)
    expect(r).not.toMatch(/flexWrap:'nowrap'/)
    expect(r).toMatch(/flex:'1 1 150px',minWidth:0/)
    // butoanele ✏️ și 💾 stau împreună, la dreapta (și când ajung pe rândul următor)
    expect(r).toMatch(/marginLeft:'auto'\}\}>\s*<button onClick=\{\(\)=>setExp\(!exp\)\}[\s\S]*?<button onClick=\{save\}/)
  })

  it('T8: ziua PONTAJULUI vine din Europe/Bucharest (funcție separată), folosită doar de pagina de pontaj', () => {
    expect(src).toMatch(/^const ziPontajAzi = \(\) => aziBucuresti\(\)$/m)
    expect(src).toMatch(/^import \{ aziBucuresti \} from '\.\/hrDeciziiUtil\.js'/m)
    expect(corp('PontajPage')).toMatch(/creeazaControlorZi\(\{ zi:ziPontajAzi\(\),/)
    expect(corp('PontajPage')).not.toMatch(/todayStr\(/)
    expect(src.match(/\bziPontajAzi\b/g)).toHaveLength(2)                    // definiția + controlorul zilei din PontajPage, nimic altceva
  })

  // review #1550 r1 P3: testele de mai sus citesc App.jsx, deci workflow-ul care le rulează pe PR trebuie să pornească și când se schimbă App.jsx
  // (și pentru fiecare sursă a ecranelor de teren pe care o rulează)
  it('workflow-ul /m pornește la App.jsx și la sursele QR noi; rulează testele pontajului și ale regulii QR', () => {
    const wf = readFileSync(fileURLToPath(new URL('../.github/workflows/raport-zilnic-mobil.yml', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
    const cai = [...wf.matchAll(/^\s+- '([^']+)'$/gm)].map(x => x[1])
    for (const c of ['src/App.jsx', 'src/pontajRandTelefon*', 'src/QrUtilajPage*', 'src/lib/qrNecunoscut*', 'src/hrDeciziiUtil*']) expect(cai).toContain(c)
    const rulate = wf.match(/run: npx vitest run (.*)$/m)[1].split(/\s+/)
    for (const t of ['src/pontajRandTelefon', 'src/QrUtilajPage', 'src/lib/qrNecunoscut', 'src/raportZilnicEcran']) expect(rulate).toContain(t)
  })

  // review #1550 r1: todayStr e folosit și de dashboard, rapoarte / plăți și salarii (AdminPage) — Salarii nu se atinge. Definiția e EXACT cea
  // de pe main (scrisă aici de mână), apelanții de pe main au rămas pe ea, iar la 00:30 ora României (22:30 UTC) dă aceeași zi ca înainte
  // (ziua UTC), în timp ce doar pontajul trece pe ziua nouă.
  it('todayStr rămâne ca pe main: aceeași definiție, aceiași apelanți (dashboard, rapoarte / plăți, salarii), aceeași valoare după miezul nopții', () => {
    expect(src).toMatch(/^const todayStr = \(\) => new Date\(\)\.toISOString\(\)\.split\('T'\)\[0\]$/m)
    expect(src.match(/^const todayStr = .*$/gm)).toHaveLength(1)
    const apeluri = n => (corp(n).match(/todayStr\(\)/g) || []).length
    expect({ DashboardPage: apeluri('DashboardPage'), ReportsPage: apeluri('ReportsPage'), AdminPage: apeluri('AdminPage') })
      .toEqual({ DashboardPage: 1, ReportsPage: 5, AdminPage: 1 })                 // numărate pe origin/main 728de4bd
    expect(corp('AdminPage')).toMatch(/const today=todayStr\(\)\n\s*const in30=new Date\(\)/)   // expirările din salarii: neatinse
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-12-26T22:30:00Z'))                   // 27.12, 00:30 ora României
      const todayStr = new Function(`return ${src.match(/^const todayStr = (.*)$/m)[1]}`)()
      expect(todayStr()).toBe('2026-12-26')                                  // salarii / rapoarte: valoarea de pe main (ziua UTC)
      expect(aziBucuresti()).toBe('2026-12-27')                              // pontajul: ziua României
    } finally { vi.useRealTimers() }
  })
})
