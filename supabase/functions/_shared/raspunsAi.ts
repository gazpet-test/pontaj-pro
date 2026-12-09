// Verdictul unui răspuns Anthropic Messages, ÎNAINTEA oricărei scrieri / avansări de cursor (F08, audit edge 09.12.2026; L21).
// O singură definiție pentru funcțiile care persistă rezultatul AI (ofertare-cerinte, ofertare-acoperire, ofertare-clarificari-propune):
//   - stop_reason trebuie să spună „terminat” (end_turn / stop_sequence); max_tokens = trunchiat, refusal = refuz,
//     orice altceva (lipsă, pause_turn, tool_use, necunoscut) = incomplet → nimic scris, nimic recuperat din fragmente;
//   - conținutul e o listă; blocurile `text` au text de tip șir (r2, jak F08 r1: fără conversii implicite — un bloc `text` cu
//     altceva decât un șir = răspuns incomplet, nu „[object Object]”); textul unit trebuie să fie nevid.
// Răspunsul refuzat NU se repară (fără regex pe obiecte, fără listă parțială): eroarea se întoarce, apelantul nu scrie.
// r2: mesajele NU promit nimic despre reîncercări (workerul de extragere reîncearcă erorile de câteva ori; ecranul nu) — spun doar că
// nu s-a scris nimic și ce poate face omul.

export type MotivRefuzAi = 'trunchiat' | 'refuz' | 'incomplet' | 'fara_text'
export type VerdictAi = { ok: true; text: string } | { ok: false; motiv: MotivRefuzAi; mesaj: string }

const OPRIRI_COMPLETE = new Set(['end_turn', 'stop_sequence'])

export function verdictRaspunsAi(data: unknown): VerdictAi {
  const d = data as { stop_reason?: unknown; stop_details?: { category?: unknown } | null; content?: unknown } | null
  const sr = d?.stop_reason
  if (sr === 'max_tokens') {
    return { ok: false, motiv: 'trunchiat', mesaj: 'Răspunsul AI s-a tăiat la limita de tokeni — nu s-a scris nimic. Reia cu o bucată / felie mai mică.' }
  }
  if (sr === 'refusal') {
    const cat = typeof d?.stop_details?.category === 'string' && d.stop_details.category ? `, categoria ${d.stop_details.category.slice(0, 40)}` : ''
    return { ok: false, motiv: 'refuz', mesaj: `Modelul AI a refuzat cererea (filtru de siguranță${cat}) — nu s-a scris nimic. Verifică documentul.` }
  }
  if (typeof sr !== 'string' || !OPRIRI_COMPLETE.has(sr)) {
    return { ok: false, motiv: 'incomplet', mesaj: `Răspunsul AI nu e complet (stop_reason: ${typeof sr === 'string' ? sr.slice(0, 40) : 'lipsă'}) — nu s-a scris nimic.` }
  }
  const c = d?.content
  if (!Array.isArray(c)) return { ok: false, motiv: 'incomplet', mesaj: 'Răspunsul AI nu are conținut — nu s-a scris nimic.' }
  const blocuriText = c.filter((b) => b && typeof b === 'object' && (b as { type?: unknown }).type === 'text')
  if (blocuriText.some((b) => typeof (b as { text?: unknown }).text !== 'string')) {
    return { ok: false, motiv: 'incomplet', mesaj: 'Răspunsul AI are un bloc de text nevalid — nu s-a scris nimic.' }
  }
  const text = blocuriText.map((b) => (b as { text: string }).text).join('\n')
  if (!text.trim()) return { ok: false, motiv: 'fara_text', mesaj: 'Răspunsul AI nu are text — nu s-a scris nimic.' }
  return { ok: true, text }
}
