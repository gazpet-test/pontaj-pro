// detect_plate_orphan_msgs v4 - 14.10.2026 (securitate etapa 2 grup A) — logica funcției (index.ts doar pornește serverul).
// v4: scos complet antetul intern de ocolire „MCP” (v3 îl compara cu un literal scris în cod, verify_jwt=false →
//     oricine îl știa pornea procesare AI plătită + UPDATE logistica_alimentari). Niciun consumator intern găsit
//     (cron, funcții/trigger-e BD, pg_net, alte edge, jurnale 48h). Poarta e acum în acces.ts: JWT-ul sesiunii +
//     owner SAU (rol admin_logistica ȘI modulul 'logistica'). Restul codului e identic cu v24, cu trei excepții:
//     un tip `any` (vezi mai jos) și dependențele injectate (Deps: client, cheia Anthropic, fetch), ca handler_test.ts
//     să poată verifica fără rețea că nimic nu se citește / nu se cheltuie înaintea porții.
//     Revenire: supabase/functions_retrase/revenire_grupa/detect_plate_orphan_msgs.v24.ts
// v5 - 18.10.2026: Haiku 4.5 → Haiku 5.5 (_shared/haiku55.ts): gândire oprită explicit (pe 5.5 e pornită implicit), max_tokens
//     400 → 600 (tokenizer ~30% mai mare), cost pe prețul nou (0,10 / 0,50 $ pe 1M), refuzul filtrului de siguranță tratat ca
//     parse_failed (același rând în BD), nu ca excepție.
// v6 - 06.12.2026 (decizie owner, după auditul importului de motorină): OCR-ul e DOAR PROPUNERE.
//     - Nu mai scrie nimic în logistica_alimentari: nici poză, nici autor / dată, nici sursa_alocare_santier / ocr_status.
//       (v5 înlocuia poza și decizia OCR manuală ale alimentării și punea mai multe bonuri pe aceeași alimentare.)
//     - Propunerea stă pe rândul mesajului (whatsapp_messages_processed): plate_detected + detection_confidence + alimentare_id =
//       candidata, cu status 'ambig' (valoare deja acceptată de CHECK-ul tabelului = „potrivire găsită, neconfirmată de om”;
//       o stare dedicată `propus` + confirmarea prin RPC sunt în docs/logistica/IMPORT_MOTORINA_V2.md, felia F4).
//     - Candidata = alimentarea fără șantier a vehiculului, cea mai apropiată de ziua mesajului, FĂRĂ dovadă existentă (poză sau
//       decizie OCR manuală) și nereferită de alt mesaj; mai multe candidate la aceeași distanță sau doar candidate cu dovadă /
//       ocupate = propunere fără candidată (omul alege). Răspunsul spune pentru fiecare mesaj starea și candidatele.
//     - Scrierile pe mesaj sunt CAS (status încă 'pending_plate_detection' și plate_detected încă NULL; 0 rânduri = conflict, nimic
//       declarat), cu eroarea verificată: un UPDATE picat nu mai e raportat ca succes. Citirile de vehicule / alimentări picate =
//       eroare (nu „fără potrivire”), ca un mesaj să nu ajungă definitiv 'no_match' din cauza unei erori de citire.
//     - Răspunsul AI e validat ca schemă (placuta text sau null, confidence număr finit în [0, 1]); altfel parse_failed.
//     r3 (review Jakarinos): SLUG NOU `wa-ocr-propuneri`. Ecranul nou nu mai cheamă niciodată slug-ul vechi `detect_plate_orphan_msgs` (care în
//     producție poate fi încă v5 = atașare automată): destinația e distinctă, deci nicio fereastră între sondă și POST în care să se execute v5.
//     Slug-ul vechi rămâne în repo doar ca stub 410 (de publicat de chat), ca rag-normative / extract_external_bon.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { poartaPlate } from './acces.ts'
import { faraGandire } from '../_shared/gandire.ts'
import { costApel, HAIKU_55, mesajRefuz, textRaspuns } from '../_shared/haiku55.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MODEL = HAIKU_55
// numele funcției în jurnalul de consum (ai_usage_log.function_name); rândurile vechi au 'detect_plate_orphan_msgs'
export const SLUG = 'wa-ocr-propuneri'
const MAX_BATCH = 30
const WINDOW_HOURS = 96
// Câte alimentări fără șantier ale vehiculului se citesc din fereastră (toate candidatele, nu doar cea mai recentă).
const MAX_CANDIDATE = 50
// Statusul mesajului cât e în coada OCR; propunerea îl scoate din coadă (plate_detected ≠ NULL) și îl pune pe 'ambig'.
export const STATUS_COADA = 'pending_plate_detection'
export const STATUS_PROPUNERE = 'ambig'
// deciziile OCR luate de un om = dovadă existentă pe alimentare (aceeași listă ca în ImportWhatsAppModal.jsx)
export const OCR_DECIZII_MANUALE = ['accepted_manual', 'rejected_manual']

