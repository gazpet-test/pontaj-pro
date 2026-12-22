// #51 14.09.2026: autorizat() — owner/responsabil, service_role, sau anon doar cu ofertare_extragere_coada activă.
// ofertare-cerinte v9 (10.09.2026) — model din body (Opus implicit, Sonnet pentru test/economie).
// v8 (10.09.2026) — bucata_max minim 6k (felii de ~2 pagini).
// v7 (10.09.2026) — bucata_max din body + max_tokens 16000.
// v6 (09.09.2026) — Faza 1/2: FĂRĂ TĂIERE, CU PAGINĂ ȘI PASAJ.
// v6: (1) textul nu se mai taie la 180k (doc 98 la Mânăstirea avea 290k → 38%
// nu ajungea la AI, fără niciun marcaj); se împarte în bucăți la ⟦PAGINA N⟧ și se
// procesează O bucată per apel — UI-ul continuă cât timp răspunsul are continua=true.
// (2) fiecare cerință primește sursa_pagina + sursa_pasaj; pasajul e VERIFICAT de
// cod în textul bucății (pasaj_verificat), iar pagina se deduce din marcajul
// dinaintea pasajului găsit — nu pe cuvântul modelului. (3) formularele intră la
// extragere (tip 'formular', prompt propriu). (4) documentele 'partial' se acceptă.
// v5: mod {doc_id} pe caiete/clarificări. v4: CORS. v3: ancore regex. Model: OPUS.
// Insert cu confirmata_de NULL — poarta E2 = Razvan în UI.
// v11 (12.10.2026, MVP loturi 20261024b): (1) poarta pe document — documentEligibil() ÎNAINTE de orice apel AI, în
// ambele moduri (corpus = documentul cerut, fișă = fișa aleasă; fișa NU are excepție în cod); neeligibil = răspuns
// de business {ok:false, blocat_lot:true}, fără throw, zero cost. (2) lotul din numele documentului = parseLot pe
// fragmentele „lot N” (vechiul /LOT\s*(\d)/ dădea „Lot 12” → 1). (3) pe lângă `lot` (text, neschimbat pentru UI) se scriu
// lot_brut (valoarea brută a modelului), lot_domeniu/lot_nr (parseLot pe ea) și lot_sursa ('model' / 'nume_fisier').

import { documentEligibil, mesajLot } from '../_shared/eligibilLot.ts'
import { coloaneLot, lotDinNumeFisier, parseLot, type Lot } from '../_shared/lot.ts'
import { exempleFeedback } from './exemple.ts'
import { verdictRaspunsAi } from '../_shared/raspunsAi.ts'
import { ID, MODEL_SONNET, tarifBaza } from '../_shared/modele.mjs'

const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') || ''
// v9: modelul se poate cere din body. Implicit Opus (cum a fost dintotdeauna); Sonnet costa
// ~40% mai putin si la citire s-a dovedit la egalitate — de comparat pe extragere inainte de comutare.
// 17.10.2026: Sonnet 5.5 la 2 / 10 $ pe 1M (pretul vechi 3 / 15 era gresit: costul raportat ~50% peste cel real).
// ID-urile și tarifele din _shared/modele.mjs (22.12.2026), valorile neschimbate.
export const MODELE: Record<string, { in: number; out: number }> = {
  [ID.OPUS_5]: tarifBaza(ID.OPUS_5),
  [MODEL_SONNET]: tarifBaza(MODEL_SONNET),
}
// Cererile vechi (env-ul workerului WORKER_MODEL_CORPUS, coada) pot trimite inca Sonnet 5 (ID.SONNET_5): merg pe Sonnet-ul curent, nu cad pe Opus.
const ALIAS: Record<string, string> = { [ID.SONNET_5]: MODEL_SONNET }
export const modelCerut = (m: unknown, implicit: string): string => {
  const x = typeof m === 'string' ? (Object.hasOwn(ALIAS, m) ? ALIAS[m] : m) : ''   // hasOwn: fara chei mostenite ('constructor')
  return Object.hasOwn(MODELE, x) ? x : implicit
}
const MODEL_IMPLICIT = ID.OPUS_5
const BUCATA_MAX_DEFAULT = 150_000          // caractere per apel; sub limita de context, cu loc pentru răspuns
const MARCAJ = /⟦PAGINA (\d+)(?:-(\d+))?⟧/g


