// CtcPvlaRegistru.jsx — fila „📝 PVLA” din CTC (S4b, migrarea 20270205a; contractul: docs/ctc/S4_PVLA.md §2.4–§2.10, §9).
// Pe carte (= proiect): (1) seria PVLA (regula cărții, seria istorică „A”, pornirea de la ultimul număr de pe hârtie — CTC titular, o singură dată);
// (2) semnatarii externi ai cărții (diriginte / proiectant / ISC, pe volum și perioadă); (3) șabloanele DOCX (D12: CTC propune, RTE confirmă, MP aprobă);
// (4) pachetele zilei; (5) PV-urile: ciornă (antet + suduri într-un RPC) → verificare CTC (semnatarii și textul fixate, amprenta) → tipărire (documentul S0b +
// manifestul imuabil, afișat aici; fișierul DOCX = felia următoare). Fără migrare aplicată fila arată „încă neactiv” și nu scrie nimic. Acțiunile trec prin
// controlerul S4a FĂRĂ React (ctcPvlaControler.js) cu tabela de operații S4b (L05: o cheie pe intenție, formular înghețat după un rezultat necunoscut; L24).
// L23: tabelele keyset pe id, până la pagina goală. L18: neactivat ≠ fără drept ≠ eroare.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import { cheieNoua, creeazaRegistruIntentii, bucatiChei } from './ctcRegistru.js'
import { Chip, th, td, useCarti, AlegeCarte, useContSesiune } from './CtcWpsSudori.jsx'
import { ETICHETE_LANT, ETICHETE_OBIECT, ETICHETE_STARE_TEXT, CULOARE_STARE_TEXT, eticheta as etichetaS4a } from './ctcPvla.js'
import {
  PREFIX_PVLA_REG, MESAJ_NEACTIV_REG, optiuniRegistruPvlaValide, ETICHETE_STARE_PV, CULOARE_STARE_PV, ETICHETE_PARTICIPARE, ETICHETE_ROL_EXTERN, ETICHETE_STARE_PACHET,
  CULOARE_STARE_PACHET, ETICHETE_ORIGINE, eticheta, pasiEmitibili, formularCiornaDin, localizareNereprezentata, payloadCiorna, payloadVerifica, payloadTipareste, payloadAbandon, payloadPachetCreeaza,
  payloadPachetMembru, payloadPachetTipareste, payloadPachetAbandon, payloadSemnatarExtern, payloadSemnatarRetrage, payloadSeriePornire, payloadSablonPropune, pasiSablon,
  payloadSablonDecide, pregatestePvuri, stareaSeriei, sectorText, OPERATII_REG, argumenteOperatieReg, poateRetrimiteReg, jurnalNormalizatReg, mesajRefuzReg,
} from './ctcPvlaRegistru.js'
import { creeazaControlerPvla, lacatBrowser } from './ctcPvlaControler.js'

const sectiune = { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }
// o încărcare depășită (demontare / recitire nouă) se oprește între pagini (L24): eroarea „anulat” e înghițită de controler ca „depasit”
const ANULAT = 'citire anulată (încărcare depășită)'
const opresteDaca = (depasit) => { if (typeof depasit === 'function' && depasit()) throw new Error(ANULAT) }
// keyset pe id (helper-ul comun), până la pagina goală (L23); înaintea fiecărei pagini se verifică dacă încărcarea mai e cea curentă
const toate = (tabel, select, filtre = (q => q), depasit = null) => paginareKeyset((ultim, n) => {
  opresteDaca(depasit)
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage, PREFIX_PVLA_REG) } catch (_) { return null } }
const rpcReal = async (nume, args) => { const r = await supabase.rpc(nume, args); return { data: r.data, error: r.error, status: r.status } }
const contCurent = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null }

async function jurnalIntentii(chei, depasit = null) {
  const jurnal = []
  for (const buc of bucatiChei(chei, 50)) {
    opresteDaca(depasit)
    const j = await supabase.from('ctc_pvla_registru_intentii').select('cheie, operatie, rezultat, creat_la').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul intențiilor a întors altceva decât cheile cerute')
    jurnal.push(...jurnalNormalizatReg(j.data))
  }
  return jurnal
}
// listele + dreptul + rolurile contului pe carte (flag-uri calculate de server). L18: trei răspunsuri distincte — refuz EXPLICIT (false → 42501 / „doar citire”),
// răspuns NECONFORM (nu boolean / nu obiect cu flag-uri booleene → eroare vizibilă, acțiunile ascunse) și eroarea RPC (propagată); „gol” nu înseamnă nimic
const ROLURI_FLAGURI = ['proiect', 'scriere', 'ctc', 'rte', 'mp']
const roluriValide = (r) => r != null && typeof r === 'object' && !Array.isArray(r) && ROLURI_FLAGURI.every(k => typeof r[k] === 'boolean')
async function listeDreptRoluri(carteId) {
  const [opt, citire, scriere] = await Promise.all([supabase.rpc('fn_ctc_pvla_registru_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: false }), supabase.rpc('fn_ctc_drept', { p_scriere: true })])
  if (opt.error) throw opt.error
  if (!optiuniRegistruPvlaValide(opt.data)) throw new Error('listele registrului PVLA din baza de date nu au forma așteptată')
  if (citire.error) throw citire.error
  if (citire.data === false) { const e = new Error('fără drept de citire în CTC'); e.code = '42501'; throw e }
  if (citire.data !== true) throw new Error('dreptul de citire CTC a venit într-o formă neconformă (nu da / nu): nu se poate stabili')
  const roluri = await supabase.rpc('fn_ctc_pvla_rolurile_mele', { p_carte: carteId })
  if (roluri.error) throw roluri.error
  if (!roluriValide(roluri.data)) throw new Error('rolurile contului pe carte au venit într-o formă neconformă: acțiunile nu se pot stabili')
  const poateScrie = scriere.error ? null : scriere.data === true ? true : scriere.data === false ? false : null
  const dreptEroare = scriere.error ? scriere.error.message : poateScrie === null ? 'răspuns neconform (nu da / nu)' : null
  return { optiuni: opt.data, poateScrie, dreptEroare, roluri: roluri.data }
}

function NotaFaza({ faza }) {
  if (faza !== 'lamurire') return null
  return <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultat necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie — serverul nu o execută a doua oară) sau lăsa „de lămurit”.</div>
}
function Butoane({ faza, eroare, onClose, onTrimite, eticheta: et = 'Salvează', culoare: c = G.ctc }) {
  const nu = faza === 'trimitere' || (faza === 'editare' && !!eroare)
  return (
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 8 }}>
      {faza === 'editare' && eroare && <span style={{ fontSize: 12, color: G.red, flex: 1 }}>{eroare}</span>}
      <button onClick={onClose} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Renunță'}</button>
      <button onClick={onTrimite} disabled={nu} style={{ ...btn(c, true), opacity: nu ? 0.5 : 1 }}>{faza === 'trimitere' ? 'Se trimite…' : faza === 'lamurire' ? '↻ Retrimite identic' : et}</button>
    </div>
  )
}
function DeLamurit({ st, ctrl, poate }) {
  if (!st.deLamurit.length) return null
  return (
    <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
      {st.deLamurit.map(i => (
        <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
          <span>{OPERATII_REG[i.operatie]?.eticheta(i.payload) || i.operatie} · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}</span>
          {poate(i.operatie) && !i.abandonata && !i.terminala && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere">↻ Retrimite identic</button>}
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)}>✕ Renunță</button>}
        </div>
      ))}
    </div>
  )
}
const MotivCamp = ({ f, set, b, label = 'Motivul (obligatoriu, rămâne în istoric)' }) => <Camp label={label}><input value={f} disabled={b} onChange={e => set(e.target.value)} style={inputSt} /></Camp>

