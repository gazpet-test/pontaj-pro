// instruiriPlan.js — logica PURĂ a ecranului „Instruiri zilnice” (E3): cine apare pe ce document, validări, contextul pentru PDF.
// Fără BD și fără DOM: datele vin din instruiriApi.js, iar documentele se randează cu src/lib/instruiriZilnice/instruiriDocs.js.
import { esteZiLucratoare, dataCivila, lucreazaCuFoc, numarText } from '../lib/instruiriZilnice/instruiriDocs.js'

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// funcții (text liber din fișa angajatului) care înseamnă meserie cu foc; folosite DOAR când alocarea pe proiect nu dă meseria (cheie)
const FUNCTII_CU_FOC = new Set(['sudor', 'sudor manual cu arc', 'sudor manual cu arc electric', 'operator sudare tevi pehd', 'lacatus', 'lacatus mecanic', 'izolator', 'muncitor izolator'])
export function persoanaLucreazaCuFoc(p) {
  if (p?.meserie) return lucreazaCuFoc(p.meserie)
  return FUNCTII_CU_FOC.has(norm(p?.functie))
}

// data zilei anterioare lucrătoare (luni–sâmbătă): de luni înapoi la sâmbătă
export function ultimaZiLucratoare(data) {
  const { y, m, z } = dataCivila(data)
  const d = new Date(Date.UTC(y, m - 1, z))
  do { d.setUTCDate(d.getUTCDate() - 1) } while (!esteZiLucratoare(d.toISOString().slice(0, 10)))
  return d.toISOString().slice(0, 10)
}

const cheieTronson = t => { const n = /^T(\d+)$/i.exec(String(t || '')); return n ? [0, Number(n[1])] : (String(t).toUpperCase() === 'OS' ? [2, 0] : [1, 0]) }
export const compareTronson = (a, b) => { const x = cheieTronson(a), y = cheieTronson(b); return x[0] - y[0] || x[1] - y[1] || String(a).localeCompare(String(b)) }

// lista de lucru a zilei: oamenii pontați azi (sau, dacă pontajul zilei nu e făcut, cei din ultima zi lucrătoare), cu tronson / echipă
// moștenite din ultima prezență cunoscută a fiecăruia; prezența deja salvată în ciornă are prioritate.
// intrări: pontatiAzi [{employee_id}], pontatiAnterior [{employee_id}], prezentaSalvata [{employee_id, tronson_cod, echipa, prezent, confirmat_la}],
//          ultimaPrezenta { [employee_id]: {tronson_cod, echipa} }, angajati { [employee_id]: {nume, functie} }, meserii { [employee_id]: meserie }
// `absentiAzi` = angajații cu cod de absență în pontajul zilei (CO, LL, CFP, IP, BO…): nu intră în listă (nici din „ultima zi lucrătoare”); un rând deja SALVAT în ciornă rămâne (alegerea explicită a MP-ului, amprenta prezenței)
export function listaDeLucru({ pontatiAzi = [], pontatiAnterior = [], prezentaSalvata = [], ultimaPrezenta = {}, angajati = {}, meserii = {}, absentiAzi = [] }) {
  const salvata = new Map(prezentaSalvata.map(r => [Number(r.employee_id), r]))
  const absenti = new Set(absentiAzi.map(Number))
  const sursa = pontatiAzi.length ? 'pontaj_azi' : (pontatiAnterior.length ? 'ultima_zi' : 'nimeni')
  const ids = new Set([...(pontatiAzi.length ? pontatiAzi : pontatiAnterior).map(r => Number(r.employee_id)).filter(id => !absenti.has(id)), ...salvata.keys()])
  const randuri = [...ids].map(id => {
    const s = salvata.get(id), u = ultimaPrezenta[id] || {}, a = angajati[id] || {}
    return {
      employee_id: id, nume: a.nume || `#${id}`, functie: a.functie || '', meserie: meserii[id] || '',
      tronson_cod: s ? s.tronson_cod || '' : u.tronson_cod || '', echipa: s ? s.echipa || '' : u.echipa || '',
      prezent: s ? !!s.prezent : true, confirmata: !!s?.confirmat_la,
    }
  })
  randuri.sort((x, y) => x.nume.localeCompare(y.nume, 'ro'))
  return { randuri, sursa }
}

