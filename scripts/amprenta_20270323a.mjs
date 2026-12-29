// Amprenta functiei livrate de 20270323a, asa cum o calculeaza revenirea din catalog:
// md5(prosrc fara CR || '|' || prosecdef || '|' || owner || '|' || proconfig::text || '|' || provolatile).
// Rulare: node scripts/amprenta_20270323a.mjs  -> scrie amprenta in revenire in locul lui AMPRENTA_FN (sau o verifica).
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const M = 'supabase/migrations/20270323a_raport_zilnic_tichete_rpc.sql', R = 'supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql'
const mig = readFileSync(M, 'utf8').replace(/\r/g, '')
const a = mig.indexOf('AS $fn$') + 7, b = mig.indexOf('$fn$;', a)
if (a < 7 || b < 0) throw new Error('corpul $fn$ nu s-a gasit')
const corp = mig.slice(a, b)
const amp = createHash('md5').update(corp + '|true|postgres|{"search_path=public, pg_temp"}|v').digest('hex')
let rev = readFileSync(R, 'utf8')
const crlf = rev.includes('\r\n')
const veche = rev.match(/IS DISTINCT FROM '([0-9a-f]{32}|AMPRENTA_FN)'\s*\n\s*-- ACL EXACT/)
if (!veche) throw new Error('locul amprentei nu s-a gasit in revenire')
if (veche[1] !== amp) { rev = rev.replace(veche[1], amp); writeFileSync(R, rev); console.log(`amprenta scrisa in revenire: ${amp} (era ${veche[1]}; CRLF=${crlf})`) }
else console.log(`amprenta neschimbata: ${amp}`)