const PLATE_PROMPT = `Esti un OCR expert pentru identificarea plăcuțelor auto din Romania.
Analizeaza poza si extrage UNA SINGURA placuta auto vizibila (sau cod intern UT).

Format plăcuța România:
- 1-2 litere (județ: PH, B, IF, MS, CJ, etc.) + 2 cifre (sau 3) + 2-4 litere
- Exemplu: PH 21 LBO, B 123 ABC, MS 09 HUT
- IGNORĂ alte numere de pe poza (km, ore, totaluri, etc.)

Dacă pe poza apare plăcuța MAȘINII (spate auto): returnează plăcuța vizibilă.
Dacă pe poza apare bonul fiscal cu plăcuța scrisă manual la mijloc: returnează acea plăcuța.
Dacă există MAI MULTE poze - returnează DOAR cea mai clară plăcuța.
Dacă NU se vede clar nicio plăcuța: returnează null.

Format CODURI INTERNE Gazpet (utilaje fără placuta normală):
- UT001, UT123, TST00045 etc. - returnează exact formatul

Returneaza STRICT JSON valid:
{
  "placuta": "PH 21 LBO" SAU "UT123" SAU null,
  "placuta_raw": string brut SAU null,
  "sursa": "placuta_auto_spate" / "bon_handwritten" / "bon_print" / null,
  "confidence": numar 0-1,
  "notes": string scurt
}`

async function downloadPozaAsBase64(
  // v4: `any` în loc de ReturnType<typeof createClient> — tiparea supabase-js nouă pica `deno check` (TS2345); fără efect la rulare
  // deno-lint-ignore no-explicit-any
  supabaseService: any, path: string,
): Promise<{ base64: string; contentType: string }> {
  const { data, error } = await supabaseService.storage
    .from('whatsapp-motorina-bonuri').download(path)
  if (error) throw new Error(`Storage: ${error.message}`)
  if (!data) throw new Error('No data')
  const buffer = await data.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)))
  }
  const base64 = btoa(binary)
  const ext = path.split('.').pop()?.toLowerCase() || 'jpg'
  const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
  return { base64, contentType }
}

async function callVision(
  doFetch: typeof fetch, apiKey: string, base64: string, contentType: string,
  supabaseService: Deps['supa'], msgId: number,
): Promise<{ text: string; tokensIn: number; tokensOut: number; refuz: string | null; stopReason: string | null }> {
  const resp = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 600, thinking: faraGandire(MODEL), system: PLATE_PROMPT,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: contentType, data: base64 } },
        { type: 'text', text: 'Identifica placuta auto din poza. Returneaza JSON.' }
      ]}],
    }),
  })
  // Inclusiv răspunsurile eșuate, refuzate sau trunchiate care raportează consum.
  try {
    const d = await resp.clone().json()
    if (resp.ok || d?.usage) {
      const u = d?.usage || {}
      await supabaseService.from('ai_usage_log').insert({
        function_name: SLUG, model: MODEL,
        tokens_in: u.input_tokens || 0, tokens_out: u.output_tokens || 0,
        cost_usd: costApel(MODEL, u), ref_table: 'whatsapp_messages_processed', ref_id: msgId,
      })
    }
  } catch (_) { /* nu blocheaza */ }
  if (!resp.ok) throw new Error(`Anthropic ${resp.status}`)
  const data = await resp.json()
  return {
    text: textRaspuns(data),
    tokensIn: data.usage?.input_tokens || 0,
    tokensOut: data.usage?.output_tokens || 0,
    refuz: mesajRefuz(data),
    stopReason: data.stop_reason || null,
  }
}