const CAMPURI_SURSA = `- pagina: numărul paginii din care ai luat cerința, citit din marcajele ⟦PAGINA N⟧ din text (cel mai apropiat marcaj DE DINAINTEA pasajului). Dacă textul nu are marcaje, null.
- pasaj: CITAT EXACT, copiat literal din text, din care reiese cerința — 60–300 de caractere, fără să schimbi nicio literă (se verifică automat prin căutare în text; un citat parafrazat pică verificarea).`

const PROMPT = (sect: string, fewshot: string) => `Ești motorul de extragere a cerințelor pentru modulul de ofertare Gazpet Instal (construcții conducte gaze, România). Primești un FRAGMENT din fișa de date a unei achiziții publice (secțiunea ${sect}) și extragi TOATE cerințele către ofertant.

REGULI NENEGOCIABILE:
- R1: extragi DOAR ce scrie în text. Nu inventa, nu deduce. Număr/valoare care nu apare = nu există.
- R9: cerințele ELIMINATORII (neîndeplinire = exclus/respins) se marchează distinct.
- Fiecare cerință = un rând SEPARAT („RTE MECMA și topograf autorizat” = 2 rânduri).
- sursa_sectiune = identificatorul EXACT („III.1.3.a”, „IV.4.1”). Nu-l aproxima.
- text_cerinta = O SINGURĂ FRAZĂ COMPACTĂ, max ~200 caractere, cu pragurile/valorile EXACTE (ani, lei, nr. contracte, diametre). Fără parafrazări lungi, fără citate întregi.
- tip: „eliminatorie” = calificare/excludere (III.1.*, DUAE, praguri experiență, garanție participare); „propunere” = de demonstrat în propunerea tehnică/financiară (IV.4.1/IV.4.2); „forma” = semnătură electronică, limbă, formulare, valabilitate ofertă, mod încărcare SEAP; „contractuala” = clauze din model contract.
- lot: numărul lotului dacă e specifică, altfel „toate”.
- document_probant: documentul care o probează (scurt), null dacă nu reiese.
- cand_se_prezinta: „duae” | „depunere” | „primul_loc” | null.
${CAMPURI_SURSA}
${fewshot}
Răspunde EXCLUSIV JSON compact, fără markdown, fără spații inutile:
{"cerinte":[{"sursa_sectiune":"...","text_cerinta":"...","tip":"...","lot":"...","document_probant":"...","cand_se_prezinta":"...","pagina":12,"pasaj":"..."}]}`

