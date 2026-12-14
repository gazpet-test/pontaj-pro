#!/usr/bin/env node
// Spune ce edge functions au fost modificate în repo DUPĂ ultimul lor deploy.
//
// De ce există: pe 18.09.2026 `ofertare-acoperire` avea în main filtrul de titular activ și
// fix-ul DUAE, dar producția rula o versiune mai veche. Trei zile motorul a propus la licitații
// oameni cu contract închis, fără ca nimic să semnaleze diferența.
//
// Rulare:  SUPABASE_ACCESS_TOKEN=sbp_... node scripts/verifica-edge-functions.mjs
// Ieșire:  cod 1 dacă vreo funcție are modificări nepublicate, 0 altfel.
//
// DE CE NU COMPARĂM CODUL. Patru încercări pe 21.09.2026, toate cu „43 din 43 diferite":
//   1. `/functions/{slug}/body` din Management API întoarce bundle-ul eszip, nu sursa.
//   2. `supabase functions download` despachetează bundle-ul, dar sursa iese trecută prin
//      formatarea Deno: alte ghilimele, punct-și-virgulă adăugate, array-uri desfăcute.
//   3. `deno fmt` pe ambele părți aliniază ghilimelele și punctul-și-virgula, dar NU și
//      array-urile: formatarea păstrează desfacerea scrisă de autor și adaugă virgulă la final.
//      Nu există o formă canonică la care să ajungă ambele.
//   4. Concluzia: transformarea de la deploy nu e reversibilă la un text comparabil.
//
// ÎNCERCARE EȘUATĂ, 22.09.2026 — ca să nu se repete. `?include_files=true` pe
// `/v1/projects/{ref}/functions/{slug}` PARE să întoarcă fișierele sursă: prin serverul MCP
// de Supabase chiar le-am citit, pentru cinci funcții, și am putut compara caracter cu
// caracter. Am scris verificarea pe conținut pe baza asta. În CI, cu tokenul real:
// „verificate pe conținut: 0, pe date: 43" — parametrul nu face nimic pe ruta REST.
// Deci MCP-ul obține sursa altfel decât printr-un query param. Până se află cum, rămâne
// metoda pe date: e slabă, dar e ADEVĂRATĂ. Un verificator care tace nu e mai bun decât unul
// care face zgomot degeaba — e mai rău, pentru că pare că verifică.
//
// CE S-A VERIFICAT MANUAL în 22.09.2026, prin MCP, ca să nu se refacă munca:
// `ofertare-citire-test`, `ofertare-e0-autofill`, `ofertare-inventar-ai` și
// `ofertare-fisier-semnat` sunt IDENTICE cu producția — apar aici doar pentru că au fost
// aduse în repo pe 12.09 (PR #245) fără modificare de cod, deci commit-ul e mai nou decât
// deploy-ul. `ofertare-rfq-inbox` diferă REAL: repo-ul citește `RFQ_INBOX_SECRET` din Edge
// Secrets, producția are încă secretul scris literal în sursă. Deployul ei rupe intrarea
// ofertelor pe oferte@gazpet.ro până când secretul e pus ȘI antetul din Apps Script e
// actualizat (task #51).
//
// Data commit-ului față de data deploy-ului răspunde exact la întrebarea care ne interesa —
// „s-a publicat ce e în main?" — fără niciun artefact de formatare, dintr-o singură cerere.
//
// CE NU PRINDE, spus pe față:
//   · o modificare doar de comentariu apare ca „nepublicată" (fals pozitiv, inofensiv);
//   · dacă cineva deployează de pe o copie locală cu modificări necomise, aici pare la zi;
//   · un commit masiv care atinge multe funcții deodată (o trecere de lint, o redenumire)
//     le marchează pe toate ca nepublicate, deși codul lor nu s-a schimbat în fond.
// Pentru amândouă, semnalul rămâne util: spune unde să te uiți, nu ce să crezi.

import { readdir } from 'node:fs/promises'
import { ultimaModificare } from './edgeDependente.mjs'
import { esteIdenticVerificat } from './edgeIdentice.mjs'   // aduse în repo exact ca pe producție, fără deploy (expiră singur)

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'dxczwkbciseqniprspcu'
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN
const DIR = 'supabase/functions'

// Toleranță: fluxul normal e „deployez, apoi comit", deci commit-ul cade cu un minut-două
// după deploy fără ca producția să fie în urmă. Sub prag nu e semnal. Peste — la Domnești
// decalajul real a fost de trei zile, deci pragul nu îneacă niciodată cazul care contează.
const TOLERANTA_MIN = Number(process.env.TOLERANTA_MIN || 120)

if (!TOKEN) {
  console.error('Lipsește SUPABASE_ACCESS_TOKEN (Settings → Secrets → Actions, sau `gh secret set` de pe laptop).')
  process.exit(2)
}

const data = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ')