function extractJson(raw: string): Record<string, unknown> | null {
  try { return JSON.parse(raw.trim()) }
  catch {
    const match = raw.match(/\{[\s\S]*\}/)
    if (!match) return null
    try { return JSON.parse(match[0]) } catch { return null }
  }
}

// v6: schema răspunsului AI (L21), strictă: cheia `placuta` OBLIGATORIE (null sau text nevid), cheia `confidence` OBLIGATORIE (număr finit în
// [0, 1]; textul numeric e acceptat). Orice lipsă / alt tip = null → parse_failed (rândul primește FAILED, nu „nicio plăcuță” — lipsa rezultatului nu
// devine rezultat negativ; review r1).
export function valideazaRaspunsPlacuta(parsed: Record<string, unknown> | null): { placuta: string | null; confidence: number; notes: string } | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  if (!Object.hasOwn(parsed, 'placuta') || !Object.hasOwn(parsed, 'confidence')) return null
  const p = parsed.placuta
  if (p !== null && (typeof p !== 'string' || !p.trim())) return null
  const placuta = typeof p === 'string' ? p.trim() : null
  const c = parsed.confidence
  if (typeof c !== 'number' && !(typeof c === 'string' && c.trim())) return null
  const confidence = Number(c)
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null
  const notes = typeof parsed.notes === 'string' ? parsed.notes.slice(0, 300) : ''
  return { placuta, confidence, notes }
}

export function normalizePlate(p: string | null): string {
  if (!p) return ''
  return p.toUpperCase().replace(/[\s\-\.]+/g, '')
}

// v6 (r2, L17): ziua calendaristică în fusul României, nu UTC (un mesaj de la 00:30 ora locală e „azi”, nu „ieri”). Format AAAA-LL-ZZ.
const FUS = 'Europe/Bucharest'
const fmtZi = new Intl.DateTimeFormat('en-CA', { timeZone: FUS, year: 'numeric', month: '2-digit', day: '2-digit' })
export function ziLocala(d: Date): string {
  return fmtZi.format(d)  // en-CA = AAAA-LL-ZZ
}
function ziUtcMs(zi: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(zi)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

// v6: alegerea candidatei dintre alimentările fără șantier ale vehiculului din fereastră. Pură (testabilă fără BD).
//  - cu dovadă (poză sau decizie OCR manuală) sau ocupate (referite de alt mesaj) → nu se propun, doar se numără;
//  - dintre restul, cea mai apropiată de ziua mesajului (zile calendaristice, ziua mesajului în fusul României);
//  - mai multe la aceeași distanță minimă → `candidati_echivalenti` > 1 și NICIO candidată (omul alege);
//  - lista trunchiată (≥ MAX_CANDIDATE rânduri citite) → NICIO candidată (nu știm dacă cea mai apropiată a fost citită; L12/L23).
export type Candidata = { id: number; data_alimentare: string; cantitate_litri?: number | string | null
  whatsapp_poza_path?: string | null; ocr_status?: string | null }
export type Alegere = {
  candidata: { id: number; data_alimentare: string; cantitate_litri: number | null; distanta_zile: number } | null
  candidati: number; candidati_cu_dovada: number; candidati_ocupati: number; candidati_echivalenti: number; candidati_trunchiat: boolean
}
export function alegeCandidata(msgDt: Date, randuri: Candidata[], ocupate: Set<number>, trunchiat = false): Alegere {
  const ziMsg = ziUtcMs(ziLocala(msgDt)) as number
  const rez: Alegere = { candidata: null, candidati: randuri.length, candidati_cu_dovada: 0, candidati_ocupati: 0, candidati_echivalenti: 0, candidati_trunchiat: trunchiat }
  const libere: { r: Candidata; d: number }[] = []
  for (const r of randuri) {
    if (r.whatsapp_poza_path || OCR_DECIZII_MANUALE.includes(r.ocr_status || '')) { rez.candidati_cu_dovada++; continue }
    if (ocupate.has(Number(r.id))) { rez.candidati_ocupati++; continue }
    const zi = ziUtcMs(String(r.data_alimentare || '').slice(0, 10))
    if (zi === null) continue  // dată nereprezentabilă: nu e candidată (nu ghicim)
    libere.push({ r, d: Math.abs(Math.round((zi - ziMsg) / 86400000)) })
  }
  if (!libere.length || trunchiat) return rez
  const dMin = Math.min(...libere.map(x => x.d))
  const laMin = libere.filter(x => x.d === dMin).sort((a, b) => Number(a.r.id) - Number(b.r.id))
  rez.candidati_echivalenti = laMin.length
  if (laMin.length !== 1) return rez
  const c = laMin[0].r
  const litri = c.cantitate_litri === null || c.cantitate_litri === undefined || c.cantitate_litri === '' ? null : Number(c.cantitate_litri)
  rez.candidata = { id: Number(c.id), data_alimentare: String(c.data_alimentare).slice(0, 10),
    cantitate_litri: Number.isFinite(litri as number) ? litri : null, distanta_zile: dMin }
  return rez
}

// Dependențele injectate: în producție clientul service + cheia din env + fetch; în teste, simulări care numără.
// deno-lint-ignore no-explicit-any
export type Deps = { supa: any; API_KEY: string | undefined; fetch: typeof fetch }

// r4 (L10): singura excepție al cărei mesaj ajunge la client e cea a NOASTRĂ, de configurare (env lipsă), marcată prin tip — nu dedusă din text.
export class EroareConfigurare extends Error {
  constructor(m: string) { super(m); this.name = 'EroareConfigurare' }
}

export function depsReale(): Deps {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl) throw new EroareConfigurare('SUPABASE_URL lipsă')
  if (!supabaseServiceKey) throw new EroareConfigurare('SUPABASE_SERVICE_ROLE_KEY lipsă')
  return { supa: createClient(supabaseUrl, supabaseServiceKey), API_KEY: Deno.env.get('ANTHROPIC_API_KEY'), fetch }
}

