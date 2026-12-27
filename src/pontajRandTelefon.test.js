// Auditul de teren 26.12.2026 — pontajul pe telefon (T5) și ziua de lucru (T8) în src/App.jsx. Rândul de pontaj (PontajRow) nu e exportat
// din App.jsx (fișier de 9.000 de linii cu tot ERP-ul), iar jsdom nu calculează așezarea, deci proba e pe SURSĂ: regula de împachetare a
// rândului și ziua din Europe/Bucharest. Dovada vizuală (360 px) e captura din paw-data (vezi PR). Pe codul vechi ambele teste pică.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./App.jsx', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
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

  it('T8: ziua pontajului (todayStr) vine din Europe/Bucharest, nu din toISOString (UTC)', () => {
    expect(src).toMatch(/^const todayStr = \(\) => aziBucuresti\(\)$/m)
    expect(src).toMatch(/^import \{ aziBucuresti \} from '\.\/hrDeciziiUtil\.js'/m)
    expect(src).not.toMatch(/const todayStr = \(\) => new Date\(\)\.toISOString\(\)/)
  })
})
