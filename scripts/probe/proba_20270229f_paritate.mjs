// Folosit de scripts/probe/proba_20270229f_avize_istorice.sh: tipărește SQL-ul care încarcă loturile INVENTATE din fixtură
// (supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json) și cere ca forma canonică / sha256 calculate de BAZĂ să fie exact
// textul scris de mână în fixtură (paritatea SQL / JS / Python). Fără BEGIN / COMMIT: rulează în tranzacția probei, care face ROLLBACK.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { genereazaLotA, genereazaLotB, sqlIncarcare } from '../../src/lib/izoAvizeIstorice.js'

const F = JSON.parse(readFileSync(new URL('../../supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json', import.meta.url), 'utf8'))
const q = (s) => `'${String(s).replace(/'/g, "''")}'`
const out = []
for (const c of F.loturi) {
  const { lot } = c.tip === 'A' ? genereazaLotA(c.csv, c.cfg) : genereazaLotB(c.csv, c.cfg)
  const asteptat = c.canonic.join('\n')
  const sha = createHash('sha256').update(Buffer.from(asteptat, 'utf8')).digest('hex')
  out.push(sqlIncarcare(lot, sha).replace(/^BEGIN;\n/, '').replace(/COMMIT;\n$/, ''))
  out.push(`DO $p$ BEGIN IF public.fn_izo_avize_istorice_canonic(${q(lot.id)}) IS DISTINCT FROM ${q(asteptat)} THEN RAISE EXCEPTION 'PARITATE ${c.nume}: forma canonica SQL diferita'; END IF; END $p$;`)
}
out.push("SELECT 'PARITATE_OK';")
process.stdout.write(out.join('\n') + '\n')
