// izo-ndt-citeste / felii.ts — citirea pe felii de pagini a buletinelor lungi (07.12.2026).
// Problema: un buletin PA-UT cu anexa de 6 pagini pline (~330 de rânduri, cu indicațiile completate) depășea limita de ieșire a unui
// singur apel (MAX_TOKENS_NDT = 16.000) și pica de fiecare dată cu „raspuns_ai_incomplet”. Limita nu se poate ridica: ~75 s pentru
// 16.000 de tokeni, iar bugetul cererii e 135 s. Soluția: PDF-ul de peste PAGINI_FARA_FELII pagini se taie în felii de pagini consecutive
// (paginile COPIATE cu pdf-lib, fără re-scanare), fiecare felie se citește cu un apel propriu, în paralel (același termen global), iar
// rezultatele se lipesc DETERMINIST, în ordinea paginilor.
// Completitudinea (L11 / L12): fiecare rând citit pe felii poartă nr. crt. TIPĂRIT (cheia internă nr_crt, scoasă înainte de salvare).
// Seria lipită trebuie să fie 1, 2, 3 … fără goluri, repetări sau rânduri fără număr; orice abatere (sau lipsa numerelor) = citire
// parțială + mențiune în „incerte” (lipsa datelor nu e concordanță). Antetul: o valoare se păstrează doar dacă feliile care o tipăresc
// o dau identic; altfel null + mențiune.
// Ce NU face: nu cheamă AI-ul, nu scrie nimic. Apelurile, rezerva și decontarea stau în handler.ts (aceeași poartă, aceeași cerere,
// același plafon). Fișierul nu importă handler.ts (fără dependență circulară): primește feliile deja validate.
import { PDFDocument } from 'npm:pdf-lib@1.17.1'
import { copiazaPagini } from './pdfPagini.ts'

// ── limite (impuse ÎNAINTEA apelurilor plătite) ─────────────────────────────────────────────────────────────────────────────
// Până la 3 pagini = o singură citire, exact ca până acum (~55 de rânduri pe pagină plină → ~165 de rânduri, sub jumătatea limitei).
export const PAGINI_FARA_FELII = 3
// 2 pagini pe felie (~110 rânduri ≈ 8.000 de tokeni de ieșire, jumătate din MAX_TOKENS_NDT); la documente mari felia crește ca
// numărul de felii să rămână ≤ MAX_FELII (plafonul de cost și de apeluri paralele).
export const PAGINI_PE_FELIE = 2
export const MAX_FELII = 6
// Tokenii de intrare ai unei felii (2–4 pagini scanate ≈ 5.000–15.000), din numărarea gratuită; peste = refuz înaintea apelului plătit.
export const MAX_INPUT_FELIE = 40_000
// Modul „intreg” (mai jos) trimite PDF-ul întreg în fiecare apel paralel. Memoria estimată (review #1311 r1): PDF-ul + base64-ul lui
// (o dată, comun) + pentru fiecare apel corpul JSON (≈ base64) și copia lui în octeți la trimitere (≈ base64) =
// octeți × (1 + 4/3 × (1 + 2n)). Peste MAX_MEMORIE_INTREG citirea rămâne una singură, ca până acum
// (de ex. 4 felii → PDF ≤ ~4,9 MB; 6 felii → PDF ≤ ~3,5 MB).
export const MAX_MEMORIE_INTREG = 64 * 1024 * 1024
export const memorieIntreg = (octeti: number, felii: number) => octeti * (1 + (4 / 3) * (1 + 2 * felii))

export type Interval = [number, number]
/** Feliile unui PDF cu n pagini: null = o singură citire (n ≤ PAGINI_FARA_FELII sau n invalid); altfel intervale consecutive care acoperă 1…n. */
export function planFelii(n: number): Interval[] | null {
  if (!Number.isSafeInteger(n) || n <= PAGINI_FARA_FELII) return null
  const pe = Math.max(PAGINI_PE_FELIE, Math.ceil(n / MAX_FELII))
  const out: Interval[] = []
  for (let a = 1; a <= n; a += pe) out.push([a, Math.min(n, a + pe - 1)])
  return out
}
export const etichetaPagini = ([a, b]: Interval) => a === b ? `${a}` : `${a}–${b}`

