// F08 (audit edge 09.12.2026): verdictRaspunsAi — doar end_turn / stop_sequence cu text nevid trec; restul = refuz cu motiv.
import { strict as assert } from 'node:assert'
import { verdictRaspunsAi } from './raspunsAi.ts'

const r = (stop_reason: unknown, text: string | null = '{"x":1}') => ({ stop_reason, content: text == null ? [] : [{ type: 'text', text }] })

Deno.test('trec doar răspunsurile terminate (end_turn / stop_sequence) cu text', () => {
  for (const s of ['end_turn', 'stop_sequence']) {
    const v = verdictRaspunsAi(r(s))
    assert.equal(v.ok, true, s); if (v.ok) assert.equal(v.text, '{"x":1}')
  }
})

Deno.test('max_tokens = trunchiat, refusal = refuz (chiar cu JSON valid în text)', () => {
  const t = verdictRaspunsAi(r('max_tokens'))
  assert.deepEqual([t.ok, !t.ok && t.motiv], [false, 'trunchiat'])
  const f = verdictRaspunsAi({ ...r('refusal'), stop_details: { category: 'x' } })
  assert.deepEqual([f.ok, !f.ok && f.motiv], [false, 'refuz'])
  assert.match(!f.ok ? f.mesaj : '', /refuzat/)
})

Deno.test('stop lipsă / necunoscut / pause_turn / tool_use / non-string = incomplet; fără text = fara_text', () => {
  for (const s of [undefined, null, '', 'pause_turn', 'tool_use', 'model_context_window_exceeded', 1, {}]) {
    const v = verdictRaspunsAi(r(s))
    assert.deepEqual([v.ok, !v.ok && v.motiv], [false, 'incomplet'], String(s))
  }
  for (const text of [null, '', '   \n']) {
    const v = verdictRaspunsAi(r('end_turn', text))
    assert.deepEqual([v.ok, !v.ok && v.motiv], [false, 'fara_text'], JSON.stringify(text))
  }
  assert.equal(verdictRaspunsAi(null).ok, false)
  assert.equal(verdictRaspunsAi({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'x' }] }).ok, false)
})

// r2 (jak F08 r1 P2): fără conversii implicite ale blocurilor; mesajul de refuz nu promite nimic despre reîncercări
Deno.test('r2: conținut care nu e listă / bloc `text` cu altceva decât un șir = incomplet; mai multe blocuri text se unesc', () => {
  for (const content of [undefined, null, '{"x":1}', { type: 'text', text: 'x' }]) {
    const v = verdictRaspunsAi({ stop_reason: 'end_turn', content })
    assert.deepEqual([v.ok, !v.ok && v.motiv], [false, 'incomplet'], JSON.stringify(content))
  }
  for (const text of [7, { a: 1 }, ['x'], null, undefined]) {
    const v = verdictRaspunsAi({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"x":1}' }, { type: 'text', text }] })
    assert.deepEqual([v.ok, !v.ok && v.motiv], [false, 'incomplet'], JSON.stringify(text))
  }
  const v = verdictRaspunsAi({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: '{"a":' }, null, { type: 'text', text: '1}' }] })
  assert.deepEqual(v, { ok: true, text: '{"a":\n1}' })
})

Deno.test('r2: mesajele de refuz spun că nu s-a scris nimic și NU promit „nu se reîncearcă”', () => {
  for (const d of [r('max_tokens'), { ...r('refusal'), stop_details: { category: 'cyber' } }, r('pause_turn'), r('end_turn', '')]) {
    const v = verdictRaspunsAi(d)
    assert.equal(v.ok, false)
    if (!v.ok) { assert.match(v.mesaj, /nu s-a scris nimic/); assert.doesNotMatch(v.mesaj, /reîncearc/i) }
  }
  const f = verdictRaspunsAi({ ...r('refusal'), stop_details: { category: 'cyber' } })
  assert.match(!f.ok ? f.mesaj : '', /refuzat cererea \(filtru de siguranță, categoria cyber\)/)
})
