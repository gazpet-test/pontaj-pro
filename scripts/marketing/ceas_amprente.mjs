// Amprentele 20270318a (ceasul Marketing): md5 pe corpul functiei public.marketing_cron_tick() si pe corpul functiei trigger
// public.fn_marketing_postari_clip_cunoscut(), fara CR, exact cum le compara migrarea / revenirea / proba de clona
// (md5(replace(prosrc, chr(13), ''))). Corpul = textul dintre "AS $$" si "$$;" al CREATE-ului ceasului, respectiv dintre "AS $tg$" si "$tg$;".
//   node scripts/marketing/ceas_amprente.mjs            -> afiseaza amprentele si verifica fisierele (cod 1 la nepotrivire)
//   node scripts/marketing/ceas_amprente.mjs --scrie    -> completeaza c_nou / c_tg_nou in migrare, revenire si proba de clona
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const F_MIG = 'supabase/migrations/20270318a_marketing_cron_clipuri.sql'
export const F_REV = 'supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql'
export const F_CLONA = 'supabase/tests/20270318a_marketing_cron_clipuri_clona.sql'
const CREATE = 'CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void'
const CREATE_TG = 'CREATE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger'

export const citeste = (rel) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
export const md5 = (s) => createHash('md5').update(s, 'utf8').digest('hex')
// corpul functiei dintr-un fisier (exact un CREATE al ceasului)
export function corpCeas(text) {
  const i = text.indexOf(CREATE)
  if (i < 0 || text.indexOf(CREATE, i + 1) >= 0) throw new Error('fisierul trebuie sa aiba exact un CREATE al ceasului')
  const a = text.indexOf('AS $$', i)
  const b = text.indexOf('$$;', a + 5)
  if (a < 0 || b < 0) throw new Error('corpul ceasului nu e intre AS $$ ... $$;')
  return text.slice(a + 5, b)
}
// corpul functiei trigger (exact un CREATE, doar in migrare)
export function corpTrigger(text) {
  const i = text.indexOf(CREATE_TG)
  if (i < 0 || text.indexOf(CREATE_TG, i + 1) >= 0) throw new Error('fisierul trebuie sa aiba exact un CREATE al functiei trigger')
  const a = text.indexOf('AS $tg$', i)
  const b = text.indexOf('$tg$;', a + 7)
  if (a < 0 || b < 0) throw new Error('corpul functiei trigger nu e intre AS $tg$ ... $tg$;')
  return text.slice(a + 7, b)
}
export function amprente() {
  const vechi = corpCeas(citeste(F_REV)), nou = corpCeas(citeste(F_MIG)), tg = corpTrigger(citeste(F_MIG))
  return { vechi, nou, tg, md5Vechi: md5(vechi), md5Nou: md5(nou), md5Tg: md5(tg) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = amprente()
  console.log(`corp vechi   md5=${a.md5Vechi} (${a.vechi.length} car.)`)
  console.log(`corp nou     md5=${a.md5Nou} (${a.nou.length} car.)`)
  console.log(`corp trigger md5=${a.md5Tg} (${a.tg.length} car.)`)
  const tinte = [
    [F_MIG, /c_nou CONSTANT text := '[^']*'/, `c_nou CONSTANT text := '${a.md5Nou}'`], [F_REV, /c_nou CONSTANT text := '[^']*'/, `c_nou CONSTANT text := '${a.md5Nou}'`],
    [F_CLONA, /c_nou CONSTANT text := '[^']*'/, `c_nou CONSTANT text := '${a.md5Nou}'`],
    [F_MIG, /c_tg_nou CONSTANT text := '[^']*'/, `c_tg_nou CONSTANT text := '${a.md5Tg}'`], [F_REV, /c_tg_nou CONSTANT text := '[^']*'/, `c_tg_nou CONSTANT text := '${a.md5Tg}'`],
    [F_CLONA, /c_tg_nou CONSTANT text := '[^']*'/, `c_tg_nou CONSTANT text := '${a.md5Tg}'`],
  ]
  let rau = 0
  for (const [f, re, corect] of tinte) {
    const brut = readFileSync(join(ROOT, f), 'utf8')
    const potriviri = brut.match(new RegExp(re.source, 'g')) || []
    if (potriviri.length !== 1) { console.log(`NU  ${f}: ${potriviri.length} locuri ${corect.split(' ')[0]} (trebuie 1)`); rau++; continue }
    if (potriviri[0] === corect) { console.log(`OK  ${f} ${corect.split(' ')[0]}`); continue }
    if (process.argv.includes('--scrie')) { writeFileSync(join(ROOT, f), brut.replace(re, corect)); console.log(`SCRIS ${f} ${corect.split(' ')[0]}`) }
    else { console.log(`NU  ${f}: ${potriviri[0]}`); rau++ }
  }
  process.exit(rau ? 1 : 0)
}