const PROMPT_CS = (numeDoc: string, fewshot: string) => `Ești motorul de extragere a cerințelor pentru modulul de ofertare Gazpet Instal (construcții conducte gaze, România). Primești un FRAGMENT dintr-un CAIET DE SARCINI sau RĂSPUNS LA CLARIFICĂRI („${numeDoc}”). Extragi DOAR cerințele către OFERTANT/EXECUTANT — ce trebuie firma să DEȚINĂ, să PREZINTE sau să ASIGURE ca să poată oferta și executa.

CE EXTRAGI (exemple de familii):
- autorizări/atestate legale ale firmei sau personalului: ANRE (cu tipul exact), ISC, ISCIR, INSEMEX, MECMA, grupe/categorii de lucrări, autorizații de mediu
- personal obligatoriu: RTE, CQ/CTC, sudori autorizați (cu procedeele/domeniile exacte), operatori PE, topograf, SSM, laborator
- laborator de încercări: cine face probele/testele, gradul laboratorului, autorizări (ex. laborator gradul II, examinări nedistructive/RT/UT), dacă trebuie autorizat/independent
- dotări/utilaje/echipamente cerute explicit ofertantului
- probe/încercări/recepții pe care EXECUTANTUL trebuie să le asigure, cu condițiile lor
- condiții eliminatorii sau obligații din clarificări care schimbă/adaugă cerințe

CE NU EXTRAGI: specificații pure de material sau de execuție (grosimi, adâncimi de pozare, tipuri de țeavă, tehnologie de montaj) care NU cer nimic de deținut/prezentat de ofertant; cerințe administrative de depunere (formulare, SEAP, semnătură) — alea vin din fișa de date.

REGULI:
- R1: extragi DOAR ce scrie în text. Nu inventa, nu deduce. Număr/valoare care nu apare = nu există.
- Fiecare cerință = un rând SEPARAT. text_cerinta = O FRAZĂ COMPACTĂ, max ~200 caractere, cu valorile EXACTE (grupe, grade, diametre, procedee).
- sursa_sectiune = identificatorul din document dacă există (capitol/punct/articol, ex. „cap. 5.2”), altfel „CS”.
- tip: „eliminatorie” DOAR dacă textul o cere la CALIFICARE/depunere sau lipsa ei duce la respingerea ofertei; o obligație din TIMPUL EXECUȚIEI (notificări, predări, PV-uri, avize de obținut după semnare) NU e eliminatorie — e „propunere” (de asumat în propunerea tehnică).
- lot: numărul lotului dacă reiese, altfel „toate”.
- document_probant: documentul care o probează (scurt), null dacă nu reiese.
- cand_se_prezinta: null (de regulă) sau „depunere” dacă textul cere explicit la ofertă.
${CAMPURI_SURSA}
- Dacă fragmentul nu conține NICIO cerință către ofertant: {"cerinte":[]}.
${fewshot}
Răspunde EXCLUSIV JSON compact, fără markdown:
{"cerinte":[{"sursa_sectiune":"...","text_cerinta":"...","tip":"...","lot":"...","document_probant":"...","cand_se_prezinta":"...","pagina":12,"pasaj":"..."}]}`

const PROMPT_FORM = (numeDoc: string) => `Ești motorul de extragere a cerințelor pentru modulul de ofertare Gazpet Instal. Primești un FORMULAR din documentația de atribuire („${numeDoc}”) — declarație, angajament, model de scrisoare, formular de ofertă. Extragi ce OBLIGĂ formularul ofertantul: ce trebuie declarat/asumat, ce anexe cere, cine îl semnează, în ce condiții se prezintă.

REGULI:
- R1: extragi DOAR ce scrie în text. Nu inventa.
- Fiecare obligație distinctă = un rând. text_cerinta = O FRAZĂ COMPACTĂ, max ~200 caractere, care începe cu numele formularului (ex. „Formularul 8: …”).
- sursa_sectiune = numărul/numele formularului (ex. „Formular 8”), altfel „FORM”.
- tip: „forma” pentru semnătură/mod de prezentare; „eliminatorie” dacă formularul e cerut obligatoriu la calificare (DUAE, declarații art. 164/165/167, garanție); altfel „propunere”.
- lot: „toate” dacă nu reiese. document_probant: formularul însuși sau anexa cerută. cand_se_prezinta: „duae” | „depunere” | „primul_loc” | null.
${CAMPURI_SURSA}
- Dacă formularul nu conține nicio obligație pentru ofertant: {"cerinte":[]}.
Răspunde EXCLUSIV JSON compact, fără markdown:
{"cerinte":[{"sursa_sectiune":"...","text_cerinta":"...","tip":"...","lot":"...","document_probant":"...","cand_se_prezinta":"...","pagina":12,"pasaj":"..."}]}`

// ── împărțirea textului în bucăți, la marcajele de pagină ────────────────────
function bucati(text: string, BUCATA_MAX = BUCATA_MAX_DEFAULT): string[] {
  if (text.length <= BUCATA_MAX) return [text]
  const out: string[] = []
  const idx: number[] = [0]
  for (const m of text.matchAll(MARCAJ)) if (m.index && m.index > 0) idx.push(m.index)
  if (idx.length < 2) {
    // fără marcaje (text vechi): tăiem la paragrafe, ca să nu rupem o frază
    let p = 0
    while (p < text.length) {
      let e = Math.min(p + BUCATA_MAX, text.length)
      if (e < text.length) { const nl = text.lastIndexOf('\n\n', e); if (nl > p + BUCATA_MAX / 2) e = nl }
      out.push(text.slice(p, e)); p = e
    }
    return out
  }
  let start = 0
  for (let i = 1; i < idx.length; i++) {
    if (idx[i] - start > BUCATA_MAX) { out.push(text.slice(start, idx[i - 1] > start ? idx[i - 1] : idx[i])); start = idx[i - 1] > start ? idx[i - 1] : idx[i] }
  }
  out.push(text.slice(start))
  // o singură pagină uriașă (peste plafon) se taie brut, dar rar
  return out.flatMap(b => b.length <= BUCATA_MAX * 1.5 ? [b] : Array.from({ length: Math.ceil(b.length / BUCATA_MAX) }, (_, i) => b.slice(i * BUCATA_MAX, (i + 1) * BUCATA_MAX)))
}

