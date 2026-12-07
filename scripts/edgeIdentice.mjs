// Funcții edge aduse în repo EXACT ca pe producție, fără deploy (verificat caracter cu caracter prin Supabase MCP
// get_edge_function). Commit-ul e mai nou decât deploy-ul, deci verifica-edge-functions.mjs le-ar marca „nepublicate”
// (fals pozitiv, ca PR #245 în 12.09.2026). Excepția e îngustă și expiră singură: se aplică DOAR cât timp
// (1) producția rulează exact versiunea verificată ȘI (2) folderul din repo are exact fișierele verificate, cu același sha256.
// Orice commit nou în folder (ex. Rocky, „Rezervor șantier”) sau orice deploy nou o anulează → verificarea normală pe date.
// Fiecare intrare spune cine a verificat, când și cum. Nu se adaugă intrări fără verificare pe conținut.

import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'

export const IDENTICE_VERIFICATE = {
  // PR #1303, 07.12.2026 (sesiunea Tichete ERP): get_edge_function → două transcrieri independente, identice
  'qr-alimentare-submit': { versiune: 44, fisiere: { 'index.ts': 'aa89d1fbf5b2f44e987476fe7bf1600892fc1052bea705f582efb51ddbfc0b5f' } },
  'qr-utilaj-info': { versiune: 40, fisiere: { 'index.ts': 'b7138cfde26c30addcac850cc00013b32c3f9e14773f0f74036a2603987b2de9' } },
  'qr-bon-comun-lookup': { versiune: 37, fisiere: { 'index.ts': '53f036f323011a81e34671761ed3c8fb52cb1f7c7b608b9858c2b74f9810f711' } },
}

/**
 * { ok: true } dacă slug-ul e în listă, versiunea de producție e cea verificată și folderul are EXACT fișierele verificate
 * (aceleași nume, același sha256 al octeților). Altfel { ok: false, motiv } — motiv null = slug-ul nu e în listă.
 */
export async function esteIdenticVerificat(dir, slug, versiuneProductie, lista = IDENTICE_VERIFICATE) {
  const e = lista[slug]
  if (!e) return { ok: false, motiv: null }
  if (Number(versiuneProductie) !== e.versiune) return { ok: false, motiv: `producția e pe v${versiuneProductie}, verificată era v${e.versiune}` }
  const folder = path.join(dir, slug)
  let nume
  try { nume = (await readdir(folder, { withFileTypes: true })).map(d => (d.isDirectory() ? d.name + '/' : d.name)).sort() }
  catch (err) { return { ok: false, motiv: `folder necitit: ${err.message}` } }
  const asteptate = Object.keys(e.fisiere).sort()
  if (nume.join('|') !== asteptate.join('|')) return { ok: false, motiv: `fișiere diferite: ${nume.join(', ')}` }
  for (const f of asteptate) {
    const sha = createHash('sha256').update(await readFile(path.join(folder, f))).digest('hex')
    if (sha !== e.fisiere[f]) return { ok: false, motiv: `${f} s-a schimbat față de copia verificată` }
  }
  return { ok: true }
}