// ── modalele ──
function CiornaModal({ optiuni, carteId, pv, pasi, unitati, faza, onClose, onTrimite }) {
  const [f, setF] = useState(() => formularCiornaDin(pv, { unitati, pasi }))
  const b = faza !== 'editare'
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const r = payloadCiorna(f, { optiuni, carte: carteId, pv, pasi, unitati })
  const pas = pasi.find(p => p.cheie === f.pas)
  const locNereprezentata = localizareNereprezentata(pv?.localizare)
  return (
    <Modal titlu={pv ? `✎ Ciorna PV #${pv.id} (v${pv.versiune} → v${pv.versiune + 1})` : '＋ PV nou (ciornă)'} onClose={onClose} latime={860}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Conținutul actului: faza din catalog, unitatea, sectorul, datele, cantitățile, țeava, planșele, participarea proiectantului, sudurile. Textul fix (titlu / concluzii) se redă la verificare din textul aprobat al cărții; semnatarii se aleg din surse (decizii HR, rubrica CTC, semnatarii externi). Orice editare întoarce PV-ul în „ciornă”.</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Unitatea (tronsonul)"><select value={f.unitate_id} disabled={b || !!pv} onChange={set('unitate_id')} style={inputSt}>
          <option value="">— alege —</option>{unitati.map(u => <option key={u.id} value={u.id}>{u.cod} · {u.denumire}</option>)}</select></Camp>
        <Camp label="Faza (pasul din catalog)"><select value={f.pas} disabled={b} onChange={set('pas')} style={inputSt}>
          <option value="">— alege —</option>{pasi.map(p => <option key={p.cheie} value={p.cheie}>{etichetaS4a(ETICHETE_LANT, p.lant)} · {p.faza?.denumire || p.faza_cod} ({etichetaS4a(ETICHETE_OBIECT, p.obiect)})</option>)}</select></Camp>
        <Camp label="Data de început"><input type="date" value={f.data_inceput} disabled={b} onChange={set('data_inceput')} style={inputSt} /></Camp>
        <Camp label="Data de sfârșit (data PV-ului)"><input type="date" value={f.data_sfarsit} disabled={b} onChange={set('data_sfarsit')} style={inputSt} /></Camp>
        <Camp label="Sectoarele (km, un segment pe rând: 12+500 – 13+000)" hint={locNereprezentata ? `PV-ul are localizarea „${locNereprezentata.tip}” (nu sector pe km): rămâne neatinsă cât lăsați gol` : 'ordonate, fără suprapuneri; toate segmentele PV-ului'}>
          <textarea value={f.sectoare} disabled={b} onChange={set('sectoare')} rows={2} style={{ ...inputSt, resize: 'vertical', fontFamily: 'monospace' }} /></Camp>
        <Camp label="Lungimea L (m)" hint="cel mult 2 zecimale"><input value={f.L_m} disabled={b} onChange={set('L_m')} style={inputSt} /></Camp>
        <Camp label="Numărul de suduri (dacă faza îl cere)"><input value={f.N_suduri} disabled={b} onChange={set('N_suduri')} style={inputSt} /></Camp>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr 1fr 1fr', gap: 10 }}>
        <Camp label="Dn"><input value={f.dn} disabled={b} onChange={set('dn')} style={inputSt} /></Camp>
        <Camp label="De (mm)"><input value={f.de_mm} disabled={b} onChange={set('de_mm')} style={inputSt} /></Camp>
        <Camp label="Grosimi (mm, separate cu ;)"><input value={f.grosimi_mm} disabled={b} onChange={set('grosimi_mm')} style={inputSt} /></Camp>
        <Camp label="Marca oțelului"><input value={f.marca} disabled={b} onChange={set('marca')} style={inputSt} /></Camp>
        <Camp label="Dn tub de protecție" hint="doar la subtraversări cu tub"><input value={f.dn_tub} disabled={b} onChange={set('dn_tub')} style={inputSt} /></Camp>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Camp label="Planșele (una pe rând)"><textarea value={f.planse} disabled={b} onChange={set('planse')} rows={3} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
        <Camp label="Nr. proiectului"><input value={f.proiect_nr} disabled={b} onChange={set('proiect_nr')} style={inputSt} /></Camp>
        <Camp label="Proiectantul la fața locului"><select value={f.proiectant_participare} disabled={b} onChange={set('proiectant_participare')} style={inputSt}>
          {optiuni.participari.map(v => <option key={v} value={v}>{eticheta(ETICHETE_PARTICIPARE, v)}</option>)}</select></Camp>
      </div>
      <Camp label="Sudurile PV-ului (una pe rând: <id sudură> <identificator> [remediere])" hint={pas && !pas.obiect ? 'pasul ales nu are obiect: fără suduri' : 'id-ul din Izometrie al sudurii proiectului'}>
        <textarea value={f.suduri} disabled={b} onChange={set('suduri')} rows={3} style={{ ...inputSt, resize: 'vertical', fontFamily: 'monospace' }} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
        <Camp label="Observații"><input value={f.observatii} disabled={b} onChange={set('observatii')} style={inputSt} /></Camp>
        <Camp label="CTC-ul ales (id angajat)" hint="doar dacă rubrica are mai mulți titulari la data PV-ului"><input value={f.ctc_ales} disabled={b} onChange={set('ctc_ales')} style={inputSt} /></Camp>
      </div>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta={pv ? 'Salvează ciorna' : 'Creează ciorna'} />
    </Modal>
  )
}
function ConfirmModal({ titlu, text, faza, onClose, onTrimite, eticheta: et, culoare, cuMotiv = false, construieste }) {
  const [motiv, setMotiv] = useState('')
  const r = construieste(motiv)
  return (
    <Modal titlu={titlu} onClose={onClose} latime={620}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>{text}</div>
      <NotaFaza faza={faza} />
      {cuMotiv && <MotivCamp f={motiv} set={setMotiv} b={faza !== 'editare'} />}
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta={et} culoare={culoare} />
    </Modal>
  )
}
function PachetModal({ carteId, unitati, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ unitate_id: unitati[0] ? String(unitati[0].id) : '', data: '', localizare: '' })
  const b = faza !== 'editare'
  const r = payloadPachetCreeaza(f, carteId, unitati)
  return (
    <Modal titlu="📦 Pachetul zilei (PV-urile unei zile, tipărite împreună)" onClose={onClose} latime={640}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>PV-urile pachetului primesc numere consecutive în ordinea fazelor; la tipărire toate trebuie să fie verificate de CTC.</div>
      <NotaFaza faza={faza} />
      <Camp label="Unitatea"><select value={f.unitate_id} disabled={b} onChange={e => setF(x => ({ ...x, unitate_id: e.target.value }))} style={inputSt}>{unitati.map(u => <option key={u.id} value={u.id}>{u.cod} · {u.denumire}</option>)}</select></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
        <Camp label="Data"><input type="date" value={f.data} disabled={b} onChange={e => setF(x => ({ ...x, data: e.target.value }))} style={inputSt} /></Camp>
        <Camp label="Localizarea (opțional)"><input value={f.localizare} disabled={b} onChange={e => setF(x => ({ ...x, localizare: e.target.value }))} style={inputSt} /></Camp>
      </div>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Deschide pachetul" />
    </Modal>
  )
}
function PachetMembruModal({ pv, pachete, faza, onClose, onTrimite }) {
  const deschise = pachete.filter(k => k.stare === 'deschis' && String(k.unitate_id) === String(pv.unitate_id))
  const [k, setK] = useState(pv.pachet_id ? '' : (deschise[0] ? String(deschise[0].id) : ''))
  const ales = deschise.find(x => String(x.id) === k) || null
  const r = payloadPachetMembru(pv, ales)
  return (
    <Modal titlu={`📦 PV #${pv.id} ${pv.pachet_id ? '— scoate din pachetul #' + pv.pachet_id : '— pune într-un pachet'}`} onClose={onClose} latime={560}>
      <NotaFaza faza={faza} />
      <Camp label="Pachetul deschis (aceeași unitate)"><select value={k} disabled={faza !== 'editare'} onChange={e => setK(e.target.value)} style={inputSt}>
        <option value="">— fără pachet —</option>{deschise.map(x => <option key={x.id} value={x.id}>#{x.id} · {fmtData(x.data)}{x.localizare ? ' · ' + x.localizare : ''}</option>)}</select></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta={ales ? 'Pune în pachet' : 'Scoate din pachet'} />
    </Modal>
  )
}
function SemnatarModal({ optiuni, carteId, volume, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ rol: 'diriginte', volum: volume[0] || '', nume: '', de_la: '', pana_la: '', motiv: '' })
  const b = faza !== 'editare'
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const r = payloadSemnatarExtern(f, carteId, optiuni, volume)
  return (
    <Modal titlu="✍️ Semnatar extern al cărții" onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Dirigintele, proiectantul și ISC nu au decizii HR: numele din subsolul PVLA vin de aici, pe volum și perioadă (contractul de supervizare / proiectare). Numele = „NUME PRENUME”.</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Rolul"><select value={f.rol} disabled={b} onChange={set('rol')} style={inputSt}>{optiuni.roluri_externe.map(v => <option key={v} value={v}>{eticheta(ETICHETE_ROL_EXTERN, v)}</option>)}</select></Camp>
        <Camp label="Volumul"><select value={f.volum} disabled={b} onChange={set('volum')} style={inputSt}>{volume.map(v => <option key={v} value={v}>{v}</option>)}</select></Camp>
      </div>
      <Camp label="Numele (NUME PRENUME)"><input value={f.nume} disabled={b} onChange={set('nume')} style={inputSt} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="De la"><input type="date" value={f.de_la} disabled={b} onChange={set('de_la')} style={inputSt} /></Camp>
        <Camp label="Până la (opțional)"><input type="date" value={f.pana_la} disabled={b} onChange={set('pana_la')} style={inputSt} /></Camp>
      </div>
      <MotivCamp f={f.motiv} set={v => setF(x => ({ ...x, motiv: v }))} b={b} label="Sursa / motivul (ex. contractul de supervizare)" />
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Adaugă" />
    </Modal>
  )
}
function SerieModal({ optiuni, carteId, istorice, faza, onClose, onTrimite }) {
  const forme = Object.keys(optiuni.forme_canonice)
  const [f, setF] = useState({ serie_istorica: istorice[0] ? String(istorice[0].id) : '', ultimul_numar: '', forma_canonica: forme[0] || '', motiv: '' })
  const b = faza !== 'editare'
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const r = payloadSeriePornire(f, carteId, optiuni, istorice)
  return (
    <Modal titlu="🔢 Pornirea seriei PVLA de la ultimul număr de pe hârtie" onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Decizia owner-ului (1A): PV-urile noi continuă seria „A” de pe hârtie. CTC-ul titular dă ultimul număr tipărit pe hârtie, o singură dată; serverul refuză un număr sub ultimul act istoric înregistrat, iar actele istorice importate ulterior nu pot sări peste el.</div>
      <NotaFaza faza={faza} />
      <Camp label="Seria istorică confirmată (fila Registru)"><select value={f.serie_istorica} disabled={b} onChange={set('serie_istorica')} style={inputSt}>
        {istorice.map(s => <option key={s.id} value={s.id}>{s.eticheta} · {s.volum} · {s.descriere}</option>)}</select></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Ultimul număr de pe hârtie" hint="ex. 720 (fără sufix)"><input value={f.ultimul_numar} disabled={b} onChange={set('ultimul_numar')} style={inputSt} /></Camp>
        <Camp label="Forma numerelor de pe hârtie"><select value={f.forma_canonica} disabled={b} onChange={set('forma_canonica')} style={inputSt}>{forme.map(v => <option key={v} value={v}>{v} („123{optiuni.forme_canonice[v]}”)</option>)}</select></Camp>
      </div>
      <MotivCamp f={f.motiv} set={v => setF(x => ({ ...x, motiv: v }))} b={b} label="Sursa (ex. ultimul PV din dosarul la SL)" />
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Pornește seria" />
    </Modal>
  )
}
function SablonModal({ optiuni, carteId, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ fisier: '', sha256: '', cu_proiectant: false, motiv: '' })
  const b = faza !== 'editare'
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const r = payloadSablonPropune(f, carteId, optiuni)
  return (
    <Modal titlu="📄 Șablon DOCX propus (D12)" onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Fișierul se încarcă în ctc-documente la calea sabloane/pvla/{carteId}/… (nesuprascris); aici se înregistrează numele și sha256-ul lui. Două variante: cu 4 roluri și cu proiectantul (5 roluri). Propune CTC, confirmă RTE, aprobă MP.</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
        <Camp label="Numele fișierului (.docx)"><input value={f.fisier} disabled={b} onChange={set('fisier')} style={inputSt} /></Camp>
        <Camp label="sha256 al fișierului"><input value={f.sha256} disabled={b} onChange={set('sha256')} style={{ ...inputSt, fontFamily: 'monospace' }} /></Camp>
      </div>
      <label style={{ fontSize: 12.5, display: 'block', margin: '4px 0 10px' }}><input type="checkbox" checked={f.cu_proiectant} disabled={b} onChange={e => setF(x => ({ ...x, cu_proiectant: e.target.checked }))} /> varianta cu proiectantul (5 roluri)</label>
      <MotivCamp f={f.motiv} set={v => setF(x => ({ ...x, motiv: v }))} b={b} />
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Propune" />
    </Modal>
  )
}
function SablonDecideModal({ sablon, roluri, optiuni, faza, onClose, onTrimite }) {
  const pasi = pasiSablon(sablon, roluri, optiuni)
  const [pas, setPas] = useState(pasi[0] || '')
  const [motiv, setMotiv] = useState('')
  const r = pas ? payloadSablonDecide(sablon, pas, motiv, optiuni) : { eroare: 'Contul nu are un pas de decizie pe acest șablon.' }
  const ET = { confirma_rte: '✓ Confirm ca RTE', aproba: '✓ Aprob (MP)', respinge: '✕ Resping' }
  return (
    <Modal titlu={`⚖️ Decizie pe șablonul v${sablon.versiune} (${etichetaS4a(ETICHETE_STARE_TEXT, sablon.stare)})`} onClose={onClose} latime={640}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>{sablon.cale} · sha256 {String(sablon.sha256).slice(0, 16)}… · {sablon.cu_proiectant ? 'cu proiectant' : 'fără proiectant'} · motiv: {sablon.motiv}</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>{pasi.map(p => <button key={p} onClick={() => setPas(p)} disabled={faza !== 'editare'} style={btn(p === 'respinge' ? G.red : G.green, pas === p)}>{ET[p]}</button>)}</div>
      {pas === 'respinge' && <MotivCamp f={motiv} set={setMotiv} b={faza !== 'editare'} label="Motivul respingerii (obligatoriu)" />}
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta={ET[pas] || 'Trimite'} culoare={pas === 'respinge' ? G.red : G.green} />
    </Modal>
  )
}
function ManifestModal({ pv, onClose }) {
  const m = pv.manifest || {}
  const campuri = m.campuri || {}, semn = m.semnatari || {}
  const text = (c) => (!c ? '—' : c.forma === 'valoare' ? c.text : c.forma === 'text_act' ? `${c.text} (din act)` : '(necompletat în formular)')
  return (
    <Modal titlu={`📄 PV nr. ${m.numar_afisat || '—'} — manifestul tipăririi (imuabil)`} onClose={onClose} latime={760}>
      <div style={{ fontSize: 12.5, lineHeight: 1.6 }}>
        {Object.keys(campuri).map(k => <div key={k}><b>{k}:</b> {text(campuri[k])}</div>)}
        <div style={{ marginTop: 8, color: G.muted }}>Semnatari: {Object.keys(semn).map(r => `${r}: ${semn[r]?.nume ?? ''} ${semn[r]?.prenume ?? ''}${semn[r]?.participare ? ' (' + eticheta(ETICHETE_PARTICIPARE, semn[r].participare) + ')' : ''}`).join(' · ')}</div>
        <div style={{ marginTop: 8, color: G.muted }}>documentul #{m.document_id} v{m.versiune} · șablonul #{m.sablon_id} {m.cu_proiectant ? '(cu proiectant)' : ''} · amprenta {String(m.amprenta || '').slice(0, 12)}… · fișierul DOCX se generează din acest manifest (felia următoare).</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button onClick={onClose} style={btn(G.muted)}>Închide</button></div>
    </Modal>
  )
}