// ce nu e în regulă înainte de generare (mesaje pentru MP)
export function valideaza(randuri) {
  const prez = randuri.filter(r => r.prezent)
  const probleme = []
  if (!prez.length) probleme.push('Nu e nicio persoană prezentă.')
  const faraTronson = prez.filter(r => !r.tronson_cod)
  if (faraTronson.length) probleme.push(`${faraTronson.length} persoane prezente nu au tronson (${faraTronson.slice(0, 3).map(r => r.nume).join(', ')}${faraTronson.length > 3 ? '…' : ''}).`)
  if (randuri.some(r => r.echipa && !/^[A-Z]$/.test(r.echipa))) probleme.push('Echipa trebuie să fie o literă mare (A, B, C…).')
  return probleme
}

// documentele dorite pentru zi: un permis pe tronson (doar unde sunt cu foc), un PV pe tronson / echipă, lista de utilaje
export function planDocumente(randuri) {
  const prez = randuri.filter(r => r.prezent && r.tronson_cod)
  const docs = []
  for (const t of [...new Set(prez.filter(persoanaLucreazaCuFoc).map(r => r.tronson_cod))].sort(compareTronson)) docs.push({ tip: 'permis_foc', tronson_cod: t })
  const perechi = new Map(prez.map(r => [`${r.tronson_cod}|${r.echipa || ''}`, { tip: 'pv_instruire', tronson_cod: r.tronson_cod, echipa: r.echipa || null }]))
  docs.push(...[...perechi.values()].sort((a, b) => compareTronson(a.tronson_cod, b.tronson_cod) || String(a.echipa).localeCompare(String(b.echipa))))
  docs.push({ tip: 'utilaje' })
  return docs
}

// „Lot 1 - CONDUCTĂ … JUPA” → titlu scurt pentru antet; lot = cifra din nume
export function titluProiect(nume) {
  const f = String(nume || '').replace(/^\s*lot\s+\d+\s*[-–:]\s*/i, '').trim()
  return f.length > 90 ? f.slice(0, 87) + '…' : f
}
export const lotDinNume = nume => (/lot\s+(\d+)/i.exec(String(nume || '')) || [])[1] || ''

// contextul de randare (instruiriDocs.paginiZi) după ce numerele sunt rezervate (docsRezervate = răspunsul fn_instruiri_rezerva_numere)
export function contextZi({ proiect, setari, data, randuri, docsRezervate = [], utilaje = [], roluri = {}, semnaturi = {} }) {
  const sem = r => semnaturi[r.employee_id] || undefined   // data-URL al semnăturii ACTIVE (doar persoane prezente + confirmate)
  const prez = randuri.filter(r => r.prezent && r.tronson_cod)
  const numar = (tip, tronson, echipa) => (docsRezervate.find(d => d.tip === tip && (d.tronson_cod || '') === (tronson || '') && (d.echipa || '') === (echipa || '')) || {}).numar_text || ''
  const cod = setari?.cod_transgaz || ''
  const sef = roluri.sefSantier || '', mp = roluri.mp || ''
  const comun = { cod, data }
  const permise = [...new Set(prez.filter(persoanaLucreazaCuFoc).map(r => r.tronson_cod))].sort(compareTronson).map(t => ({
    ...comun, loc: t, numarText: numar('permis_foc', t, null), eliberatLa: roluri.supraveghetor || '', ajutatDe: roluri.ajutor || '', emitent: sef, sefSector: mp, supraveghetor: roluri.supraveghetor || '',
    controlMasuri: sef, isu: setari?.isu_text || '', executanti: prez.filter(r => r.tronson_cod === t && persoanaLucreazaCuFoc(r)).map(r => ({ nume: r.nume, semnatura: sem(r) })),
  }))
  const pv = [...new Map(prez.map(r => [`${r.tronson_cod}|${r.echipa || ''}`, r])).values()]
    .sort((a, b) => compareTronson(a.tronson_cod, b.tronson_cod) || String(a.echipa).localeCompare(String(b.echipa)))
    .map(r => {
      const os = String(r.tronson_cod).toUpperCase() === 'OS'
      return { ...comun, titluProiect: titluProiect(proiect?.nume), numarText: numar('pv_instruire', r.tronson_cod, r.echipa || null), lot: lotDinNume(proiect?.nume),
        tronson: os ? '-' : String(r.tronson_cod).replace(/^T/i, ''), os: os ? 'OS' : '-', echipa: r.echipa || '', instructor: sef,
        persoane: prez.filter(x => x.tronson_cod === r.tronson_cod && (x.echipa || '') === (r.echipa || '')).map(x => ({ nume: x.nume, functie: x.functie, semnatura: sem(x) })) }
    })
  return { permise, utilaje: { ...comun, titluProiect: titluProiect(proiect?.nume), responsabil: sef, utilaje }, pv }
}
export { numarText }
