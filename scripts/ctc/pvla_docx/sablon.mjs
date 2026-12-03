// Pregătește cele două șabloane PVLA (4 roluri / 5 roluri cu proiectantul) din formularul real.
//
//   node scripts/ctc/pvla_docx/sablon.mjs --formular <PROCESE VERBALE LA SL.docx> --firma "<FIRMA>" --iesire <dir>
//
// Formularul se citește DOAR; ieșirea (pvla_sablon_4_roluri.docx, pvla_sablon_5_roluri.docx, sablon_jurnal.md) NU poate fi
// pe NAS / Drive și nu intră în repo (conține numele obiectivului). Șabloanele se aprobă de CTC înainte de folosire.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { sablonDinFormular } from './sablonFormular.mjs'

const iesireInterzisa = d => /^[YZG]:/i.test(path.resolve(d)) || /^\\\\/.test(path.resolve(d)) || /^\/\//.test(d)

async function main(argv) {
  const a = {}
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (!['--formular', '--firma', '--iesire'].includes(k)) throw new Error(`opțiune necunoscută: ${k}`)
    a[k.slice(2)] = argv[++i]
  }
  if (!a.formular || !a.firma || !a.iesire) throw new Error('folosire: --formular <docx> --firma "<FIRMA>" --iesire <dir>')
  if (iesireInterzisa(a.iesire)) throw new Error(`ieșirea nu poate fi pe NAS / Drive: ${a.iesire}`)
  const octeti = fs.readFileSync(a.formular)
  const r = await sablonDinFormular(octeti, { firma: a.firma })
  fs.mkdirSync(a.iesire, { recursive: true })
  const sha = b => crypto.createHash('sha256').update(b).digest('hex')
  const scrie = (nume, b) => { fs.writeFileSync(path.join(a.iesire, nume), b); return sha(b) }
  const s4 = scrie('pvla_sablon_4_roluri.docx', r.patru)
  const s5 = scrie('pvla_sablon_5_roluri.docx', r.cinci)
  const md = ['# Șabloanele PVLA pregătite din formular', '', `Formular: \`${path.basename(a.formular)}\` (sha256 ${sha(octeti)})`, '',
    `- pvla_sablon_4_roluri.docx — sha256 ${s4}`, `- pvla_sablon_5_roluri.docx — sha256 ${s5}`, '', '## Ce s-a făcut', '', ...r.jurnal.map(x => `- ${x}`), '',
    'De aprobat de CTC (D12) înainte de folosire: textul fix, așezarea, locul proiectantului.', ''].join('\n')
  fs.writeFileSync(path.join(a.iesire, 'sablon_jurnal.md'), md, 'utf8')
  console.log(`șabloane scrise în ${path.resolve(a.iesire)}: 4 roluri ${s4.slice(0, 12)}…, 5 roluri ${s5.slice(0, 12)}…`)
}

if (path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch(e => { console.error('EROARE:', e?.message || e); process.exit(1) })
}