// Data ultimei modificări care privește funcția = cea mai nouă dintre folderul ei (fără teste) și fișierele din afara lui
// care intră efectiv în bundle (_shared sau alt folder), după graful esbuild — vezi scripts/edgeDependente.mjs. Înainte de
// 07.10.2026 se citea doar folderul: o schimbare făcută numai în _shared (ex. _shared/tipDocument.mjs pentru
// ofertare-seap-import) ajungea pe Vercel și pe worker, iar funcția edge rămânea pe codul vechi fără niciun semnal.
// O funcție al cărei graf nu se poate demonstra (alias fără hartă, import() calculat…) NU e „la zi”: pică verificarea.

const r = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/functions`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
})
if (!r.ok) {
  console.error(`Nu pot lista funcțiile publicate: HTTP ${r.status} ${await r.text().catch(() => '')}`)
  process.exit(2)
}
const publicate = new Map((await r.json()).map(f => [f.slug, f]))

const nepublicate = [], laZi = [], niciodataPublicate = [], faraIstoric = [], nedemonstrabile = [], identice = []
const cache = new Map() // datele git ale fișierelor _shared se repetă de la o funcție la alta
const inRepo = new Set()

for (const d of (await readdir(DIR, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
  if (!d.isDirectory() || d.name.startsWith('_')) continue // _test, _shared: nu-s funcții
  const slug = d.name
  inRepo.add(slug)
  const meta = publicate.get(slug)
  if (!meta) { niciodataPublicate.push(slug); continue }
  if ((await esteIdenticVerificat(DIR, slug, meta.version)).ok) { identice.push(`${slug} v${meta.version}`); continue }
  const um = await ultimaModificare(DIR, slug, { cache })
  if (!um) { faraIstoric.push(slug); continue }
  if (um.probleme.length) { nedemonstrabile.push({ slug, probleme: um.probleme }); continue }
  const rec = { slug, v: meta.version, commit: um.commit, din: um.din, deploy: Number(meta.updated_at) }
  rec.intarziereMin = Math.round((rec.commit - rec.deploy) / 60000)
  ;(rec.intarziereMin > TOLERANTA_MIN ? nepublicate : laZi).push(rec)
}

const zile = m => m >= 1440 ? `${Math.round(m / 1440)} zile` : m >= 60 ? `${Math.round(m / 60)} ore` : `${m} min`
const linie = x => `  ${x.slug.padEnd(32)} v${String(x.v).padEnd(4)} commit ${data(x.commit)} · deploy ${data(x.deploy)} · în urmă cu ${zile(x.intarziereMin)}`
  + (x.din ? `  ← prin ${x.din.slice(DIR.length + 1)}` : '')

console.log(`\nEdge functions din ${DIR}, față de proiectul ${PROJECT_REF}\n`)
console.log(`✅ publicate după ultima modificare: ${laZi.length}   (toleranță ${TOLERANTA_MIN} min)`)
if (identice.length) console.log(`✅ identice cu producția, verificate pe conținut (scripts/edgeIdentice.mjs): ${identice.join(', ')}`)

if (nepublicate.length) {
  nepublicate.sort((a, b) => a.commit - b.commit)
  console.log(`\n❌ MODIFICATE ÎN REPO DUPĂ ULTIMUL DEPLOY (${nepublicate.length}) — producția rulează cod vechi:`)
  console.log('   („← prin …” = s-a schimbat un fișier din afara folderului funcției care intră în bundle-ul ei: _shared sau alt folder)')
  nepublicate.forEach(x => console.log(linie(x)))
  console.log(`\n   Deploy:  supabase functions deploy <slug> --project-ref ${PROJECT_REF}`)
  console.log('   Dacă modificarea era doar un comentariu, un deploy o liniștește oricum.')
  console.log('   Verifică ÎNTÂI ce cere funcția: dacă versiunea din repo citește un secret nou')
  console.log('   din Edge Secrets, deployul fără secretul pus rupe apelantul (vezi ofertare-rfq-inbox).')
}
if (nedemonstrabile.length) {
  console.log(`\n❓ DEPENDENȚE NEDEMONSTRABILE (${nedemonstrabile.length}) — nu se poate spune dacă producția e la zi:`)
  nedemonstrabile.forEach(x => console.log(`  ${x.slug.padEnd(32)} ${x.probleme.slice(0, 3).join(' · ')}${x.probleme.length > 3 ? ` · (+${x.probleme.length - 3})` : ''}`))
  console.log('   Importul se scrie cu cale relativă / literală, sau aliasul intră în deno.json / import_map.json — vezi scripts/edgeDependente.mjs.')
}
if (niciodataPublicate.length) {
  console.log(`\n⚠️  în repo dar nepublicate niciodată (${niciodataPublicate.length}): ${niciodataPublicate.join(', ')}`)
}
if (faraIstoric.length) {
  console.log(`\n⚠️  fără istoric git (${faraIstoric.length}): ${faraIstoric.join(', ')} — clonă superficială?`)
}

// Cele ~90 de funcții publicate dar lipsă din repo sunt experimente și unelte tmp vechi.
// Doar numărul, ca să nu îngroape ce contează.
const doarLive = [...publicate.keys()].filter(s => !inRepo.has(s))
if (doarLive.length) console.log(`\nℹ️  publicate dar lipsă din repo: ${doarLive.length} (experimente și unelte tmp vechi)`)

process.exit(nepublicate.length || nedemonstrabile.length ? 1 : 0)
