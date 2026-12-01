// CtcRegistru.jsx — fila „🔢 Registru” din CTC → „🧱 Schelet carte” (S0b, migrarea 20270123a; contractul: docs/ctc/S0_SCHELET_CARTE.md §3).
// Lista documentelor registrului pe carte (volum / tip / stare / text), cu istoricul versiunilor și al anulărilor (D13), bifele pe rol (D14),
// coliziunile istorice (§5.10); emiterea manuală a unui număr și anularea cu motiv DOAR pentru editor / admin CTC (fn_ctc_drept(true); serverul
// verifică oricum). Bifele, scanul și semnarea din ecran vin cu S4 (aici doar se văd).
// Fără migrare aplicată fila arată „registrul nu e încă activ” și nu scrie nimic (42P01 / PGRST202 / PGRST205).
// Starea și acțiunile stau în controlerul FĂRĂ React ctcRegistruControler.js (testat: L05 — o cheie pe intenție, formular înghețat după un rezultat
// necunoscut, urma păstrată la „Renunță”; L24 — sesiunea formularului, o acțiune în zbor, demontarea); componenta doar redă fotografia.
// L23: listele keyset pe id; jurnalul intențiilor citit pe bucăți de chei.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData } from './ctcUi.jsx'
import { eticheta, ETICHETE_TIPURI_DOC } from './ctcSchelet.js'
import {
  optiuniRegistruValide, politicaTip, pozitiiEmitibile, numarAfisat, etichetaSerie, grupeazaRegistru, filtreazaGrupe, rezumatRegistru,
  cheieNoua, creeazaRegistruIntentii, bucatiChei, valideazaEmitere, valideazaMotiv, etichetaStare, etichetaRol, CULOARE_STARE_DOC, ETICHETE_POLITICA,
} from './ctcRegistru.js'
import { creeazaControlerRegistru, lacatBrowser } from './ctcRegistruControler.js'

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '6px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }
const culoare = (c) => ({ green: G.green, red: G.red, yellow: G.yellow, orange: G.orange }[c] || G.muted)
const Chip = ({ text, c, title }) => <span title={title} style={{ background: culoare(c) + '22', color: culoare(c), border: `1px solid ${culoare(c)}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{text}</span>

const toate = (tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage) } catch (_) { return null } }

// citirea completă a filei: listele, dreptul (citire + scriere), documentele, bifele, jurnalul intențiilor locale (pe bucăți de chei)
async function incarcaRegistru(carteId, cheiLocale) {
  const [opt, citire, scriere] = await Promise.all([
    supabase.rpc('fn_ctc_registru_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: false }), supabase.rpc('fn_ctc_drept', { p_scriere: true }),
  ])
  if (opt.error) throw opt.error
  if (!optiuniRegistruValide(opt.data)) throw new Error('listele registrului din baza de date nu au forma așteptată')
  if (citire.error) throw citire.error
  // RLS ar întoarce 0 rânduri fără drept: lipsa dreptului de citire se spune explicit (L18), nu „registru gol”
  if (citire.data !== true) { const e = new Error('fără drept de citire în CTC'); e.code = '42501'; throw e }
  const [documente, semnaturi] = await Promise.all([
    toate('v_ctc_registru', '*', q => q.eq('carte_id', carteId)),
    toate('ctc_registru_semnaturi', '*', q => q.eq('carte_id', carteId)),
  ])
  const jurnal = []
  for (const buc of bucatiChei(cheiLocale, 50)) {
    const j = await supabase.from('ctc_registru_intentii').select('cheie, operatie, rezultat_id, creat_la').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul intențiilor a întors altceva decât cheile cerute')
    jurnal.push(...(j.data || []))
  }
  // dreptul de scriere: o eroare la verificare NU e „fără drept” (L18): butoanele rămân ascunse și se spune de ce
  return { optiuni: opt.data, poateScrie: scriere.error ? null : scriere.data === true, dreptEroare: scriere.error?.message || null, documente, semnaturi, jurnal }
}
const rpcReal = async (nume, args) => {
  const r = await supabase.rpc(nume, args)
  return { data: r.data, error: r.error, status: r.status }
}
// contul sesiunii de ACUM (verificat de controler înaintea fiecărui apel); eroarea = necunoscut → controlerul nu trimite
const contCurent = async () => {
  const { data } = await supabase.auth.getSession()
  return data?.session?.user?.id || null
}

function MotivModal({ titlu, text, faza, onClose, onConfirma }) {
  const [motiv, setMotiv] = useState('')
  const eroare = valideazaMotiv(motiv)
  const blocat = faza !== 'editare'
  return (
    <Modal titlu={titlu} onClose={onClose} latime={560}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>{text}</div>
      {faza === 'lamurire' && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultat necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie) sau lăsa „de lămurit”.</div>}
      <Camp label="Motivul (obligatoriu, max. 500)"><textarea value={motiv} disabled={blocat} onChange={e => setMotiv(e.target.value)} rows={3} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Renunță'}</button>
        <button onClick={() => onConfirma({ motiv: motiv.trim() })} disabled={faza === 'trimitere' || (faza === 'editare' && !!eroare)} style={{ ...btn(G.red, true), opacity: faza === 'trimitere' || (faza === 'editare' && eroare) ? 0.5 : 1 }}>
          {faza === 'trimitere' ? 'Se trimite…' : faza === 'lamurire' ? '↻ Retrimite identic' : 'Confirmă'}
        </button>
      </div>
    </Modal>
  )
}

function EmitereModal({ emitibile, activa, optiuni, unitati, faza, onClose, onEmite }) {
  const [pozitieCod, setPozitieCod] = useState(emitibile[0]?.cod || '')
  const [unitate, setUnitate] = useState('')
  const [extra, setExtra] = useState([])
  const [tipareste, setTipareste] = useState(true)
  const blocat = faza !== 'editare'
  const poz = emitibile.find(p => p.cod === pozitieCod)
  const pol = poz ? politicaTip(activa, poz.tip, optiuni) : null
  const unitatiVolum = (unitati || []).filter(u => u.stare === 'activa' && u.volum === poz?.volum)
  const rolInPlus = (optiuni.roluri || []).filter(r => !(poz?.roluri || []).includes(r))
  const payload = { pozitie_cod: pozitieCod, unitate: unitate ? Number(unitate) : null, roluri_extra: extra, tipareste: tipareste && !!pol?.poateTipari }
  const eroare = valideazaEmitere(payload, emitibile)
  return (
    <Modal titlu="🔢 Emite un document în registru" onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Numărul îl alocă serverul la tipărire, după politica tipului din configurația activă (serie continuă, fără reutilizare: o anulare nu eliberează numărul).
        Ciorna nu are încă număr. Bifele pe rol, scanul și semnarea se fac pe documentul tipărit (în ecran, din S4).
      </div>
      {faza === 'lamurire' && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultat necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie — serverul nu emite a doua oară) sau lăsa „de lămurit”.</div>}
      <Camp label="Piesa (poziția generată din profil)">
        <select value={pozitieCod} disabled={blocat} onChange={e => { setPozitieCod(e.target.value); setUnitate(''); setExtra([]) }} style={inputSt}>
          {!emitibile.length && <option value="">— nicio piesă emisibilă în configurația activă —</option>}
          {emitibile.map(p => <option key={p.cod} value={p.cod}>{ETICHETE_TIPURI_DOC[p.tip] || p.tip} · {p.denumire} · {eticheta(p.volum)}</option>)}
        </select>
      </Camp>
      {poz && (
        <div style={{ fontSize: 12, margin: '-4px 0 12px', color: pol?.poateTipari ? G.text : G.yellow }}>
          Numerotare: <b>{ETICHETE_POLITICA[pol?.politica] || pol?.politica || '—'}</b>{pol?.poateTipari ? '' : ` — ${pol?.motiv}; se poate emite doar ca ciornă (serverul refuză tipărirea)`}
          <div style={{ color: G.muted, marginTop: 4 }}>Semnatari ceruți: {(poz.roluri || []).map(etichetaRol).join(', ') || '—'}</div>
        </div>
      )}
      <Camp label="Unitatea cărții (opțional, din volumul piesei)">
        <select value={unitate} disabled={blocat} onChange={e => setUnitate(e.target.value)} style={inputSt}>
          <option value="">— fără unitate —</option>
          {unitatiVolum.map(u => <option key={u.id} value={u.id}>{u.cod} · {u.denumire}</option>)}
        </select>
      </Camp>
      {rolInPlus.length > 0 && (
        <Camp label="Roluri de semnătură în plus (ex. ISC la FD-urile cu participare)">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            {rolInPlus.map(r => (
              <label key={r} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="checkbox" disabled={blocat} checked={extra.includes(r)} onChange={e => setExtra(e.target.checked ? [...extra, r] : extra.filter(x => x !== r))} />{etichetaRol(r)}
              </label>
            ))}
          </div>
        </Camp>
      )}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, marginBottom: 14, opacity: pol?.poateTipari ? 1 : 0.5 }}>
        <input type="checkbox" checked={tipareste && !!pol?.poateTipari} disabled={blocat || !pol?.poateTipari} onChange={e => setTipareste(e.target.checked)} />
        Tipărește acum (alocă numărul); nebifat = doar ciornă
      </label>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Renunță'}</button>
        <button onClick={() => onEmite(payload)} disabled={faza === 'trimitere' || (faza === 'editare' && !!eroare)}
          style={{ ...btn(G.ctc, true), opacity: faza === 'trimitere' || (faza === 'editare' && eroare) ? 0.5 : 1 }} title={faza === 'editare' ? eroare || '' : ''}>
          {faza === 'trimitere' ? 'Se trimite…' : faza === 'lamurire' ? '↻ Retrimite identic' : payload.tipareste ? '🔢 Emite și tipărește' : '📝 Emite ciorna'}
        </button>
      </div>
    </Modal>
  )
}

function Registru({ carte, cont, activa, pozitii, unitati, showToast }) {
  const carteId = carte?.id ?? null
  const [s, setS] = useState(null)
  const [filtre, setFiltre] = useState({ volum: '', tip: '', stare: '', doarVii: true, text: '' })
  const [deschis, setDeschis] = useState(null)
  const ctrlRef = useRef(null)
  if (!ctrlRef.current) {
    ctrlRef.current = creeazaControlerRegistru({
      carteId, cont, registru: registruLocal(), rpc: rpcReal, citeste: incarcaRegistru, cheieNoua, contCurent, blocheaza: lacatBrowser,
      peToast: (m, t) => showToast(m, t), peSchimbare: setS,
    })
  }
  const ctrl = ctrlRef.current
  useEffect(() => { ctrl.incarca(); return () => ctrl.demonteaza() }, [ctrl])
  const st = s || ctrl.stare()
  const d = st.date
  const grupe = useMemo(() => grupeazaRegistru(d?.documente), [d])
  const vizibile = useMemo(() => filtreazaGrupe(grupe, filtre), [grupe, filtre])
  const rez = useMemo(() => rezumatRegistru(grupe), [grupe])
  const emitibile = useMemo(() => pozitiiEmitibile({ optiuniRegistru: d?.optiuni, pozitii, activa }), [d, pozitii, activa])
  const semnaturi = (docId) => (d?.semnaturi || []).filter(z => z.document_id === docId).sort((a, b) => a.rol.localeCompare(b.rol) || a.id - b.id)
  const unitateCod = (id) => (unitati || []).find(u => u.id === id)?.cod
  const poateScrie = d?.poateScrie === true && !!cont

  if (st.stare === 'incarc') return <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: G.muted, fontSize: 12.5 }}>Se încarcă registrul…</section>
  if (st.stare !== 'gata') {
    return <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>🔢 {st.mesaj}</section>
  }
  return (
    <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0 }}>🔢 Registrul documentelor emise</h4>
        <Chip text={`${rez.vii} vii · ${rez.anulate} anulate`} c="muted" />
        {rez.coliziuni > 0 && <Chip text={`${rez.coliziuni} coliziuni istorice`} c="red" title="Aceeași serie istorică și același număr canonic pe documente distincte (§5.10): se rezolvă de CTC (anulare / versiune), nu se repară automat." />}
        {rez.faraBife > 0 && <Chip text={`${rez.faraBife} tipărite fără toate bifele`} c="yellow" />}
        <div style={{ flex: 1 }} />
        {poateScrie && <button onClick={ctrl.deschideEmitere} disabled={!activa || st.ocupat} title={activa ? '' : 'Configurează cartea întâi'} style={{ ...btn(G.ctc, true), opacity: activa && !st.ocupat ? 1 : 0.5 }}>➕ Emite un număr</button>}
        <button onClick={ctrl.incarca} disabled={st.ocupat} style={btnMic(G.muted)}>↻ Recitește</button>
      </div>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Numerele le alocă serverul, pe serii (politica tipului din configurația activă); o anulare nu eliberează numărul, o corectură e o versiune nouă cu același număr.
        {d.poateScrie === false && ' Contul are doar citire în CTC: emiterea și anularea sunt ascunse.'}
        {d.poateScrie === null && ` Dreptul de scriere nu s-a putut verifica (${d.dreptEroare}): emiterea și anularea sunt ascunse până la recitire.`}
        {d.poateScrie === true && !cont && ' Sesiunea nu are un cont logat: emiterea și anularea sunt ascunse.'}
      </div>
      {st.avertisment && <div style={{ fontSize: 12, color: G.red, marginBottom: 10 }}>⚠ {st.avertisment}</div>}

      {st.deLamurit.length > 0 && (
        <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
          {st.deLamurit.map(i => (
            <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
              <span>{i.operatie === 'emite' ? `emitere ${i.payload?.pozitie_cod}${i.payload?.tipareste ? ' (tipărită)' : ' (ciornă)'}` : `anulare document #${i.payload?.document}`} · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}</span>
              {poateScrie && !i.abandonata && !i.terminala && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere: dacă prima a ajuns, serverul întoarce același rezultat">↻ Retrimite identic</button>}
              {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)} title="Nu se mai retrimite; urma rămâne și se verifică în registru">✕ Renunță</button>}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
        <select value={filtre.volum} onChange={e => setFiltre({ ...filtre, volum: e.target.value })} style={{ ...inputSt, width: 170, padding: '6px 8px' }}>
          <option value="">toate volumele</option>
          {[...new Set((d.documente || []).map(x => x.volum))].map(v => <option key={v} value={v}>{eticheta(v)}</option>)}
        </select>
        <select value={filtre.tip} onChange={e => setFiltre({ ...filtre, tip: e.target.value })} style={{ ...inputSt, width: 180, padding: '6px 8px' }}>
          <option value="">toate tipurile</option>
          {[...new Set(Object.values(d.optiuni.pozitii_tip))].map(t => <option key={t} value={t}>{ETICHETE_TIPURI_DOC[t] || t}</option>)}
        </select>
        <select value={filtre.stare} onChange={e => setFiltre({ ...filtre, stare: e.target.value })} style={{ ...inputSt, width: 150, padding: '6px 8px' }}>
          <option value="">toate stările</option>
          {d.optiuni.stari.map(x => <option key={x} value={x}>{etichetaStare(x)}</option>)}
        </select>
        <input value={filtre.text} onChange={e => setFiltre({ ...filtre, text: e.target.value })} placeholder="caută număr / piesă / serie" style={{ ...inputSt, width: 220, padding: '6px 8px' }} />
        <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={filtre.doarVii} onChange={e => setFiltre({ ...filtre, doarVii: e.target.checked })} />doar documentele vii</label>
        <span style={{ fontSize: 11.5, color: G.muted }}>{vizibile.length} din {grupe.length}</span>
      </div>

      {!grupe.length && <div style={{ fontSize: 12.5, color: G.muted }}>Niciun document în registru încă.</div>}
      {grupe.length > 0 && !vizibile.length && <div style={{ fontSize: 12.5, color: G.muted }}>Niciun document nu corespunde filtrelor.</div>}
      {vizibile.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Tip', 'Număr', 'Seria', 'Piesa', 'Unitate', 'Stare', 'v', 'Bife lipsă', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{vizibile.map(g => {
            const x = g.curent
            const ext = deschis === g.document_uid
            return [
              <tr key={g.document_uid} style={{ opacity: g.vie ? 1 : 0.55 }}>
                <td style={{ ...td, fontWeight: 700 }}>{ETICHETE_TIPURI_DOC[x.tip_document] || x.tip_document}<div style={{ fontWeight: 400, color: G.muted, fontSize: 11 }}>{eticheta(x.volum)}</div></td>
                <td style={{ ...td, fontFamily: 'monospace' }}>{numarAfisat(x)}{x.coliziune_istorica && <div><Chip text="coliziune" c="red" title="Același număr canonic pe altă piesă a aceleiași serii istorice" /></div>}</td>
                <td style={td}>{etichetaSerie(x) || '—'}</td>
                <td style={td} title={x.pozitie_cod}>{x.pozitie_denumire}</td>
                <td style={td}>{x.unitate_id ? (unitateCod(x.unitate_id) || `#${x.unitate_id}`) : '—'}</td>
                <td style={td}><Chip text={etichetaStare(x.stare)} c={CULOARE_STARE_DOC[x.stare]} /></td>
                <td style={td}>{x.versiune}{g.versiuni.length > 1 ? <span style={{ color: G.muted }}> / {g.versiuni.length}</span> : ''}</td>
                <td style={td}>{x.stare === 'anulat' ? '—' : (x.roluri_lipsa || []).length ? (x.roluri_lipsa || []).map(etichetaRol).join(', ') : <span style={{ color: G.green }}>toate</span>}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <button onClick={() => setDeschis(ext ? null : g.document_uid)} style={btnMic(G.muted)}>{ext ? '▴ Ascunde' : '▾ Istoric'}</button>
                  {poateScrie && g.vie && <button onClick={() => ctrl.deschideAnulare(x)} disabled={st.ocupat} style={{ ...btnMic(G.red), marginLeft: 6 }} title="Anulează cu motiv (numărul rămâne ocupat)">⊘ Anulează</button>}
                </td>
              </tr>,
              ext && (
                <tr key={g.document_uid + ':ist'}>
                  <td colSpan={9} style={{ ...td, background: G.card2 }}>
                    {g.versiuni.map(v => (
                      <div key={v.id} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>
                          v{v.versiune} · {etichetaStare(v.stare)} · creat {fmtData(v.creat_la)}{v.politica ? ` · ${ETICHETE_POLITICA[v.politica] || v.politica}` : ''}{v.origine === 'import_istoric' ? ` · import istoric (canonic „${v.numar_canonic}”)` : ''}
                        </div>
                        {v.motiv_versiune && <div style={{ fontSize: 12 }}>Motivul versiunii: {v.motiv_versiune}</div>}
                        {v.stare === 'anulat' && <div style={{ fontSize: 12, color: G.red }}>Anulat {fmtData(v.anulat_la)}: {v.motiv_anulare}</div>}
                        <div style={{ fontSize: 11.5, color: G.muted }}>Semnatari ceruți: {(v.roluri_cerute || []).map(etichetaRol).join(', ')}{v.sursa_fisier ? ' · scan încărcat' : ' · fără scan'}</div>
                        {semnaturi(v.id).length > 0 && (
                          <div style={{ fontSize: 11.5, marginTop: 2 }}>
                            {semnaturi(v.id).map(z => (
                              <span key={z.id} style={{ marginRight: 12, opacity: z.stare === 'activa' ? 1 : 0.55 }} title={z.stare === 'retrasa' ? `retrasă: ${z.motiv_retragere}` : ''}>
                                ✓ {etichetaRol(z.rol)}: {z.employee_id ? `angajat #${z.employee_id}` : z.extern_nume} · {fmtData(z.data_semnare)}{z.stare === 'retrasa' ? ' (retrasă)' : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </td>
                </tr>
              ),
            ]
          })}</tbody>
        </table>
      )}

      {/* formularele: cheia React = sesiunea controlerului (o deschidere nouă = formular nou) */}
      {st.modal?.tip === 'emite' && <EmitereModal key={st.modal.sesiune} emitibile={emitibile} activa={activa} optiuni={d.optiuni} unitati={unitati} faza={st.modal.faza} onClose={ctrl.inchideModal} onEmite={ctrl.trimite} />}
      {st.modal?.tip === 'anuleaza' && (
        <MotivModal key={st.modal.sesiune} titlu={`⊘ Anulează ${ETICHETE_TIPURI_DOC[st.modal.doc.tip_document] || st.modal.doc.tip_document} ${numarAfisat(st.modal.doc)}`} faza={st.modal.faza}
          text="Documentul rămâne în registru ca anulat, cu motivul; numărul NU se eliberează. Pentru o corectură a unui document semnat se face o versiune nouă (același număr), nu o anulare."
          onClose={ctrl.inchideModal} onConfirma={ctrl.trimite} />
      )}
    </section>
  )
}

// contul sesiunii (intențiile locale sunt pe cont); cheia React = cartea + contul: alt cont / altă carte = controler nou.
// Jakarinos ecran r2 P1: contul URMĂREȘTE sesiunea (onAuthStateChange → controler nou), iar controlerul verifică oricum contul sesiunii
// înaintea fiecărui apel (contCurent), ca o schimbare de cont între două evenimente să nu trimită intenția lui A cu sesiunea lui B.
export default function CtcRegistru(props) {
  const [cont, setCont] = useState(undefined)
  useEffect(() => {
    let viu = true
    supabase.auth.getSession().then(({ data }) => { if (viu) setCont(data?.session?.user?.id || null) }).catch(() => { if (viu) setCont(null) })
    const { data: abonare } = supabase.auth.onAuthStateChange((_ev, sesiune) => { if (viu) setCont(sesiune?.user?.id || null) })
    return () => { viu = false; abonare?.subscription?.unsubscribe() }
  }, [])
  if (cont === undefined) return <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: G.muted, fontSize: 12.5 }}>Se încarcă registrul…</section>
  return <Registru key={`${props.carte?.id}:${cont || '-'}`} {...props} cont={cont} />
}