// Două moduri:
//  - „copiate”: felia e un PDF nou cu DOAR paginile ei (copiate cu pdf-lib); pagina 1 a feliei = pagina a a buletinului (decalaj a − 1).
//  - „intreg”: PDF-urile criptate doar cu restricții de editare (parola de deschidere goală — există la laboratoarele reale, vezi
//    imparte.ts „pdf_restrictionat”) nu se pot copia (pdf-lib nu decriptează). Fiecare apel primește atunci PDF-ul ÎNTREG și transcrie
//    DOAR paginile cerute; numerotarea paginilor e cea a buletinului (decalaj 0). Granița dintre felii o decide modelul, deci o suprapunere
//    sau un gol la graniță se vede în seria nr. crt. (rând repetat / nr. crt. lipsă = parțial). Intrarea fiecărui apel = tot documentul
//    (limita de intrare a citirii întregi, MAX_INPUT_NDT, și rezerva pe măsură).
export type ModFelii = 'copiate' | 'intreg'
/** paginiPdf = câte pagini are PDF-ul trimis în apel; decalaj = cât se adaugă la o pagină a lui ca să devină pagina buletinului. */
export type Felie = { pagini: Interval; bytes: Uint8Array; paginiPdf: number; decalaj: number }
export type PlanFelii = { n: number; mod: ModFelii; felii: Felie[] }
const criptat = (e: unknown) => /is encrypted/i.test(String((e as Error)?.message ?? '')) || (e as Error)?.name === 'EncryptedPDFError'
/**
 * Împarte PDF-ul în felii. null = citirea rămâne una singură, ca până acum: PDF scurt, sau pe care pdf-lib nu-l deschide / copiază
 * (deteriorat). Ramura de rezervă nu pierde nimic: o citire întreagă fie trece validarea, fie e refuzată (fail-closed).
 */
export async function feliiPdf(bytes: Uint8Array): Promise<PlanFelii | null> {
  let pdf: PDFDocument | null = null, restrictionat = false
  try {
    pdf = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false })
    restrictionat = pdf.isEncrypted
  } catch (e) {
    if (!criptat(e)) { console.warn('izo-ndt-citeste: pdf-lib nu deschide PDF-ul; o singură citire', String((e as Error)?.message ?? e).slice(0, 120)); return null }
    restrictionat = true
  }
  try {
    if (restrictionat) {
      // doar numărul de pagini (arborele paginilor nu e criptat); conținutul nu se atinge
      const n = (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount()
      const intervale = planFelii(n)
      if (!intervale) return null
      if (memorieIntreg(bytes.length, intervale.length) > MAX_MEMORIE_INTREG) {
        console.warn('izo-ndt-citeste: PDF cu restricții prea mare pentru citirea pe felii; o singură citire', bytes.length, intervale.length)
        return null
      }
      return { n, mod: 'intreg', felii: intervale.map(p => ({ pagini: p, bytes, paginiPdf: n, decalaj: 0 })) }
    }
    const n = pdf!.getPageCount()
    const intervale = planFelii(n)
    if (!intervale) return null
    const felii: Felie[] = []
    for (const [a, b] of intervale) {
      felii.push({ pagini: [a, b], bytes: await copiazaPagini(pdf!, Array.from({ length: b - a + 1 }, (_, i) => a + i)), paginiPdf: b - a + 1, decalaj: a - 1 })
    }
    return { n, mod: 'copiate', felii }
  } catch (e) {
    console.warn('izo-ndt-citeste: PDF-ul nu se poate împărți pe felii; o singură citire', String((e as Error)?.message ?? e).slice(0, 120))
    return null
  }
}