// propus = candidată unică scrisă pe mesaj; fara_candidata = vehicul găsit, alimentări în fereastră, dar niciuna de propus (omul alege);
// fara_alimentare = vehicul găsit, nicio alimentare fără șantier în fereastră (ca înainte: 'no_match'); conflict = alt apel a scris
// între timp (nimic scris aici); eroare = citire / scriere picată (mesajul rămâne în coadă).
export type Stare = 'propus' | 'fara_candidata' | 'fara_alimentare' | 'fara_vehicul' | 'fara_placuta' | 'esuat' | 'conflict' | 'eroare'
export interface ResultItem {
  msg_id: number; placuta: string | null; confidence: number
  stare: Stare
  // compatibilitate cu ecranul vechi: nimic nu se mai atașează, deci rămâne mereu null
  matched_alim_id: null
  alimentare_candidata: Alegere['candidata'] | null
  candidati?: number; candidati_cu_dovada?: number; candidati_ocupati?: number; candidati_echivalenti?: number; candidati_trunchiat?: boolean
  notes?: string; error?: string
}

// v6 (r2, L10): în răspuns merg doar categorii de eroare, nu mesajele brute ale serviciilor (căi, detalii SQL); detaliul rămâne în jurnalul funcției.
export function categorieEroare(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/^Anthropic \d{3}$/.test(m)) return m
  if (m.startsWith('Storage:') || m === 'No data') return 'descărcarea pozei a eșuat'
  return 'eroare internă'
}

// Versiunea contractului acestui handler: ecranul o citește cu GET înainte să pornească OCR-ul (fără Authorization, fără cost), ca să nu lanseze un
// edge vechi (v5, care atașa automat) sub promisiunea „doar propunere” (review r1, P1). v5 răspunde la același GET cu 401, deci sonda e sigură pe ambele.
export const VERSIUNE = 6

