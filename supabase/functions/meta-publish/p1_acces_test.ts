// F01 (audit edge 09.12.2026): regula pe acțiuni, independent de handler. Cazurile = ecranul Marketing (src/Marketing.jsx:117-118).
import { strict as assert } from 'node:assert'
import { decideActiune, editabila, type Drepturi } from './acces.ts'

const d = (o: Partial<Drepturi>): Drepturi => ({ cron: false, owner: false, nivel: null, aprobator: false, ...o })
const ok = (a: string, x: Drepturi) => decideActiune(a, x).ok

Deno.test('cont fără modul Marketing: refuz pe TOATE acțiunile (inclusiv status / analiza)', () => {
  for (const a of ['status', 'analiza', 'genereaza', 'publica', 'publica_programate', 'necunoscuta']) assert.equal(ok(a, d({})), false, a)
  // aprobator fără modul = tot refuz (lista de aprobatori nu dă acces la modul)
  for (const a of ['status', 'genereaza', 'publica']) assert.equal(ok(a, d({ aprobator: true })), false, a)
})

Deno.test('viewer: vede, dar nu generează și nu publică', () => {
  const v = d({ nivel: 'viewer' })
  assert.equal(ok('status', v), true); assert.equal(ok('analiza', v), true)
  assert.equal(ok('genereaza', v), false); assert.equal(ok('publica', v), false); assert.equal(ok('publica_programate', v), false)
  assert.equal(ok('publica', d({ nivel: 'viewer', aprobator: true })), false)   // aprobator fără drept de editare (ca în UI)
})

Deno.test('editor: generează; publică doar dacă e și aprobator; owner trece', () => {
  assert.equal(ok('genereaza', d({ nivel: 'editor' })), true)
  assert.equal(ok('genereaza', d({ nivel: 'admin' })), true)
  assert.equal(ok('publica', d({ nivel: 'editor' })), false)
  assert.equal(ok('publica', d({ nivel: 'editor', aprobator: true })), true)
  for (const a of ['status', 'analiza', 'genereaza', 'publica', 'publica_programate']) assert.equal(ok(a, d({ owner: true })), true, a)
})

Deno.test('cron: doar publica_programate', () => {
  const c = d({ cron: true })
  assert.equal(ok('publica_programate', c), true)
  for (const a of ['status', 'analiza', 'genereaza', 'publica']) assert.equal(ok(a, c), false, a)
})

Deno.test('editabila: doar ciorna și eroare', () => {
  assert.equal(editabila('ciorna'), true); assert.equal(editabila('eroare'), true)
  for (const s of ['aprobata', 'publicata', 'anulata', null, undefined, '']) assert.equal(editabila(s), false, String(s))
})