// ── promptul feliei: regulile de bază (PROMPT_NDT, în handler.ts) + aceste reguli, care au prioritate ─────────────────────────
export const REGULI_FELIE = `
Citire pe felii (aceste reguli au prioritate față de cele de mai sus): mesajul spune ce pagini ale buletinului transcrii în acest apel; rândurile celorlalte pagini le transcriu alte apeluri.
- "randuri" = DOAR rândurile tabelului tipărite pe paginile cerute, în ordinea tipăririi. Dacă paginile cerute nu au niciun rând de tabel (de exemplu pagina de raport), "randuri": [].
- Fiecare rând are în plus cheia "nr_crt" = numărul de ordine (nr. crt.) TIPĂRIT pe acel rând, ca întreg JSON. Dacă rândul nu are nr. crt. tipărit sau cifra nu se poate citi, omite cheia și scrie o mențiune în "incerte". Nu numeri tu rândurile și nu completezi numere lipsă.
- antet: doar ce e tipărit pe paginile cerute; ce nu apare pe ele = null.
- nr_randuri_tiparit = doar un TOTAL tipărit explicit pe paginile cerute (de exemplu „Total suduri examinate: 330”); ultimul nr. crt. NU se scrie aici (e deja pe rândul lui); altfel null.
- pagini_necitite = paginile cerute pe care nu le-ai putut citi, în numerotarea PDF-ului primit (1 = prima pagină a PDF-ului primit).
- incerte: identifici rândul prin nr. crt. tipărit (de exemplu „Nr. crt. 112: adancime_mm, 4.1 sau 4.7”) sau, dacă nu are, prin cod_raw.`

export function textFelie(f: Felie, plan: { n: number; mod: ModFelii }): string {
  const et = etichetaPagini(f.pagini), n = plan.n
  return plan.mod === 'intreg'
    ?`PDF-ul atașat e buletinul NDT întreg (${n} pagini). Transcrie DOAR paginile ${et} (numerotarea paginilor din PDF): rândurile tabelului tipărite pe ele, conform regulilor; celelalte pagini le citesc alte apeluri.`
    : `PDF-ul atașat conține doar paginile ${et} ale buletinului NDT (${n} pagini în total); pagina 1 din el = pagina ${f.pagini[0]} a buletinului. ` +
      'Transcrie rândurile tabelului tipărite pe toate paginile lui, conform regulilor.'
}

// ── completitudinea citirii ÎNTREGI (review #1311 r2 P1) ─────────────────────────────────────────────────────────────────────
// Citirea dintr-un singur apel (≤ 3 pagini, sau PDF-ul pe care nu-l putem tăia) nu are nr. crt. pe rând; numitorul determinist e totalul
// tipărit (ultimul nr. crt. sau totalul, cum cere promptul de bază). Steagul modelului nu ajunge singur: pagini necitite, total lipsă
// sau total ≠ numărul rândurilor citite = parțial + mențiune. Valorile incerte rămân semnalate separat (avertismentul de pe ecran).
export function completitudineIntreaga(c: CitireLipita): CitireLipita {
  const incerte = [...c.incerte]
  let partial = c.partial || c.antet.partial || c.pagini_necitite.length > 0 || c.antet.pagini_necitite.length > 0
  const t = c.antet.nr_randuri_tiparit, n = c.randuri.length
  const mentiune = t === null
    ? `Numărul rândurilor nu se poate verifica: niciun total / ultim nr. crt. tipărit citit (${n} rânduri citite); numără rândurile pe PDF.`
    : t !== n ? `Totalul tipărit (${t}) diferă de numărul rândurilor citite (${n}); numără rândurile pe PDF.` : null
  if (mentiune) { partial = true; if (incerte.length < MAX_INCERTE) incerte.push(mentiune) }
  return { ...c, antet: { ...c.antet, partial }, incerte, partial }
}

// ── lipirea ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type AntetNdt = { firma: string | null; metoda: string | null; numar: string | null; data: string | null; tronson: string | null
  nr_randuri_tiparit: number | null; partial: boolean; pagini_necitite: number[] }
export type CitireLipita = { antet: AntetNdt; randuri: Record<string, unknown>[]; incerte: string[]; partial: boolean; pagini_necitite: number[] }
/** O felie validată (valideazaFelieNdt din handler.ts): pagini_necitite în numerotarea PDF-ului trimis (1 … paginiPdf); pagina
 *  buletinului = pagina + decalaj (vezi Felie). */
export type FelieCitita = { pagini: Interval; paginiPdf: number; decalaj: number
  citire: { antet: AntetNdt; randuri: Record<string, unknown>[]; incerte: string[] }; nrCrt: (number | null)[]; incertMetoda: string | null }

export const MAX_INCERT = 500           // = fn_sud_citire_valida (20270115b): fiecare mențiune ≤ 500 de caractere
export const MAX_INCERTE = 2000         // = fn_sud_citire_valida: cel mult 2000 de mențiuni
export const MAX_ABATERI_SERIE = 50     // mențiunile individuale despre serie; restul într-o singură mențiune de total