// faDeps = fabrica de dependențe, chemată LENEȘ: după OPTIONS / GET și în interiorul try. Dacă inițializarea aruncă
// (env lipsă, client), OPTIONS rămâne 200, iar POST primește 500 JSON cu CORS (review Jakarinos r2, PR #707).
export async function handler(req: Request, faDeps: () => Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  // sonda de versiune: nu citește nimic, nu cheamă nimic, nu cere drept (nu dezvăluie decât numărul contractului)
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ versiune: VERSIUNE, doar_propunere: true }), {
      status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })
  }

  try {
    const deps = faDeps()
    const supabaseService = deps.supa

    // Poarta înaintea oricărei alte lucrări (și înaintea mesajelor despre configurare).
    const acces = await poartaPlate(req, supabaseService)
    if (!acces.ok) {
      return new Response(JSON.stringify({ error: acces.error }), {
        status: acces.status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    }

    const anthropicKey = deps.API_KEY
    if (!anthropicKey) {
      return new Response(JSON.stringify({ error: 'ANTHROPIC_API_KEY missing' }), {
        status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    }

    const { data: orphans, error: fetchErr } = await supabaseService
      .from('whatsapp_messages_processed')
      .select('id, msg_dt, autor, photo_path, caption_preview')
      .eq('status', STATUS_COADA)
      .is('plate_detected', null)
      .not('photo_path', 'is', null)
      .order('msg_dt', { ascending: false })
      .limit(MAX_BATCH)

    if (fetchErr) {
      // r3 (L10): detaliul (poate conține SQL / căi) rămâne în jurnal; clientul primește categoria
      console.error('[plate-detect] citire coada:', fetchErr.message)
      return new Response(JSON.stringify({ error: 'citirea cozii a eșuat' }), {
        status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    }

    // r3: și răspunsul pentru coada goală poartă contractul (meta), altfel ecranul ar lua terminarea normală drept „edge vechi”
    if (!orphans || orphans.length === 0) {
      return new Response(JSON.stringify({
        success: true, summary: { total: 0, plates_detected: 0, propuse: 0, fara_candidata: 0, fara_alimentare: 0, conflicte: 0, errors: 0, matched: 0 },
        results: [], message: 'Niciun mesaj orfan de procesat',
        meta: { model: MODEL, tokens_in: 0, tokens_out: 0, cost_usd: 0, versiune: VERSIUNE, doar_propunere: true },
      }), { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
    }

    // v6: o citire picată a vehiculelor = 500 înaintea oricărui apel plătit (altfel toate plăcuțele deveneau definitiv 'no_match').
    const { data: vehicles, error: vehErr } = await supabaseService
      .from('logistica_active')
      .select('id, nr_inmatriculare, cod_intern')
      .eq('vandut', false)
      .eq('deep_sleep', false)
    if (vehErr) {
      console.error('[plate-detect] citire vehicule:', vehErr.message)
      return new Response(JSON.stringify({ error: 'citirea vehiculelor a eșuat' }), {
        status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    }

    const results: ResultItem[] = []
    let totalTokensIn = 0, totalTokensOut = 0, costUsd = 0
    // alimentările deja propuse în acest lot: a doua poză cu același vehicul nu primește aceeași candidată
    const propuseInLot = new Set<number>()

    console.log(`[plate-detect] START user=${acces.userId} | orphans=${orphans.length}`)

    // Scrierea pe mesaj: CAS pe starea de coadă (status 'pending_plate_detection' + plate_detected NULL).
    // Întoarce 'ok' | 'conflict' (0 rânduri: alt apel l-a procesat între timp) | 'eroare' (detaliul în jurnal, nu în răspuns — L10).
    const scrieMesaj = async (msgId: number, valori: Record<string, unknown>): Promise<'ok' | 'conflict' | 'eroare'> => {
      const { data, error } = await supabaseService.from('whatsapp_messages_processed')
        .update(valori)
        .eq('id', msgId)
        .eq('status', STATUS_COADA)
        .is('plate_detected', null)
        .select('id')
      if (error) { console.error(`[plate-detect] scriere mesaj #${msgId}:`, error.message); return 'eroare' }
      return Array.isArray(data) && data.length > 0 ? 'ok' : 'conflict'
    }
    // Rezultatul scrierii pe item: starea dorită doar dacă rândul a fost chiar scris. O eroare de transport NU dovedește că scrierea n-a avut loc
    // (L05): starea e „necunoscută”, iar ecranul recitește coada.
    const aplica = (result: ResultItem, scris: 'ok' | 'conflict' | 'eroare', stareOk: Stare) => {
      if (scris === 'ok') result.stare = stareOk
      else if (scris === 'conflict') { result.stare = 'conflict'; result.error = 'mesajul a fost procesat între timp de alt apel; nimic scris aici' }
      else { result.stare = 'eroare'; result.error = 'scriere mesaj eșuată: stare necunoscută, se recitește coada' }
    }

    for (const msg of orphans) {
      const result: ResultItem = { msg_id: msg.id as number, placuta: null, confidence: 0, stare: 'eroare', matched_alim_id: null, alimentare_candidata: null }

      try {
        const { base64, contentType } = await downloadPozaAsBase64(supabaseService, msg.photo_path as string)
        const visionRes = await callVision(deps.fetch, anthropicKey, base64, contentType, supabaseService, msg.id as number)
        totalTokensIn += visionRes.tokensIn
        totalTokensOut += visionRes.tokensOut
        // costul pe APEL: pragul de 100K tokeni al Haiku 5.5 se judecă pe fiecare prompt, nu pe totalul lotului
        costUsd += costApel(MODEL, { input_tokens: visionRes.tokensIn, output_tokens: visionRes.tokensOut })

        const incomplet = visionRes.stopReason === 'max_tokens'
        const parsed = incomplet || visionRes.refuz || !visionRes.text.trim() ? null : valideazaRaspunsPlacuta(extractJson(visionRes.text))
        if (!parsed) {
          result.error = incomplet ? 'Raspuns AI incomplet (max_tokens); reincearca' : visionRes.refuz ? `refuz_ai: ${visionRes.refuz}` : 'parse_failed'
          const scris = await scrieMesaj(msg.id as number, { status: 'no_match', plate_detected: 'FAILED' })
          const err = result.error
          aplica(result, scris, 'esuat')
          if (scris === 'ok') result.error = err
          results.push(result)
          continue
        }

        const { placuta, confidence } = parsed
        result.placuta = placuta
        result.confidence = confidence
        result.notes = parsed.notes

        if (!placuta || confidence < 0.5) {
          const scris = await scrieMesaj(msg.id as number, { status: 'no_match', plate_detected: placuta || 'NONE', detection_confidence: confidence })
          aplica(result, scris, 'fara_placuta')
          results.push(result)
          continue
        }

        const placNorm = normalizePlate(placuta)
        const vehicleMatch = (vehicles || []).find((v: Record<string, unknown>) => {
          const vn = normalizePlate((v.nr_inmatriculare as string) || '')
          const cn = normalizePlate((v.cod_intern as string) || '')
          return vn === placNorm || cn === placNorm
        })

        if (!vehicleMatch) {
          const scris = await scrieMesaj(msg.id as number, { plate_detected: placuta, detection_confidence: confidence, status: 'no_match' })
          aplica(result, scris, 'fara_vehicul')
          result.notes = `Placuta ${placuta} nu există în BD vehicule`
          results.push(result)
          continue
        }

        const msgDt = new Date(msg.msg_dt as string)
        // fereastra ±96 h, pe zile calendaristice în fusul României (data_alimentare e o dată, fără oră)
        const dtStart = ziLocala(new Date(msgDt.getTime() - WINDOW_HOURS * 3600000))
        const dtEnd = ziLocala(new Date(msgDt.getTime() + WINDOW_HOURS * 3600000))

        // v6: toate candidatele din fereastră (nu doar cea mai recentă), cu dovada existentă; eroarea de citire = eroare pe mesaj
        // (rămâne în coadă), nu „fără potrivire”.
        const { data: alimRows, error: alimErr } = await supabaseService
          .from('logistica_alimentari')
          .select('id, data_alimentare, cantitate_litri, whatsapp_poza_path, ocr_status')
          .eq('active_id', vehicleMatch.id as number)
          .is('site_id', null)
          .gte('data_alimentare', dtStart)
          .lte('data_alimentare', dtEnd)
          .order('data_alimentare', { ascending: false })
          .limit(MAX_CANDIDATE)
        if (alimErr) {
          console.error(`[plate-detect] citire alimentari msg #${msg.id}:`, alimErr.message)
          result.stare = 'eroare'; result.error = 'citirea alimentărilor a eșuat; mesajul nu a fost marcat'
          results.push(result)
          continue
        }
        const candidate = (alimRows || []) as Candidata[]
        const trunchiat = candidate.length >= MAX_CANDIDATE

        if (candidate.length === 0) {
          const scris = await scrieMesaj(msg.id as number, { plate_detected: placuta, detection_confidence: confidence, status: 'no_match' })
          aplica(result, scris, 'fara_alimentare')
          result.candidati = 0
          result.notes = `Placuta ${placuta} identificată dar nicio alimentare fără șantier în window`
          results.push(result)
          continue
        }

        // alimentările deja referite de alt mesaj (orice status) nu se mai propun: un bon pe alimentare
        const ids = candidate.map(c => Number(c.id))
        const { data: refs, error: refErr } = await supabaseService
          .from('whatsapp_messages_processed')
          .select('alimentare_id')
          .in('alimentare_id', ids)
          .neq('id', msg.id as number)
        if (refErr) {
          console.error(`[plate-detect] citire referinte msg #${msg.id}:`, refErr.message)
          result.stare = 'eroare'; result.error = 'citirea referințelor a eșuat; mesajul nu a fost marcat'
          results.push(result)
          continue
        }
        const ocupate = new Set<number>(propuseInLot)
        for (const r of (refs || []) as { alimentare_id: number | null }[]) if (r.alimentare_id != null) ocupate.add(Number(r.alimentare_id))

        const alegere = alegeCandidata(msgDt, candidate, ocupate, trunchiat)
        result.candidati = alegere.candidati
        result.candidati_cu_dovada = alegere.candidati_cu_dovada
        result.candidati_ocupati = alegere.candidati_ocupati
        result.candidati_echivalenti = alegere.candidati_echivalenti
        result.candidati_trunchiat = alegere.candidati_trunchiat

        if (!alegere.candidata) {
          // vehicul identificat, dar nicio candidată de propus: rămâne la om (status 'ambig', fără alimentare_id)
          const scris = await scrieMesaj(msg.id as number, { plate_detected: placuta, detection_confidence: confidence, status: STATUS_PROPUNERE, alimentare_id: null })
          aplica(result, scris, 'fara_candidata')
          result.notes = alegere.candidati_trunchiat
            ? `prea multe alimentări fără șantier în fereastră (≥ ${MAX_CANDIDATE}): alege omul`
            : alegere.candidati_echivalenti > 1
              ? `${alegere.candidati_echivalenti} alimentări la aceeași distanță: alege omul`
              : alegere.candidati_ocupati > 0 && alegere.candidati_cu_dovada + alegere.candidati_ocupati === alegere.candidati
                ? 'alimentările din fereastră sunt deja referite de alte mesaje sau au dovadă'
                : 'alimentările din fereastră au deja poză sau decizie OCR manuală'
          results.push(result)
          continue
        }

        // PROPUNEREA: doar pe mesaj. Alimentarea nu se atinge (poză, autor, dată, sursa_alocare_santier, ocr_status rămân ale ei).
        const scris = await scrieMesaj(msg.id as number, {
          plate_detected: placuta, detection_confidence: confidence, status: STATUS_PROPUNERE, alimentare_id: alegere.candidata.id,
        })
        aplica(result, scris, 'propus')
        if (scris === 'ok') {
          result.alimentare_candidata = alegere.candidata
          propuseInLot.add(alegere.candidata.id)
        }
        results.push(result)
      } catch (e) {
        result.stare = 'eroare'
        result.error = categorieEroare(e)
        console.error(`[plate-detect] FAIL msg #${msg.id}:`, e instanceof Error ? e.message : e)
        results.push(result)
      }
    }

    const summary = {
      total: results.length,
      plates_detected: results.filter(r => r.placuta).length,
      propuse: results.filter(r => r.stare === 'propus').length,
      fara_candidata: results.filter(r => r.stare === 'fara_candidata').length,
      fara_alimentare: results.filter(r => r.stare === 'fara_alimentare').length,
      conflicte: results.filter(r => r.stare === 'conflict').length,
      errors: results.filter(r => r.error).length,
      matched: 0,  // v6: nimic nu se mai atașează automat (cheie păstrată pentru ecranul vechi)
    }
    console.log(`[plate-detect] OK user=${acces.userId} | ${JSON.stringify(summary)} | $${costUsd.toFixed(5)}`)

    return new Response(JSON.stringify({
      success: true, summary, results,
      meta: { model: MODEL, tokens_in: totalTokensIn, tokens_out: totalTokensOut, cost_usd: Number(costUsd.toFixed(5)), versiune: VERSIUNE, doar_propunere: true },
    }), { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })

  } catch (e) {
    // r3/r4 (L10): excepția neprinsă pleacă spre client doar ca „eroare internă” (detaliul în jurnal). Singura excepție: EroareConfigurare,
    // aruncată de fabrica de dependențe (env lipsă) — mesaj al nostru, fix, util la diagnostic (PR #707); identificată prin TIP, nu prin text.
    console.error('[plate-detect] Unhandled:', e)
    return new Response(JSON.stringify({ error: e instanceof EroareConfigurare ? e.message : 'eroare internă' }), {
      status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })
  }
}
