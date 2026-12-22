// deno test --node-modules-dir=none --no-lock --allow-read supabase/functions/_shared/sonnet55_test.ts
// Trecerea Sonnet 5 → Sonnet 5.5 (17.10.2026) = „același comportament, alt ID”. Sursa: skill-ul claude-api, tabelul Thinking & Effort:
//   Sonnet 5   — fără parametrul `thinking`: rulează ADAPTIVE (gândește implicit); `disabled` acceptat.
//   Sonnet 5.5 — fără parametrul `thinking`: rulează ADAPTIVE (la fel); `disabled` = 400 → cea mai joasă setare e `between_tools`.
// Deci: (1) funcțiile care NU trimiteau `thinking` gândeau deja implicit pe Sonnet 5 (vezi comentariile din triere / ingest /
// parse-certificat-plata: „Sonnet 5 gândește implicit … intră în max_tokens”) și rămân EXACT așa — a le pune `between_tools` ar fi o
// schimbare de comportament, nu o păstrare; (2) funcțiile care trimiteau `disabled` trec pe `faraGandire(model)` (between_tools pe 5.5);
// (3) cele cu `adaptive` explicit rămân adaptive; (4) genereaza-capitol trimite `between_tools` scris literal (#1030, audit 08.11.2026:
// fără gândire, ca tot plafonul de ieșire să rămână pentru text). Testul fixează cele patru grupe pe sursă, ca o schimbare viitoare
// să fie deliberată.
import { strict as assert } from 'node:assert'
import { ID, MODEL_SONNET, tarifBaza } from './modele.mjs'

const rad = new URL('../', import.meta.url)
// fără \r: pe un checkout Windows (CRLF) tiparele cu \n nu se potriveau (testul de cost pica local, pe CI cu LF trecea)
const sursa = (f: string) => Deno.readTextFileSync(new URL(f, rad)).replace(/\r/g, '')
const TRIMITE_THINKING = /\bthinking\s*:/

// (2) trimiteau thinking disabled pe Sonnet 5 → faraGandire(model)
const FARA_GANDIRE = ['ofertare-ingest-doc/index.ts', 'ofertare-ocr-arbitreaza/arbitreaza.ts', 'ofertare-triere/index.ts', 'ofertare-clauze-formulare/index.ts']
// (1) nu trimiteau thinking (adaptive implicit pe Sonnet 5 ȘI pe Sonnet 5.5)
const ADAPTIV_IMPLICIT = ['citeste-orice/index.ts', 'detect-ordine/index.ts', 'meta-publish/index.ts', 'ofertare-clarificare-aplica/index.ts',
  'ofertare-document-nou-citeste/index.ts', 'ofertare-e0-autofill/index.ts', 'ofertare-organigrama-spec/index.ts', 'ofertare-raspuns-set/index.ts',
  'ofertare-rfq-import/index.ts', 'ofertare-verificare-finala/handler.ts', 'parse-certificat-plata/index.ts', 'ofertare-cerinte/core.ts']
// (3) adaptive explicit
const ADAPTIV_EXPLICIT = ['ofertare-clarificari-propune/core.ts']
// (4) fără gândire, scris literal: `between_tools` (pe Sonnet 5.5 `disabled` dă 400) — schimbare deliberată din #1030
const FARA_GANDIRE_LITERAL = ['ofertare-genereaza-capitol/index.ts']

