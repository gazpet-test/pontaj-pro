// Verdictul unui răspuns Anthropic Messages, ÎNAINTEA oricărei scrieri / avansări de cursor (F08, audit edge 09.12.2026; L21).
// O singură definiție pentru funcțiile care persistă rezultatul AI (ofertare-cerinte, ofertare-acoperire, ofertare-clarificari-propune):
//   - stop_reason trebuie să spună „terminat” (end_turn / stop_sequence); max_tokens = trunchiat, refusal = refuz,
//     orice altceva (lipsă, pause_turn, tool_use, necunoscut) = incomplet → nimic scris, nimic recuperat din fragmente;
//   - textul (blocurile `text`) trebuie să fie nevid.
// Răspunsul refuzat NU se repară (fără regex pe obiecte, fără listă parțială): eroarea se întoarce, apelantul nu scrie.
import { mesajRefuz, textRaspuns } from './haiku55.ts'

export type MotivRefuzAi = 'trunchiat' | 'refuz' | 'incomplet' | 'fara_text'
export type VerdictAi = { ok: true; text: string } | { ok: false; motiv: MotivRefuzAi; mesaj: string }

const OPRIRI_COMPLETE = new Set(['end_turn', 'stop_sequence'])

export function verdictRaspunsAi(data: unknown): VerdictAi {
  const sr = (data as { stop_reason?: unknown } | null)?.stop_reason
  if (sr === 'max_tokens') {
    return { ok: false, motiv: 'trunchiat', mesaj: 'Răspunsul AI s-a tăiat la limita de tokeni — nu s-a scris nimic. Reia cu o bucată / felie mai mică.' }
  }
  if (sr === 'refusal') {
    return { ok: false, motiv: 'refuz', mesaj: (mesajRefuz(data) ?? 'Modelul AI a refuzat cererea.') + ' Nu s-a scris nimic.' }
  }
  if (typeof sr !== 'string' || !OPRIRI_COMPLETE.has(sr)) {
    return { ok: false, motiv: 'incomplet', mesaj: `Răspunsul AI nu e complet (stop_reason: ${typeof sr === 'string' ? sr.slice(0, 40) : 'lipsă'}) — nu s-a scris nimic.` }
  }
  const text = textRaspuns(data)
  if (!text.trim()) return { ok: false, motiv: 'fara_text', mesaj: 'Răspunsul AI nu are text — nu s-a scris nimic.' }
  return { ok: true, text }
}