// controlerul cărții: creat o dată pe (carte, cont); demontat la ieșire
function useControler({ carteId, cont, citeste, showToast }) {
  const [s, setS] = useState(null)
  const ref = useRef(null)
  if (!ref.current) ref.current = creeazaControlerPvla({ domeniu: carteId, cont, registru: registruLocal(), rpc: rpcReal, citeste, cheieNoua, contCurent, blocheaza: lacatBrowser,
    peToast: (m, t) => showToast(m, t), peSchimbare: setS, operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: MESAJ_NEACTIV_REG })
  const ctrl = ref.current
  useEffect(() => { ctrl.incarca(); return () => ctrl.demonteaza() }, [ctrl])
  return { ctrl, st: s || ctrl.stare() }
}

function RegistruCarte({ cont, showToast, carte }) {
  const citeste = async (_domeniu, chei, { depasit = null } = {}) => {
    const baza = await listeDreptRoluri(carte.id)
    opresteDaca(depasit)
    const cfg = await toate('ctc_carte_configuratii', 'id, versiune, stare, profil_versiune_id, volume', q => q.eq('carte_id', carte.id).eq('stare', 'activa'), depasit)
    const pv = cfg[0]?.profil_versiune_id ?? null
    const [faze, lanturi, unitati, pvuri, suduri, pachete, externi, sabloane, reguli, serii, continuari] = await Promise.all([
      pv == null ? [] : toate('ctc_pvla_faze', '*', q => q.eq('profil_versiune_id', pv), depasit),
      pv == null ? [] : toate('ctc_pvla_lanturi', '*', q => q.eq('profil_versiune_id', pv), depasit),
      toate('ctc_carte_unitati', 'id, carte_id, cod, denumire, volum, localizare, km_start_m, km_end_m, stare, ordine', q => q.eq('carte_id', carte.id).eq('stare', 'activa'), depasit),
      toate('ctc_pvla', '*', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_pvla_suduri', 'id, pvla_id, sudura_id, remediere, obiect, identificator', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_pvla_pachete', '*', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_carte_semnatari_externi', '*', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_pvla_sabloane', '*', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_pvla_reguli', '*', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_registru_serii', 'id, carte_id, volum, cheie, istorica, eticheta, descriere, ultimul_numar', q => q.eq('carte_id', carte.id), depasit),
      toate('ctc_registru_serii_continuare', '*', q => q.eq('carte_id', carte.id), depasit),
    ])
    return { ...baza, areConfiguratie: pv != null, volume: Array.isArray(cfg[0]?.volume) ? cfg[0].volume : [...new Set(unitati.map(u => u.volum))],
      faze, lanturi, unitati, pvuri, suduri, pachete, externi, sabloane, reguli, serii, continuari, jurnal: await jurnalIntentii(chei, depasit) }
  }
  const { ctrl, st } = useControler({ carteId: carte.id, cont, citeste, showToast })
  const [manifest, setManifest] = useState(null)
  const [cuInchise, setCuInchise] = useState(false)
  const d = st.date
  const pasi = useMemo(() => (d ? pasiEmitibili({ lanturi: d.lanturi, faze: d.faze }) : []), [d])
  const pvuri = useMemo(() => (d ? pregatestePvuri({ pvuri: d.pvuri, suduri: d.suduri, unitati: d.unitati, faze: d.faze }) : []), [d])
  const serie = useMemo(() => (d ? stareaSeriei({ reguli: d.reguli, serii: d.serii, continuari: d.continuari }) : null), [d])
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă registrul PVLA al cărții…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>📝 {st.mesaj}</section>
  const o = d.optiuni, ro = d.roluri || {}
  // L18 (fail-closed): după o recitire eșuată / neconformă (st.avertisment) drepturile și rolurile citite anterior nu mai sunt de încredere → acțiunile se ascund
  const poateScrie = d.poateScrie === true && !!cont && d.areConfiguratie && ro.proiect === true && !st.avertisment
  const eCtc = poateScrie && ro.ctc === true
  const m = st.modal
  const ocupat = st.ocupat || !!m
  const pachete = d.pachete.slice().sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.id - a.id)
  const deschise = pachete.filter(k => k.stare === 'deschis')
  const externiActivi = d.externi.filter(e => e.stare === 'activa')
  const sabloaneVizibile = d.sabloane.slice().sort((a, b) => b.id - a.id).filter(s => cuInchise || ['propus', 'aprobat_ctc_rte', 'aprobat'].includes(s.stare))
  const vizibile = pvuri.filter(p => cuInchise || p.stare !== 'abandonata')
  const trimite = (p) => ctrl.trimite(p)
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h4 style={{ margin: 0 }}>📝 Registrul PVLA al cărții</h4>
          <Chip text={`${pvuri.filter(p => p.stare === 'tiparita').length} tipărite`} c="green" /><Chip text={`${pvuri.filter(p => p.stare !== 'tiparita' && p.stare !== 'abandonata').length} în lucru`} c="yellow" />
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 12, color: G.muted }}>rolurile tale:</span>
          <Chip text="CTC (verifică)" c={ro.ctc ? 'green' : 'muted'} /><Chip text="RTE" c={ro.rte ? 'green' : 'muted'} /><Chip text="MP" c={ro.mp ? 'green' : 'muted'} />
          <label style={{ fontSize: 12, color: G.muted }}><input type="checkbox" checked={cuInchise} onChange={e => setCuInchise(e.target.checked)} /> și cele abandonate / înlocuite</label>
          <button onClick={ctrl.incarca} disabled={st.ocupat} style={btnMic(G.muted)}>↻ Recitește</button>
        </div>
        {d.poateScrie === false && <div style={{ fontSize: 12, color: G.muted, marginTop: 8 }}>Contul are doar citire în CTC: acțiunile de scriere sunt ascunse.</div>}
        {d.poateScrie === null && <div style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>Dreptul de scriere nu s-a putut verifica ({d.dreptEroare}): acțiunile sunt ascunse până la recitire.</div>}
        {!d.areConfiguratie && <div style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>Cartea nu are încă o configurație activă (fila „Schelet carte”): fără ea nu se emit PV-uri.</div>}
        {st.avertisment && <div style={{ fontSize: 12, color: G.red, marginTop: 8 }}>⚠ {st.avertisment}</div>}
        <div style={{ marginTop: 10 }}><DeLamurit st={st} ctrl={ctrl} poate={(op) => !st.avertisment && poateRetrimiteReg(op, { poateScrie, roluri: ro, cont })} /></div>
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h4 style={{ margin: 0 }}>🔢 Seria PVLA</h4>
          <span style={{ fontSize: 12.5, color: serie.pornire || (serie.regula && !serie.continua) ? G.text : G.yellow, flex: 1 }}>{serie.explicatie}</span>
          {eCtc && serie.poatePorni && <button onClick={() => ctrl.deschide('serie_pornire', null)} disabled={ocupat} style={btn(G.ctc, true)}>🔢 Pornește seria de la ultimul număr</button>}
        </div>
        {serie.pornire && <div style={{ fontSize: 12, color: G.muted, marginTop: 6 }}>pornită {fmtData(serie.pornire.creat_la)} · forma {serie.pornire.forma_canonica} · motiv: {serie.pornire.motiv}</div>}
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>✍️ Semnatarii externi ai cărții</h4><Chip text={`${externiActivi.length} activi`} c="muted" />
          <div style={{ flex: 1 }} />
          {poateScrie && <button onClick={() => ctrl.deschide('semnatar_extern_adauga', null)} disabled={ocupat} style={btn(G.ctc)}>+ Semnatar extern</button>}
        </div>
        {!externiActivi.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun semnatar extern: PV-urile pe conductă cer dirigintele (§2.8); fără el verificarea refuză.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Rolul', 'Volumul', 'Numele', 'Perioada', 'Sursa / motivul', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{externiActivi.map(e => (
              <tr key={e.id}>
                <td style={td}>{eticheta(ETICHETE_ROL_EXTERN, e.rol)}</td><td style={td}>{e.volum}</td><td style={td}><b>{e.nume}</b></td>
                <td style={td}>{fmtData(e.de_la)} – {e.pana_la ? fmtData(e.pana_la) : 'prezent'}</td><td style={{ ...td, color: G.muted }}>{e.motiv}</td>
                <td style={td}>{poateScrie && <button onClick={() => ctrl.deschide('semnatar_extern_retrage', e)} disabled={ocupat} style={btnMic(G.red)} title="Retrage (cu motiv)">✕ Retrage</button>}</td>
              </tr>))}</tbody>
          </table>)}
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>📄 Șabloanele DOCX (D12)</h4>
          <div style={{ flex: 1 }} />
          {eCtc && <button onClick={() => ctrl.deschide('sablon_propune', null)} disabled={ocupat} style={btn(G.ctc)}>+ Propune șablon</button>}
        </div>
        {!sabloaneVizibile.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun șablon: verificarea unui PV cere șablonul aprobat (varianta cu / fără proiectant).</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Versiunea', 'Varianta', 'Fișierul', 'Starea', 'Motivul', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{sabloaneVizibile.map(s => {
              const pasiD = pasiSablon(s, ro, o)
              return (
                <tr key={s.id}>
                  <td style={td}>v{s.versiune}</td><td style={td}>{s.cu_proiectant ? 'cu proiectant (5 roluri)' : 'fără proiectant (4 roluri)'}</td>
                  <td style={td}>{s.cale}<div style={{ fontSize: 11, color: G.muted, fontFamily: 'monospace' }}>{String(s.sha256).slice(0, 16)}…</div></td>
                  <td style={td}><Chip text={etichetaS4a(ETICHETE_STARE_TEXT, s.stare)} c={CULOARE_STARE_TEXT[s.stare] || 'muted'} /></td>
                  <td style={{ ...td, color: G.muted }}>{s.motiv}{s.motiv_respingere ? ` · respins: ${s.motiv_respingere}` : ''}</td>
                  <td style={td}>{pasiD.length > 0 && cont && !st.avertisment && <button onClick={() => ctrl.deschide('sablon_decide', s)} disabled={ocupat} style={btnMic(G.green)}>⚖️ Decide</button>}</td>
                </tr>)
            })}</tbody>
          </table>)}
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>📦 Pachetele zilei</h4><Chip text={`${deschise.length} deschise`} c={deschise.length ? 'yellow' : 'muted'} />
          <div style={{ flex: 1 }} />
          {poateScrie && d.unitati.length > 0 && <button onClick={() => ctrl.deschide('pachet_creeaza', null)} disabled={ocupat} style={btn(G.ctc)}>+ Pachet</button>}
        </div>
        {!pachete.filter(k => cuInchise || k.stare === 'deschis').length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun pachet deschis. Un pachet = PV-urile unei zile pe o unitate, tipărite împreună cu numere consecutive.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['#', 'Data', 'Unitatea', 'Localizarea', 'PV-uri', 'Starea', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{pachete.filter(k => cuInchise || k.stare === 'deschis').map(k => {
              const membri = pvuri.filter(p => p.pachet_id === k.id)
              const gata = membri.length > 0 && membri.every(p => p.stare === 'verificata')
              return (
                <tr key={k.id}>
                  <td style={td}>#{k.id}</td><td style={td}>{fmtData(k.data)}</td><td style={td}>{d.unitati.find(u => u.id === k.unitate_id)?.cod || k.unitate_id}</td><td style={td}>{k.localizare || '—'}</td>
                  <td style={td}>{membri.length ? membri.map(p => `#${p.id} ${p.faza?.denumire || p.faza_cod} (${eticheta(ETICHETE_STARE_PV, p.stare)})`).join('; ') : '—'}</td>
                  <td style={td}><Chip text={eticheta(ETICHETE_STARE_PACHET, k.stare)} c={CULOARE_STARE_PACHET[k.stare] || 'muted'} /></td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    {k.stare === 'deschis' && poateScrie && <button onClick={() => ctrl.deschide('pachet_tipareste', k)} disabled={ocupat || !gata} title={gata ? 'Tipărește toate PV-urile pachetului' : 'toate PV-urile trebuie verificate de CTC'} style={{ ...btnMic(G.green), opacity: gata ? 1 : 0.5 }}>🖨 Tipărește</button>}
                    {k.stare === 'deschis' && poateScrie && <button onClick={() => ctrl.deschide('pachet_abandoneaza', k)} disabled={ocupat} style={{ ...btnMic(G.red), marginLeft: 4 }}>✕</button>}
                  </td>
                </tr>)
            })}</tbody>
          </table>)}
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>📋 PV-urile cărții</h4>
          <div style={{ flex: 1 }} />
          {poateScrie && pasi.length > 0 && d.unitati.length > 0 && <button onClick={() => ctrl.deschide('ciorna_salveaza', null)} disabled={ocupat} style={btn(G.ctc, true)}>＋ PV nou</button>}
        </div>
        {!vizibile.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun PV. {pasi.length ? 'Un PV nou pornește ca ciornă: faza din catalog, unitatea, sectorul, datele, sudurile.' : 'Catalogul fazelor lipsește (configurația cărții).'}</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Nr.', 'Faza', 'Unitatea · sectorul', 'Data', 'Suduri', 'Starea', 'Pachet', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{vizibile.map(p => {
                const editabil = poateScrie && (p.stare === 'ciorna' || p.stare === 'verificata') && !p.corecteaza_document_id
                return (
                  <tr key={p.id}>
                    <td style={td}><b>{p.numar_afisat}</b><div style={{ fontSize: 11, color: G.muted }}>#{p.id} · {eticheta(ETICHETE_ORIGINE, p.origine)}{p.corecteaza_document_id ? ` · corectura doc. #${p.corecteaza_document_id}` : ''}</div></td>
                    <td style={td}>{p.faza?.denumire || p.faza_cod}<div style={{ fontSize: 11, color: G.muted }}>{etichetaS4a(ETICHETE_LANT, p.lant)} · {etichetaS4a(ETICHETE_OBIECT, p.obiect)}</div></td>
                    <td style={td}>{p.unitate?.cod || p.unitate_id}<div style={{ fontSize: 11, color: G.muted }}>{sectorText(p.localizare)}{p.cantitati?.L_m != null ? ` · L = ${String(p.cantitati.L_m).replace('.', ',')} m` : ''}</div></td>
                    <td style={td}>{fmtData(p.data_sfarsit)}{p.data_inceput && p.data_inceput !== p.data_sfarsit ? <div style={{ fontSize: 11, color: G.muted }}>din {fmtData(p.data_inceput)}</div> : null}</td>
                    <td style={td}>{p.suduri.length ? p.suduri.map(s => s.identificator + (s.remediere ? `/R${s.remediere}` : '')).join(', ') : '—'}</td>
                    <td style={td}><Chip text={eticheta(ETICHETE_STARE_PV, p.stare)} c={CULOARE_STARE_PV[p.stare] || 'muted'} />{p.stare === 'verificata' && <div style={{ fontSize: 11, color: G.muted }}>verificat {fmtData(p.verificat_la)}</div>}{p.stare === 'abandonata' && p.motiv ? <div style={{ fontSize: 11, color: G.muted }}>{p.motiv}</div> : null}</td>
                    <td style={td}>{p.pachet_id ? `#${p.pachet_id}` : '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {p.stare === 'tiparita' && <button onClick={() => setManifest(p)} style={btnMic(G.muted)} title="Manifestul tipăririi">📄</button>}
                      {editabil && <button onClick={() => ctrl.deschide('ciorna_salveaza', p)} disabled={ocupat} style={{ ...btnMic(G.ctc), marginLeft: 4 }} title="Editează ciorna (revine în „ciornă”)">✎</button>}
                      {eCtc && p.stare === 'ciorna' && <button onClick={() => ctrl.deschide('verifica', p)} disabled={ocupat} style={{ ...btnMic(G.green), marginLeft: 4 }} title="Verifică (CTC titular): fixează semnatarii, textul, șablonul">✓ Verifică</button>}
                      {poateScrie && p.stare === 'verificata' && !p.pachet_id && <button onClick={() => ctrl.deschide('tipareste', p)} disabled={ocupat} style={{ ...btnMic(G.green), marginLeft: 4 }} title="Tipărește: documentul în registru + manifestul">🖨</button>}
                      {editabil && !p.corecteaza_document_id && (deschise.some(k => String(k.unitate_id) === String(p.unitate_id)) || p.pachet_id) && <button onClick={() => ctrl.deschide('pachet_membru', p)} disabled={ocupat} style={{ ...btnMic(G.ctc), marginLeft: 4 }} title="Pachetul zilei">📦</button>}
                      {editabil && <button onClick={() => ctrl.deschide('ciorna_abandoneaza', p)} disabled={ocupat} style={{ ...btnMic(G.red), marginLeft: 4 }} title="Abandonează ciorna (cu motiv)">✕</button>}
                    </td>
                  </tr>)
              })}</tbody>
            </table>
          </div>)}
      </section>

      {m?.tip === 'ciorna_salveaza' && <CiornaModal key={m.sesiune} optiuni={o} carteId={carte.id} pv={m.context} pasi={pasi} unitati={d.unitati} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'verifica' && <ConfirmModal key={m.sesiune} titlu={`✓ Verificarea PV #${m.context.id} (CTC)`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Verific (CTC)" culoare={G.green}
        text="Verificarea fixează textul aprobat al cărții, regulile, șablonul aprobat, unitatea și semnatarii (titularii la data PV-ului: CTC, șef de șantier, RTE, dirigintele extern; proiectantul dacă a participat) și calculează amprenta. Orice schimbare ulterioară a surselor refuză tipărirea (reverifică)." construieste={() => payloadVerifica(m.context)} />}
      {m?.tip === 'tipareste' && <ConfirmModal key={m.sesiune} titlu={`🖨 Tipărirea PV #${m.context.id}`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Tipărește" culoare={G.green}
        text="Tipărirea emite documentul în registrul cărții (numărul din seria PVLA), îngheață conținutul și scrie manifestul (câmpurile redate + semnatarii). Fișierul DOCX se generează din manifest în felia următoare." construieste={() => payloadTipareste(m.context)} />}
      {m?.tip === 'ciorna_abandoneaza' && <ConfirmModal key={m.sesiune} titlu={`✕ Abandonul PV #${m.context.id}`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Abandonează" culoare={G.red} cuMotiv
        text="Ciorna nu se șterge: rămâne în istoric ca abandonată, iese din pachet." construieste={(motiv) => payloadAbandon(m.context, motiv, o)} />}
      {m?.tip === 'pachet_creeaza' && <PachetModal key={m.sesiune} carteId={carte.id} unitati={d.unitati} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'pachet_membru' && <PachetMembruModal key={m.sesiune} pv={m.context} pachete={d.pachete} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'pachet_tipareste' && <ConfirmModal key={m.sesiune} titlu={`🖨 Tipărirea pachetului #${m.context.id}`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Tipărește pachetul" culoare={G.green}
        text="Toate PV-urile pachetului (verificate de CTC) primesc numere consecutive în ordinea fazelor, într-o singură tranzacție; manifestul pachetului rămâne imuabil." construieste={() => payloadPachetTipareste(m.context)} />}
      {m?.tip === 'pachet_abandoneaza' && <ConfirmModal key={m.sesiune} titlu={`✕ Abandonul pachetului #${m.context.id}`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Abandonează" culoare={G.red} cuMotiv
        text="PV-urile pachetului rămân ciorne libere." construieste={(motiv) => payloadPachetAbandon(m.context, motiv, o)} />}
      {m?.tip === 'semnatar_extern_adauga' && <SemnatarModal key={m.sesiune} optiuni={o} carteId={carte.id} volume={d.volume} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'semnatar_extern_retrage' && <ConfirmModal key={m.sesiune} titlu={`✕ Retragerea semnatarului ${m.context.nume}`} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} eticheta="Retrage" culoare={G.red} cuMotiv
        text="Semnatarul rămâne în istoric (retras); PV-urile deja verificate păstrează fotografia semnatarilor." construieste={(motiv) => payloadSemnatarRetrage(m.context, motiv, o)} />}
      {m?.tip === 'serie_pornire' && <SerieModal key={m.sesiune} optiuni={o} carteId={carte.id} istorice={serie.istorice} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'sablon_propune' && <SablonModal key={m.sesiune} optiuni={o} carteId={carte.id} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {m?.tip === 'sablon_decide' && <SablonDecideModal key={m.sesiune} sablon={m.context} roluri={ro} optiuni={o} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={trimite} />}
      {manifest && <ManifestModal pv={manifest} onClose={() => setManifest(null)} />}
    </div>
  )
}

function Registru({ cont, showToast }) {
  const carti = useCarti(cont)
  const [carteId, setCarteId] = useState(null)
  const carte = carti.carti.find(c => c.id === carteId) || null
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <AlegeCarte carti={carti.carti} valoare={carteId} onChange={setCarteId} />
        {carti.stare === 'eroare' && <span style={{ fontSize: 12, color: G.red }}>Cărțile nu s-au putut citi: {carti.mesaj}</span>}
      </div>
      {carte ? <RegistruCarte key={`${cont || '-'}:${carte.id}`} cont={cont} showToast={showToast} carte={carte} />
        : <div style={{ fontSize: 12.5, color: G.muted }}>{carti.stare === 'incarc' ? 'Se încarcă cărțile…' : 'Alege cartea tehnică a proiectului.'}</div>}
    </div>
  )
}

export default function CtcPvlaRegistru() {
  const { showToast, ToastEl } = useToast()
  const cont = useContSesiune()
  return (
    <div style={{ padding: '18px 28px' }}>
      {cont === undefined ? <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
        : <Registru key={cont || '-'} cont={cont} showToast={showToast} />}
      {ToastEl}
    </div>
  )
}