const CAMPURI_ANTET = ['firma', 'metoda', 'numar', 'data', 'tronson'] as const

// Mențiunea cu pagina în față, doar dacă încape întreagă; altfel textul feliei rămâne neschimbat (niciodată tăiat, L21).
const cuPagini = (p: Interval, t: string) => { const c = `Pag. ${etichetaPagini(p)}: ${t}`; return c.length <= MAX_INCERT ? c : t }

/** Valorile unui câmp pe felii: identice (sau una singură) = valoarea; niciuna = null; diferite = null + mențiune (L11: nu prima apariție). */
function concordant<V extends string | number>(camp: string, valori: { p: Interval; v: V | null }[]): { v: V | null; incert: string | null } {
  const cu = valori.filter((x): x is { p: Interval; v: V } => x.v !== null)
  const distincte = [...new Set(cu.map(x => x.v))]
  if (distincte.length <= 1) return { v: distincte[0] ?? null, incert: null }
  const lung = `Antet: ${camp} diferă între pagini: ${cu.map(x => `„${x.v}” (pag. ${etichetaPagini(x.p)})`).join(', ')}; verifică pe PDF.`
  const scurt = `Antet: ${camp} diferă între pagini (${cu.map(x => `pag. ${etichetaPagini(x.p)}`).join(', ')}); verifică pe PDF.`
  return { v: null, incert: lung.length <= MAX_INCERT ? lung : scurt }
}

/**
 * Seria nr. crt. tipărită, pe rândurile lipite (L12: numitorul determinist). Dovedită = toate rândurile au nr. crt. și seria e exact
 * 1, 2, … N. Orice altceva = nedovedită, cu mențiuni (unde: rândul din tabel, de la 1, și paginile feliei).
 */
export function verificaSerie(nr: (number | null)[], pagini: Interval[]): { dovedita: boolean; ultim: number | null; probleme: string[] } {
  const probleme: string[] = []
  const N = nr.length
  const unde = (i: number) => `rândul ${i + 1}, pag. ${etichetaPagini(pagini[i])}`
  const fara = nr.map((x, i) => x === null ? i : -1).filter(i => i >= 0)
  if (N === 0) return { dovedita: false, ultim: null, probleme: ['Completitudine nedovedită: niciun rând citit.'] }
  if (fara.length) probleme.push(`Completitudine nedovedită: ${fara.length} din ${N} rânduri fără nr. crt. citit (primul: ${unde(fara[0])}); numără rândurile pe PDF.`)
  if (nr[0] !== null && nr[0] !== 1) probleme.push(`Seria nr. crt. începe la ${nr[0]} (${unde(0)}), nu la 1: pot lipsi rânduri înainte.`)
  const abateri: string[] = []
  for (let i = 1; i < N; i++) {
    const p = nr[i - 1], c = nr[i]
    if (p === null || c === null || c === p + 1) continue
    abateri.push(c > p + 1
      ? `După nr. crt. ${p} (${unde(i - 1)}) urmează ${c} (${unde(i)}): lipsesc nr. crt. ${p + 1}${c - 1 > p + 1 ? `–${c - 1}` : ''}.`
      : `După nr. crt. ${p} (${unde(i - 1)}) urmează ${c} (${unde(i)}): rând repetat sau în altă ordine.`)
  }
  probleme.push(...abateri.slice(0, MAX_ABATERI_SERIE))
  if (abateri.length > MAX_ABATERI_SERIE) probleme.push(`Încă ${abateri.length - MAX_ABATERI_SERIE} întreruperi ale seriei nr. crt.; verifică pe PDF.`)
  const dovedita = probleme.length === 0
  return { dovedita, ultim: dovedita ? nr[N - 1] : null, probleme }
}

/**
 * Lipirea deterministă a feliilor, în ordinea paginilor. Rândurile = concatenarea; incerte = ale fiecărei felii (cu paginile în față),
 * apoi cele ale lipirii; partial = oricare felie parțială SAU seria nedovedită SAU totalul tipărit în conflict; pagini_necitite =
 * reuniunea, în numerotarea buletinului. Întoarce { ok: false } (fără excepții) dacă rezultatul ar depăși limitele formei salvate.
 */