Deno.test('Sonnet 5.5: nicio funcție nu mai trimite thinking disabled pe Sonnet (400); cele 4 de pe disabled trec pe faraGandire(model)', () => {
  for (const f of FARA_GANDIRE) {
    const s = sursa(f)
    assert.ok(s.includes("from '../_shared/gandire.ts'"), f + ': lipsește importul faraGandire')
    assert.ok(/thinking: faraGandire\((MODEL|model)\)/.test(s), f + ': thinking nu e pe model')
    assert.ok(!/thinking\s*:\s*\{\s*type\s*:\s*'disabled'/.test(s), f + ': a rămas thinking disabled literal')
  }
})

Deno.test('Sonnet 5.5: funcțiile fără thinking rămân fără (adaptive implicit, ca pe Sonnet 5); cele adaptive explicit rămân adaptive', () => {
  for (const f of ADAPTIV_IMPLICIT) assert.ok(!TRIMITE_THINKING.test(sursa(f)), f + ': a apărut un parametru thinking — schimbare de comportament față de Sonnet 5')
  for (const f of ADAPTIV_EXPLICIT) assert.ok(sursa(f).includes("thinking: { type: 'adaptive' }"), f + ': nu mai e adaptive explicit')
})

Deno.test('Sonnet 5.5: genereaza-capitol trimite between_tools scris literal (fără gândire), niciodată disabled sau adaptive', () => {
  for (const f of FARA_GANDIRE_LITERAL) {
    const s = sursa(f)
    const trimise = s.split('\n').filter((l) => TRIMITE_THINKING.test(l) && !l.trim().startsWith('//'))
    assert.equal(trimise.length, 1, f + ': se așteaptă un singur parametru thinking, sunt ' + trimise.length)
    assert.ok(trimise[0].includes("thinking: { type: 'between_tools' }"), f + ': nu mai trimite between_tools: ' + trimise[0].trim())
    assert.ok(!/thinking\s*:\s*\{\s*type\s*:\s*'(disabled|adaptive)'/.test(s), f + ': thinking disabled / adaptive literal')
  }
})

// 22.12.2026: ID-urile de model stau doar în _shared/modele.mjs (garda: src/modeleClaude.test.js); funcțiile cer Sonnet-ul curent prin
// MODEL_SONNET importat de acolo, iar MODEL_SONNET = ID.SONNET_55 azi (fixat și de garda din src).
Deno.test('Sonnet 5.5: toate cele 18 funcții cer MODEL_SONNET (= Sonnet 5.5); Sonnet 5 rămâne doar ca istoric / alias', () => {
  assert.equal(MODEL_SONNET, ID.SONNET_55)
  for (const f of [...FARA_GANDIRE.filter((f) => !f.startsWith('ofertare-ocr-arbitreaza/')), ...ADAPTIV_IMPLICIT, ...ADAPTIV_EXPLICIT, ...FARA_GANDIRE_LITERAL, 'ofertare-citire-test/index.ts']) {
    const s = sursa(f)
    assert.ok(/^import \{[^}]*\bMODEL_SONNET\b[^}]*\} from '\.\.\/_shared\/modele\.mjs'/m.test(s), f + ': nu importă MODEL_SONNET din _shared/modele.mjs')
    assert.ok(s.split('\n').some((l) => /\bMODEL_SONNET\b/.test(l) && !/^\s*(import|\/\/)/.test(l)), f + ': nu cere MODEL_SONNET')
  }
  // arbitrul OCR rămâne fixat pe versiune, scris literal (îl citesc ca text testele Python); egalitatea cu ID.SONNET_55 o verifică garda din src
  assert.ok(sursa('ofertare-ocr-arbitreaza/prompt.ts').includes(`export const MODEL_ARBITRU = '${ID.SONNET_55}'`))
  // Sonnet 5 (ID.SONNET_5 / literalul vechi) apare doar ca alias spre Sonnet-ul curent sau ca preț istoric al arbitrului
  for (const f of [...FARA_GANDIRE, ...ADAPTIV_IMPLICIT, ...ADAPTIV_EXPLICIT, ...FARA_GANDIRE_LITERAL, 'ofertare-citire-test/index.ts', 'ofertare-ocr-arbitreaza/prompt.ts']) {
    const linii = sursa(f).split('\n').filter((l) => (l.includes(`'${ID.SONNET_5}'`) || /\bID\.SONNET_5\b/.test(l)) && !l.trim().startsWith('//'))
    for (const l of linii) assert.ok(/ALIAS/.test(l), f + ': Sonnet 5 în afara aliasului: ' + l.trim())
  }
})

