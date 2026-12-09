// F05 r2 (09.12.2026): limita pe PIN-uri greșite a paginilor QR publice (_shared/qrPinLimita.ts).
// Paritate (L19): qr-alimentare-submit (F04, PR separat) are aceeași limită pe același jurnal. Cât timp F04 nu e în același arbore,
// paritatea se verifică pe sursa lui dacă o găsește; după ce F04 e pe main, testul cere ca valorile EXPORTATE să fie aceleași.
import { strict as assert } from 'node:assert'
import { FEREASTRA_PIN_MIN, MAX_ESECURI_PIN_IP, MAX_ESECURI_PIN_UTILAJ, ipDin, numarValid } from './qrPinLimita.ts'

Deno.test('pragurile: 15 minute, 10 pe utilaj, 10 pe IP (scrise de mână, ca în F04)', () => {
  assert.deepEqual([FEREASTRA_PIN_MIN, MAX_ESECURI_PIN_UTILAJ, MAX_ESECURI_PIN_IP], [15, 10, 10])
})

Deno.test('numarValid: doar întregi finiți nenegativi', () => {
  for (const n of [0, 1, 9, 10]) assert.equal(numarValid(n), true, String(n))
  for (const n of [-1, 1.5, NaN, Infinity, null, undefined, '3']) assert.equal(numarValid(n), false, String(n))
})

Deno.test('ipDin: primul din x-forwarded-for, curățat; lipsă = null', () => {
  assert.equal(ipDin(new Request('http://x/', { headers: { 'x-forwarded-for': ' 10.0.0.1 , 172.16.0.1' } })), '10.0.0.1')
  assert.equal(ipDin(new Request('http://x/')), null)
})

Deno.test('paritate cu qr-alimentare-submit: dacă handler-ul exportă pragurile limitei, sunt aceleași', async () => {
  const sursa = await Deno.readTextFile(new URL('../qr-alimentare-submit/handler.ts', import.meta.url))
  if (!/export const FEREASTRA_PIN_MIN/.test(sursa)) {
    console.warn('[paritate] qr-alimentare-submit nu are încă limita F04 în acest arbore (PR separat) — paritatea se verifică după merge')
    return
  }
  const prag = (nume: string) => Number(new RegExp(`export const ${nume} = (\\d+);`).exec(sursa)?.[1])
  assert.deepEqual([prag('FEREASTRA_PIN_MIN'), prag('MAX_ESECURI_PIN_UTILAJ'), prag('MAX_ESECURI_PIN_IP')], [FEREASTRA_PIN_MIN, MAX_ESECURI_PIN_UTILAJ, MAX_ESECURI_PIN_IP])
  // aceleași filtre pe jurnal: rezultat='pin_invalid' + error_msg='no match'
  assert.ok(sursa.includes('.eq("rezultat", "pin_invalid").eq("error_msg", "no match")'))
})
