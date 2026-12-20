// Mutanții probei de paritate F1d (node scripts/pglite/test_portal_f1d_mutanti.cjs, după instalarea PGlite din test_portal_f1d_paritate.mjs): fiecare abatere a logicii ecranului trebuie să facă proba să PICE (cod de ieșire != 0) pe linia ei.
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..', '..')
const sursa = fs.readFileSync(path.join(root, 'src/portal/portalIntrareLogica.js'), 'utf8')
const M = [
  ['fara aabbcc', "    || (pin[0] === pin[1] && pin[2] === pin[3] && pin[4] === pin[5])                    // aabbcc\n", '\n', 'PIN slab'],
  ['fara trecerea 9->0', 'const d = (Number(pin[i]) - Number(pin[i - 1]) + 10) % 10', 'const d = Number(pin[i]) - Number(pin[i - 1])', 'PIN slab'],
  ['fara 0040', "  if (/^00407[0-9]{8}$/.test(v)) v = '+' + v.slice(2)\n  else if", '  if', 'telefonul'],
  ['nume fara sedila', "'Ş': 'S', ", '', 'numele'],
  ['nume cu un cuvant', 'if (cuv.length < 2) return null', 'if (cuv.length < 1) return null', 'numele'],
  ['validatorul fara forma valida intai (r1 P2-4)', '  if (tipCod(c) !== null) return null\n', '', 'validatorul ecranului'],
  ['cod cu I','export const RE_COD = /^([0-9]{6}|[2-9A-HJKMNP-Z]{10}|[2-9A-HJKMNP-Z]{24})$/', 'export const RE_COD = /^([0-9]{6}|[2-9A-NP-Z]{10}|[2-9A-HJKMNP-Z]{24})$/', 'forma codului'],
]
let rau = 0
for (const [nume, din, in_, linie] of M) {
  if (sursa.split(din).length !== 2) { console.log('NU  mutantul nu se aplică (text neunic / lipsă):', nume); rau++; continue }
  const f = (fs.mkdirSync(path.join(root, '.tmp'), { recursive: true }), path.join(root, '.tmp', 'logica_mutant_f1d.mjs'))
  fs.writeFileSync(f, sursa.replace(din, in_))
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/pglite/test_portal_f1d_paritate.mjs'), '--logica', f], { cwd: root, encoding: 'utf8' })
  const pica = r.status !== 0 && r.stdout.split('\n').some(l => l.startsWith('  NU ') && l.includes(linie))
  console.log(`${pica ? 'OK ' : 'NU '} ${nume}: ieșire ${r.status}, prins pe „${linie}”`)
  if (!pica) rau++
}
console.log(rau ? `MUTANTI SCAPATI: ${rau}` : 'toți mutanții prinși')
process.exit(rau ? 1 : 0)
