// Scrie în scripts/modele_banc/prompturi/ prompturile DE PRODUCȚIE folosite de bancul compara_56.mjs, luate direct din modulele
// funcțiilor edge (nu copiate de mână), ca proba 5.6 să ruleze pe instrucțiunile reale. Se rulează din rădăcina repo-ului:
//   deno run --allow-read --allow-write=scripts/modele_banc/prompturi --no-lock --node-modules-dir=none scripts/modele_banc/extrage_prompturi.ts
// După orice schimbare a prompturilor din funcții, rulează din nou (fișierele generate au antetul cu sursa).
import { REGULA_TABEL } from '../../supabase/functions/_shared/transcriereTabel.ts'
import { promptE3 } from '../../supabase/functions/ocr-packing-list/avizE3.ts'
import { PROMPT as PROMPT_ARBITRU, PROMPT_VERSIUNE } from '../../supabase/functions/ofertare-ocr-arbitreaza/prompt.ts'
import { PROMPT_A, SCHEMA_A } from '../../supabase/functions/ofertare-cantitati-extrage/extractorA.ts'
import { PROMPT_NDT } from '../../supabase/functions/izo-ndt-citeste/handler.ts'

const DIR = new URL('./prompturi/', import.meta.url)
await Deno.mkdir(DIR, { recursive: true })
const scrie = (nume: string, text: string) => Deno.writeTextFile(new URL(nume, DIR), text.trimEnd() + '\n')

// ofertare_scan: instrucțiunea din ofertare-citire-test (PROMPT_TEXT nu e exportat din index.ts, care pornește serverul la import):
// aceeași primă frază + REGULA_TABEL comună cu ingest-ul de producție; fără regula marcajelor de pagină (depinde de felie).
await scrie('ofertare_scan.md', `Extrage TOT textul lizibil din acest fragment de document (licitație publică românească — caiet de sarcini / fișă de date / liste cantități / clarificări). Transcrie fidel, în ordinea de pe pagină, inclusiv tabele (după regula TABELE de mai jos). NU rezuma, NU comenta, NU adăuga nimic de la tine.
${REGULA_TABEL}
Răspunde DOAR cu textul extras.`)
await scrie('aviz_e3.md', promptE3('aviz_teava'))
await scrie('aviz_e3_curbe.md', promptE3('lista_curbe'))
await scrie('buletin_ndt.md', PROMPT_NDT)
// cantitati: numele documentului și rolul secțiunii sunt parametri în producție; în banc rămân generici. Textul bucății vine ca --doc .txt.
await scrie('cantitati.md', PROMPT_A('documentul de test', 'lista_cantitati'))
await Deno.writeTextFile(new URL('cantitati_schema.json', DIR), JSON.stringify(SCHEMA_A, null, 2) + '\n')
// arbitraj_ocr: promptul arbitrului (versiunea din prompt.ts); imaginea benzii = --doc, citirile + contextul = --text
await scrie('arbitraj_ocr.md', PROMPT_ARBITRU)
await scrie('VERSIUNI.md', `Generat din modulele edge de pe acest commit. Arbitraj: ${PROMPT_VERSIUNE}.`)
console.log('prompturi scrise în', DIR.pathname)