function intervalPagini(b: string): { de_la: number | null; pana_la: number | null } {
  const nr: number[] = []
  for (const m of b.matchAll(MARCAJ)) { nr.push(Number(m[1])); if (m[2]) nr.push(Number(m[2])) }
  if (!nr.length) return { de_la: null, pana_la: null }
  return { de_la: Math.min(...nr), pana_la: Math.max(...nr) }
}

// ── verificarea pasajului: în textul bucății, nu pe cuvântul modelului ───────
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[„”"«»']/g, '').replace(/\s+/g, ' ').trim()
export function verificaPasaj(bucata: string, bucataNorm: string, mapaPoz: number[], pasaj: string | null | undefined): { verificat: boolean; pasaj_partial: boolean; pagina: number | null; pasaj: string | null } {
  // Verificăm întregul citat, inclusiv un eventual final de după caracterul 300.
  const p = typeof pasaj === 'string' ? pasaj.trim() : ''
  if (p.length < 20) return { verificat: false, pasaj_partial: false, pagina: null, pasaj: p || null }
  const pn = norm(p)
  let poz = bucataNorm.indexOf(pn)
  const verificat = pn.length > 0 && poz >= 0
  if (!pn) return { verificat: false, pasaj_partial: false, pagina: null, pasaj: p }
  if (poz < 0 && pn.length > 80) poz = bucataNorm.indexOf(pn.slice(0, 80))
  if (poz < 0) return { verificat: false, pasaj_partial: false, pagina: null, pasaj: p }
  // pagina = ultimul marcaj DE DINAINTEA poziției găsite (în textul original)
  const pozOrig = mapaPoz[Math.min(poz, mapaPoz.length - 1)] ?? 0
  let pagina: number | null = null
  for (const m of bucata.matchAll(MARCAJ)) { if ((m.index ?? 0) <= pozOrig) pagina = Number(m[1]); else break }
  return { verificat, pasaj_partial: !verificat, pagina, pasaj: p }
}
// mapa poziție-normalizat → poziție-original (aproximativă, dar suficientă pentru marcaje)
export function mapaPozitii(s: string): { n: string; mapa: number[] } {
  const mapa: number[] = []
  let n = ''
  let ultimSpatiu = true
  for (let i = 0; i < s.length; i++) {
    const ch = s[i].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[„”"«»']/g, '')
    if (!ch) continue
    if (/\s/.test(ch)) { if (ultimSpatiu) continue; n += ' '; mapa.push(i); ultimSpatiu = true; continue }
    n += ch; for (let k = 0; k < ch.length; k++) mapa.push(i); ultimSpatiu = false
  }
  return { n: n.trim(), mapa }
}

// ── 22.09.2026: logica e aici, ca sa fie rulata si de workerul de pe NAS (worker/ofertare/main.ts) —
// fara limita de 150 s a gateway-ului. index.ts (edge function) = autorizare + invelis HTTP peste extrageCerinte().
export type Rezultat = Record<string, any>

export async function extrageCerinte(supabase: any, body: any): Promise<Rezultat> {

  const fail = (msg: string): Rezultat => ({ error: msg })

  try {
    const { licitatie_id, sectiune, reset, doc_id, bucata, bucata_max, model } = body || {}
    const MODEL = modelCerut(model, MODEL_IMPLICIT)
    const PRICE_IN = MODELE[MODEL].in, PRICE_OUT = MODELE[MODEL].out
    // v7: mărimea bucății se poate cere din body (workerul server trimite 40k): bucăți mai mici =
    // răspuns mai scurt și apel sub 150s (gateway IDLE_TIMEOUT / pg_net timeout); același număr
    // trebuie trimis la toate apelurile unui pas, altfel indexul bucății nu mai corespunde.
    // v8: minimul coboară la 6k (~2 pagini). La 20k, secțiunea IV a fișei Mănăstirea intra
    // într-o singură bucată care depășea 150s, pasul era sărit și paginile 19-21 nu ajungeau
    // niciodată la model — registrul rămânea gol acolo, deși documentul era citit complet.
    const bucataMax = Math.max(6_000, Math.min(Number(bucata_max) || BUCATA_MAX_DEFAULT, BUCATA_MAX_DEFAULT))
    const licId = Number(licitatie_id)
    const modCorpus = !!doc_id
    const nrBucata = Math.max(0, Number(bucata) || 0)
    if (!licId || (!modCorpus && !['II', 'III', 'IV', 'rest'].includes(sectiune))) return fail('licitatie_id + sectiune (II/III/IV/rest) sau doc_id obligatorii')

    const { data: lic } = await supabase.from('ofertare_licitatii').select('id, autoritate, nr_anunt').eq('id', licId).single()
    if (!lic) return fail('licitatie negasita')

    let text = ''
    let srcDocId: number
    let numeDoc = ''
    let lotDoc = ''
    let lotNume: Lot = { domeniu: 'necunoscut', loturi: [] }
    let tipDoc = ''
    // Poarta pe loturi: neeligibil = pas sărit (workerul NAS îl trece la jurnal ca `skip`, fără reîncercări), nimic plătit.
    const blocat = (docId: number, motiv: string): Rezultat =>
      ({ ok: false, blocat_lot: true, motiv, mesaj: mesajLot(motiv), skip: mesajLot(motiv), doc_id: docId, cerinte: 0, continua: false })

    if (modCorpus) {
      const { data: doc } = await supabase.from('ofertare_documente_atribuire')
        .select('id, nume_original, tip, text_extras, status_procesare, pagini_necitite').eq('id', Number(doc_id)).eq('licitatie_id', licId).single()
      if (!doc) return fail('document negasit')
      if (!['cs_volum', 'raspuns_clarificare', 'clarificare', 'alta', 'formular'].includes(doc.tip)) return fail('doc_id acceptă caiete de sarcini / clarificări / alta / formulare')
      const el = await documentEligibil(supabase, Number(doc.id))
      if (!el.eligibil) return blocat(doc.id, el.motiv)
      const t = (doc.text_extras || '')
      if (t.length < 300) return { ok: true, doc_id: doc.id, cerinte: 0, skip: 'text prea scurt', continua: false }
      text = t
      srcDocId = doc.id
      numeDoc = doc.nume_original || `doc ${doc.id}`
      tipDoc = doc.tip
      lotNume = lotDinNumeFisier(numeDoc)
      lotDoc = lotNume.domeniu === 'lista' ? lotNume.loturi.join(',') : ''
    } else {
      const { data: fise } = await supabase.from('ofertare_documente_atribuire')
        .select('id, nume_original, text_extras').eq('licitatie_id', licId).eq('tip', 'fisa_date').in('status_procesare', ['procesat', 'partial'])
      const fisa = (fise || []).find((f: any) => (f.text_extras || '').length > 500)
      if (!fisa) return fail('Nicio fișă de date procesată — rulează întâi ingestia (🤖 Procesează) pe documentul tip „fișa de date”.')
      const el = await documentEligibil(supabase, Number(fisa.id))
      if (!el.eligibil) return blocat(fisa.id, el.motiv)
      const tot = fisa.text_extras as string
      srcDocId = fisa.id

      const pos = (re: RegExp, from = 0) => { const m = tot.slice(from).search(re); return m < 0 ? -1 : m + from }
      const iII = pos(/Sec.iunea II\b/)
      const iIII = pos(/Sec.iunea III\b/)
      const iIV = iIII >= 0 ? pos(/\n\s*IV[\.\s]?\d/, iIII) : pos(/\n\s*IV[\.\s]?\d/)
      const iVfin = pos(/Sec.iunea V\b|Sec.iunea VI\b/, Math.max(iIV, iIII, 0))
      if (sectiune === 'II') {
        if (iII < 0) return { ok: true, sectiune, cerinte: 0, skip: 'ancora II lipsa', continua: false }
        text = tot.slice(iII, iIII > iII ? iIII : undefined)
      } else if (sectiune === 'III') {
        if (iIII < 0) return { ok: true, sectiune, cerinte: 0, skip: 'ancora III lipsa', continua: false }
        text = tot.slice(iIII, iIV > iIII ? iIV : (iVfin > iIII ? iVfin : undefined))
      } else if (sectiune === 'IV') {
        if (iIV < 0) return { ok: true, sectiune, cerinte: 0, skip: 'ancora IV lipsa', continua: false }
        text = tot.slice(iIV, iVfin > iIV ? iVfin : undefined)
      } else {
        text = (iII > 0 ? tot.slice(0, iII) : '') + '\n[...]\n' + (iVfin >= 0 ? tot.slice(iVfin) : '')
        if (text.trim().length < 100) text = tot.slice(0, 8000)
      }
    }

    // Bucățile: nimic nu se mai pierde. O bucată per apel; UI-ul continuă cu bucata următoare.
    const toate = bucati(text, bucataMax)
    if (nrBucata >= toate.length) return { ok: true, cerinte: 0, skip: 'nu mai sunt bucati', continua: false }
    const slice = toate[nrBucata]
    const pagini = intervalPagini(slice)
    const { n: sliceNorm, mapa } = mapaPozitii(slice)

    const autorSlug = /romgaz/i.test(lic.autoritate) ? 'romgaz' : /transgaz/i.test(lic.autoritate) ? 'transgaz' : /conpet/i.test(lic.autoritate) ? 'conpet' : 'alta'
    const ck = modCorpus ? `ofertare-cerinte|cs|${autorSlug}` : `ofertare-cerinte|fisa_date|${autorSlug}`
    // review Jakarinos r5 P1 #3: exemplele trec poarta pe proveniență (cerința-sursă + documentul ei + lotul), altfel ies
    const { exemple: fb } = await exempleFeedback(supabase, ck, 3)
    const fewshot = (fb && fb.length)
      ? `\nEXEMPLE DE CORECȚII UMANE anterioare pe aceeași autoritate (învață forma din diferențe, NU copia conținutul):\n` +
        fb.map((x: any, i: number) => `Exemplul ${i + 1}: AI: ${JSON.stringify(x.output_ai)} → corectat: ${JSON.stringify(x.output_corectat)}`).join('\n') + '\n'
      : ''

    const sys = modCorpus ? (tipDoc === 'formular' ? PROMPT_FORM(numeDoc) : PROMPT_CS(numeDoc, fewshot)) : PROMPT(sectiune, fewshot)
    const etichetaPag = pagini.de_la ? ` — paginile ${pagini.de_la}${pagini.pana_la && pagini.pana_la !== pagini.de_la ? `–${pagini.pana_la}` : ''} din document` : ''
    const etichetaBucata = toate.length > 1 ? ` [bucata ${nrBucata + 1}/${toate.length}]` : ''
    const userMsg = modCorpus
      ? `FRAGMENT DIN „${numeDoc}”${etichetaBucata}${etichetaPag} (${lic.nr_anunt}, ${lic.autoritate}):\n\n${slice}`
      : `FRAGMENTUL DIN FIȘA DE DATE${etichetaBucata}${etichetaPag} (${lic.nr_anunt}, ${lic.autoritate}):\n\n${slice}`
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      // 22.09.2026: o cheie creată la nivel de organizație (nu într-un workspace) cere antetul anthropic-workspace-id;
      // se dă prin env ANTHROPIC_WORKSPACE_ID (workerul de pe NAS). Cheile create într-un workspace nu au nevoie de el.
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...(Deno.env.get('ANTHROPIC_WORKSPACE_ID') ? { 'anthropic-workspace-id': Deno.env.get('ANTHROPIC_WORKSPACE_ID')! } : {}) },
      body: JSON.stringify({ model: MODEL, max_tokens: 16000, system: sys, messages: [{ role: 'user', content: userMsg }] }),
      // 22.09.2026: pe NAS nu există limita gateway-ului (150 s) — fără plafon propriu, o conexiune agățată ar bloca
      // workerul pe felia asta la nesfârșit. 10 minute acoperă și un răspuns de 16.000 de tokeni pe Opus.
      signal: AbortSignal.timeout(10 * 60_000),
    })
    const data = await resp.json()
    if (!resp.ok) return fail('Claude: ' + (data.error?.message || resp.status))

    try {
      const u = data.usage || {}
      await supabase.from('ai_usage_log').insert({ function_name: 'ofertare-cerinte', model: MODEL, tokens_in: u.input_tokens || 0, tokens_out: u.output_tokens || 0, cost_usd: (u.input_tokens || 0) * PRICE_IN + (u.output_tokens || 0) * PRICE_OUT, ref_table: 'ofertare_licitatii', ref_id: licId })
    } catch (_) {}

    // F08 (audit edge 09.12.2026, L21): răspuns trunchiat / refuzat / incomplet / fără text = eroare ÎNAINTEA oricărei scrieri
    // (nici reset, nici insert) și fără `continua` → cursorul workerului nu avansează pe un rezultat parțial.
    const verdict = verdictRaspunsAi(data)
    if (!verdict.ok) return { ...fail(verdict.mesaj), trunchiat: verdict.motiv === 'trunchiat' }
    const clean = verdict.text.replace(/```json?|```/g, '')
    let lista: any[] = []
    // F08: fără recuperarea obiectelor prin regex — un JSON care nu se parsează integral nu e un rezultat (nici parțial)
    try {
      const m = clean.match(/\{[\s\S]*\}/)
      if (!m) throw new Error('JSON lipsă')
      const parsed = JSON.parse(m[0])
      if (!Array.isArray(parsed?.cerinte)) throw new Error('cheia „cerinte” lipsește')
      lista = parsed.cerinte
    } catch (_) {
      return fail('Răspunsul AI nu e JSON valid cu lista „cerinte” — nu s-a scris nimic.')
    }

    const TIPURI = ['eliminatorie', 'propunere', 'forma', 'contractuala']
    const CAND = ['duae', 'depunere', 'primul_loc']
    // La exact 150 nu putem demonstra că modelul a epuizat toate cerințele → refuz (L21: peste limită = refuz, nu slice), nu listă tăiată.
    if (lista.length >= 150) return { ...fail(`AI a întors ${lista.length} cerințe într-o bucată (plafon 150) — lista poate fi incompletă, nu s-a scris nimic. Reia cu bucăți mai mici.`), trunchiat: true }
    const trunchiat = false
    let verificate = 0
    let lotConflictNume = 0   // modelul dă o listă diferită de cea din numele documentului (câștigă modelul; se numără)
    const pasaje_partiale: { index: number; pagina: number | null }[] = []
    const rows = lista
      .filter((c: any) => c && typeof c.text_cerinta === 'string' && c.text_cerinta.trim())
      .slice(0, 150)
      .map((c: any, index: number) => {
        const v = verificaPasaj(slice, sliceNorm, mapa, c.pasaj)
        if (v.verificat) verificate++
        // Metadate în rezultat; nu introducem o coloană inexistentă în INSERT.
        if (v.pasaj_partial) pasaje_partiale.push({ index, pagina: v.pagina })
        // pagina: din pasajul găsit (sigur); altfel a modelului, doar dacă e în intervalul bucății
        const pagModel = Number.isInteger(c.pagina) ? Number(c.pagina) : null
        const pagOk = pagModel !== null && pagini.de_la !== null && pagini.pana_la !== null && pagModel >= pagini.de_la && pagModel <= pagini.pana_la
        // Lotul canonic: modelul decide când spune ceva interpretabil; necunoscut + lot în numele documentului → numele.
        // Necunoscut rămâne necunoscut în coloanele noi (NU „toate”); coloana veche `lot` păstrează „toate” ca fallback
        // de compatibilitate pentru UI — nu e o afirmație că cerința e comună.
        const lotBrut = c.lot == null ? null : String(c.lot).trim() || null
        const lotModel = parseLot(lotBrut)
        if (lotModel.domeniu === 'lista' && lotNume.domeniu === 'lista' && lotModel.loturi.join(',') !== lotNume.loturi.join(',')) lotConflictNume++
        const colLot = lotModel.domeniu === 'necunoscut' && lotNume.domeniu === 'lista'
          ? coloaneLot(lotNume, 'nume_fisier', lotBrut)
          : coloaneLot(lotModel, 'model', lotBrut)
        return {
          licitatie_id: licId,
          sursa_document_id: srcDocId,
          sursa_sectiune: (typeof c.sursa_sectiune === 'string' && c.sursa_sectiune.trim()) ? c.sursa_sectiune.trim().slice(0, 40) : (modCorpus ? (tipDoc === 'formular' ? 'FORM' : 'CS') : sectiune),
          sursa_pagina: v.pagina ?? (pagOk ? pagModel : null),
          sursa_pasaj: v.pasaj,
          pasaj_verificat: v.verificat,
          text_cerinta: c.text_cerinta.trim().slice(0, 2000),
          tip: TIPURI.includes(c.tip) ? c.tip : 'propunere',
          lot: (typeof c.lot === 'string' && c.lot.trim()) ? c.lot.trim().slice(0, 30) : (lotDoc || 'toate'),
          ...colLot,
          document_probant: (typeof c.document_probant === 'string' && c.document_probant.trim() && c.document_probant !== 'null') ? c.document_probant.trim().slice(0, 300) : null,
          cand_se_prezinta: CAND.includes(c.cand_se_prezinta) ? c.cand_se_prezinta : null,
          extras_de_ai: true,
        }
      })
    // F08: reset-ul (ștergerea extragerii vechi) vine abia DUPĂ ce răspunsul AI a trecut validarea — un răspuns refuzat nu mai
    // lasă registrul gol. P0b (23.09.2026): șterge doar cerințele extractorului (extras_de_ai, neconfirmate); cele din Source Pack
    // (sursa_pack_id IS NOT NULL) au proveniență proprie și NU se ating. Ștergere + inserare rămân două cereri (atomicitatea = RPC, F09).
    // r2 (jak F08 r1 P1, L21): setul vechi se înlocuiește DOAR cu un set nou valid și NEVID — o listă goală (sau numai elemente
    // invalide, aruncate de filtrul de mai sus) la reset NU șterge extragerea veche: refuz înaintea DELETE-ului, fără `continua`.
    if (reset && nrBucata === 0 && rows.length === 0) {
      return { ...fail('AI nu a întors nicio cerință validă în prima bucată — extragerea veche NU s-a șters, nu s-a scris nimic. Reia extragerea; dacă se repetă, verifică documentul.'), gol_la_reset: true }
    }
    if (reset && nrBucata === 0) {
      const { error: eDel } = await supabase.from('ofertare_cerinte').delete().eq('licitatie_id', licId).eq('extras_de_ai', true).is('confirmata_de', null).is('sursa_pack_id', null)
      if (eDel) return fail('reset cerinte: ' + eDel.message)
    }
    if (rows.length) {
      const { error: eIns } = await supabase.from('ofertare_cerinte').insert(rows)
      if (eIns) return fail('insert cerinte: ' + eIns.message)
    }

    const continua = nrBucata + 1 < toate.length
    return {
      ok: true, sectiune: modCorpus ? undefined : sectiune, doc_id: modCorpus ? srcDocId : undefined,
      cerinte: rows.length, pasaje_verificate: verificate, pasaje_partiale,
      lot_necunoscut: rows.filter((r) => r.lot_domeniu === 'necunoscut').length, lot_conflict_nume: lotConflictNume, bucata: nrBucata + 1, bucati: toate.length, pagini,
      continua, bucata_urmatoare: continua ? nrBucata + 1 : null,
      trunchiat, model: MODEL, tokens_in: data.usage?.input_tokens, tokens_out: data.usage?.output_tokens,
      cost_usd: Number(((data.usage?.input_tokens || 0) * PRICE_IN + (data.usage?.output_tokens || 0) * PRICE_OUT).toFixed(4)),
    }
  } catch (e: any) {
    return fail('Eroare neasteptata: ' + String(e?.message || e))
  }
}
