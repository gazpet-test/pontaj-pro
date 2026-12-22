import { deepStrictEqual as assertEquals } from 'node:assert/strict'
import { faraGandire, SONNET_55 } from './gandire.ts'
import { ID } from './modele.mjs'

Deno.test('faraGandire: Sonnet 5.5 → between_tools (disabled = 400); celelalte modele → disabled', () => {
  assertEquals(SONNET_55, ID.SONNET_55)
  assertEquals(faraGandire(ID.SONNET_55), { type: 'between_tools' })
  for (const m of [ID.HAIKU_55, ID.SONNET_5, ID.OPUS_5, ID.HAIKU_45_20251001]) assertEquals(faraGandire(m), { type: 'disabled' })
})