// Jakarinos r1 #755 (P2), confirmat de pagina oficială de prețuri (platform.claude.com/docs/en/about-claude/pricing, 17.10.2026:
// „On Claude Opus 5.5 and Claude Sonnet 5.5, a cache hit costs 5% of the standard input price … $0.10 USD on Claude Sonnet 5.5”)
// și de mailul Anthropic din 17.10. Skill-ul claude-api (cache 06.10) încă dădea 0,20 — e în urmă. Sonnet 5.5: intrare 2, ieșire 10,
// cache write 5 min 2,50 (1,25×), cache hit 0,10 (0,05×). Sonnet 5 rămâne 0,1× (0,20). Testul evaluează FORMULA REALĂ din
// genereaza-capitol (singura funcție atinsă care plătește cache) pe un cache hit.
Deno.test('Sonnet 5.5, cache: genereaza-capitol taxează cache hit 0,10 $/MTok (0,05×) și cache write 2,50 $/MTok (formula din sursă)', () => {
  const s = sursa('ofertare-genereaza-capitol/index.ts')
  // 22.12.2026: PRICE_IN / PRICE_OUT vin din tarifBaza(MODEL) (_shared/modele.mjs), cu MODEL = MODEL_SONNET; cifrele de mai jos rămân
  // verificate pe valori scrise independent (0,10 / 2,50 / 12 $).
  assert.ok(/^const MODEL = MODEL_SONNET\b/m.test(s), 'MODEL nu e MODEL_SONNET')
  assert.ok(/^const \{ in: PRICE_IN, out: PRICE_OUT \} = tarifBaza\(MODEL\)/m.test(s), 'PRICE_IN / PRICE_OUT nu vin din tarifBaza(MODEL)')
  const citire = s.match(/^const PRICE_CACHE_READ = ([0-9.]+) \/ 1e6/m)
  assert.ok(citire, 'PRICE_CACHE_READ negăsit')
  const PRICE_IN = tarifBaza(MODEL_SONNET).in, PRICE_OUT = tarifBaza(MODEL_SONNET).out, PRICE_CACHE_READ = Number(citire![1]) / 1e6
  // #1030: costul se scrie o dată pe apel — ramura „cunoscut” (usage cu output_tokens finit) = formula; altfel estimarea MAXIMĂ
  // (toată intrarea la tariful cel mai scump, cache write, + plafonul de ieșire), ca un cost neraportat să nu fie niciodată subestimat.
  assert.ok(s.includes('const cunoscut = !!u && Number.isFinite(u.output_tokens)'), 'condiția „cunoscut” (output_tokens finit) negăsită')
  const f = s.match(/const cost = cunoscut\s*\?\s*(\(u\.input_tokens \|\| 0\) \* PRICE_IN \+ cacheW \* PRICE_IN \* [0-9.]+ \+ cacheR \* PRICE_CACHE_READ \+ u\.output_tokens \* PRICE_OUT)\s*:\s*(tin \* PRICE_IN \* [0-9.]+ \+ MAX_OUT \* PRICE_OUT)\n/)
  assert.ok(f, 'formula de cost negăsită')
  assert.equal(f![2], 'tin * PRICE_IN * 1.25 + MAX_OUT * PRICE_OUT', 'estimarea maximă nu mai e la tariful de cache write (1,25×) + plafonul de ieșire')
  const cost = new Function('u', 'cacheW', 'cacheR', 'PRICE_IN', 'PRICE_OUT', 'PRICE_CACHE_READ', 'return ' + f![1]) as
    (u: any, w: number, r: number, i: number, o: number, c: number) => number
  const c = (u: any, w: number, r: number) => cost(u, w, r, PRICE_IN, PRICE_OUT, PRICE_CACHE_READ)
  const aproape = (a: number, b: number) => Math.abs(a - b) < 1e-9
  // cache hit: 1M tokeni citiți din cache, 2.000 necache-uiți, 500 ieșire
  assert.ok(aproape(c({ input_tokens: 2000, output_tokens: 500 }, 0, 1_000_000), 2000 * 2e-6 + 0.10 + 500 * 10e-6))
  assert.ok(aproape(c({ output_tokens: 0 }, 0, 1_000_000), 0.10))          // cache hit 0,10 $/MTok (0,05 × 2), NU 0,20
  assert.ok(aproape(c({ output_tokens: 0 }, 1_000_000, 0), 2.50))          // cache write 5 min 2,50 $/MTok
  assert.ok(aproape(c({ input_tokens: 1_000_000, output_tokens: 1_000_000 }, 0, 0), 12))  // 2 + 10
  assert.ok(!/cacheR \* PRICE_IN \* 0\.1\b/.test(s), 'a rămas rata veche 0,1× pe cache hit')
})
