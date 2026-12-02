// Generează DOCX-ul unor PV-uri de lucrări ascunse din șablonul aprobat + datele lor (aceeași funcție ca în aplicație:
// src/ctc/pvlaDocx.js). Varianta locală până la S4c (ecranul de emitere).
//
//   node scripts/ctc/pvla_docx/genereaza.mjs --sablon <sablon.docx> --date <date.json> --iesire <fisier.docx> [--ciorna]
//
// date.json = { "titlu": "PV …", "firma": "…", "pvuri": [ { "campuri": { "nr": …, "data": …, … }, "semnatari": { … } } ] }
// (formele valorilor și regulile: antetul din src/ctc/pvlaDocx.js). PV-urile cu semnatari diferiți se împart pe fișiere:
// <fisier>.docx, <fisier>_2.docx, … Fiecare fișier primește alături un .sha256.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genereazaPvlaDocx, grupeazaPeFisiere } from '../../../src/ctc/pvlaDocx.js'

const iesireInterzisa = d => /^[YZG]:/i.test(path.resolve(d)) || /^\\\\/.test(path.resolve(d)) || /^\/\//.test(d)

export async function genereazaFisiere({ sablon, date, iesire, ciorna = false }) {
  const grupuri = grupeazaPeFisiere(date.pvuri)
  const rez = []
  for (let i = 0; i < grupuri.length; i++) {
    const r = await genereazaPvlaDocx(sablon, { ...date, pvuri: grupuri[i] }, { ciorna })
    const f = i === 0 ? iesire : iesire.replace(/\.docx$/i, '') + `_${i + 1}.docx`
    rez.push({ fisier: f, octeti: r.octeti, sha256: r.sha256, pvuri: grupuri[i].length })
  }
  return rez
}

async function main(argv) {
  const a = { ciorna: false }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k === '--ciorna') a.ciorna = true
    else if (['--sablon', '--date', '--iesire'].includes(k)) a[k.slice(2)] = argv[++i]
    else throw new Error(`opțiune necunoscută: ${k}`)
  }
  if (!a.sablon || !a.date || !a.iesire) throw new Error('folosire: --sablon <docx> --date <json> --iesire <fisier.docx> [--ciorna]')
  if (iesireInterzisa(a.iesire)) throw new Error(`ieșirea nu poate fi pe NAS / Drive: ${a.iesire}`)
  const rez = await genereazaFisiere({ sablon: fs.readFileSync(a.sablon), date: JSON.parse(fs.readFileSync(a.date, 'utf8')), iesire: a.iesire, ciorna: a.ciorna })
  for (const r of rez) {
    fs.mkdirSync(path.dirname(path.resolve(r.fisier)), { recursive: true })
    fs.writeFileSync(r.fisier, r.octeti)
    fs.writeFileSync(r.fisier + '.sha256', `${r.sha256}  ${path.basename(r.fisier)}\n`)
    console.log(`${r.fisier}: ${r.pvuri} PV, sha256 ${r.sha256}`)
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch(e => { console.error('EROARE:', e?.message || e); process.exit(1) })
}