export function lipesteFelii(felii: FelieCitita[]): { ok: true; citire: CitireLipita; serie: ReturnType<typeof verificaSerie> } | { ok: false; detaliu: string } {
  if (!felii.length) return { ok: false, detaliu: 'nicio felie' }
  const randuri: Record<string, unknown>[] = [], nr: (number | null)[] = [], paginiRand: Interval[] = []
  const incerte: string[] = [], necitite = new Set<number>()
  let partial = false
  for (const f of felii) {
    for (const [i, r] of f.citire.randuri.entries()) { randuri.push(r); nr.push(f.nrCrt[i] ?? null); paginiRand.push(f.pagini) }
    for (const t of f.citire.incerte) incerte.push(cuPagini(f.pagini, t))
    // pagina din PDF-ul trimis → pagina buletinului; în afara PDF-ului trimis = refuz (nu se mută tăcut). În modul „intreg” o pagină
    // raportată din afara feliei se păstrează: e tot o pagină a buletinului pe care modelul spune că n-a citit-o.
    for (const p of f.citire.antet.pagini_necitite) {
      if (!Number.isSafeInteger(p) || p < 1 || p > f.paginiPdf) return { ok: false, detaliu: `pag. ${etichetaPagini(f.pagini)}: pagina necitită ${p} nu e în PDF-ul trimis` }
      necitite.add(p + f.decalaj)
    }
    if (f.citire.antet.partial) partial = true
  }
  // antetul: concordanța pe felii
  const antet: Record<string, unknown> = {}
  for (const camp of CAMPURI_ANTET) {
    const c = concordant(camp, felii.map(f => ({ p: f.pagini, v: f.citire.antet[camp] })))
    antet[camp] = c.v
    // conflictul de antet între felii = citire parțială (review #1311 r2 P2): lipirea n-a putut decide, omul verifică pe PDF
    if (c.incert) { incerte.push(c.incert); partial = true }
  }
  // metoda tipărită lung (> 40): aceeași mențiune de pe mai multe felii se păstrează o dată
  for (const m of new Set(felii.map(f => f.incertMetoda).filter((x): x is string => !!x))) incerte.push(m)
  // completitudinea: seria nr. crt. + totalul tipărit
  const serie = verificaSerie(nr, paginiRand)
  if (!serie.dovedita) partial = true
  incerte.push(...serie.probleme)
  const total = concordant('totalul tipărit (nr_randuri_tiparit)', felii.map(f => ({ p: f.pagini, v: f.citire.antet.nr_randuri_tiparit })))
  if (total.incert) { incerte.push(total.incert); partial = true }
  if (total.v !== null && serie.dovedita && total.v !== serie.ultim) {
    incerte.push(`Totalul tipărit (${total.v}) diferă de ultimul nr. crt. (${serie.ultim}); numără rândurile pe PDF.`)
    partial = true
  }
  // Capătul tabelului (review #1311 r1 P1): seria continuă dovedește doar că nu lipsește nimic ÎNTRE rânduri, nu că s-a ajuns la ultimul
  // rând — o coadă omisă (ultimele rânduri / ultima felie goală) lasă tot o serie 1…k. Doar un total tipărit egal cu ultimul nr. crt.
  // dovedește capătul. Fără total: parțial + mențiune, iar totalul rămâne necunoscut (nu se fabrică din rândurile citite).
  if (total.v === null && !total.incert && serie.dovedita) {
    incerte.push(`Sfârșitul tabelului nu e dovedit (niciun total tipărit citit): ultimul nr. crt. citit e ${serie.ultim}; verifică pe PDF că nu urmează alte rânduri.`)
    partial = true
  }
  // O pagină raportată necitită = citire parțială, orice ar spune steagul feliei (review #1311 r1 P1).
  if (necitite.size) partial = true
  const nrTiparit = total.v
  if (incerte.length > MAX_INCERTE) return { ok: false, detaliu: `incerte: peste ${MAX_INCERTE} (după lipirea feliilor)` }
  const pagini = [...necitite].sort((x, y) => x - y)
  const a: AntetNdt = { ...(antet as Pick<AntetNdt, typeof CAMPURI_ANTET[number]>), nr_randuri_tiparit: nrTiparit, partial, pagini_necitite: pagini }
  return { ok: true, citire: { antet: a, randuri, incerte, partial, pagini_necitite: [...pagini] }, serie }
}
