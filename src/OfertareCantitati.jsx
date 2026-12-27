// ════════════════════════════════════════════════════════════════
// OfertareCantitati.jsx — 📋 Cantități per licitație
// Cantitățile se extrag cu AI din documentație (PT/planșe/CS), se verifică
// încrucișat și se validează de om; diferențele devin întrebări de clarificare.
// Clarificările (întrebări, adresa PDF, răspunsul autorității) s-au MUTAT în ecranul lor —
// OfertareClarificari.jsx (Răzvan 15.09.2026: la Domnești ajungeai la ele după zeci de pagini).
// Regula fluxului (Razvan, 28.08): tranșa 1 RFQ pe cantitățile certe,
// tranșa 2 după răspunsurile la clarificări.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { aplicaRegulaAprobare, aplicaRegulaUnitate, citestePaginat, descrieSchimbari, referinteDinIstoric } from './ofertareCantitatiInvalidare.js'
import { ruleazaExtragere, mesajExtragere, reluareDupa } from './ofertareExtragereCantitati.js'
import { citesteToate, ordineCantitati, mesajListaIncompleta, generatieNoua } from './lib/citireCompleta.js'   // audit 26.12.2026 D3

const G = {
  bg:'#0D1117', surface:'#161B22', card:'#1C2128', border:'#30363D', border2:'#21262D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  ofertare:'#3FB6E2', green:'#3FB950', blue:'#58A6FF', orange:'#F0883E', yellow:'#E3B341', red:'#F85149', purple:'#A371F7',
}
const S = {
  input: { width:'100%', boxSizing:'border-box', background:G.bg, border:`1px solid ${G.border2}`, borderRadius:6, padding:'7px 10px', color:G.text, fontSize:12.5, outline:'none' },
  btnP: { padding:'8px 16px', background:G.ofertare, color:'#0D1117', border:'none', borderRadius:7, cursor:'pointer', fontSize:12.5, fontWeight:700 },
  btnS: { padding:'8px 16px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:12.5 },
  card: { background:G.card, border:`1px solid ${G.border}`, borderRadius:10 },
}
const CANT_STATUS = {
  extras:               ['🤖 extras',      G.blue],
  validat:              ['✅ validat',     G.green],
  diferenta:            ['⚠ diferență',   G.red],
  revizuit_clarificare: ['🔁 revizuit',    G.purple],
}

export default function CantitatiPanel({ licitatii, profile, showToast, initialLicId = null, onInapoi = null, onGoClarificari = null }) {
  const active = (licitatii || []).filter(l => !['castigata', 'pierduta', 'abandonata'].includes(l.status))
  const [licId, setLicId] = useState(initialLicId)
  const [cant, setCant] = useState(null)
  const [nrClar, setNrClar] = useState(null)   // doar numărul — lista e în ecranul ❓ Clarificări
  const [eroareLista, setEroareLista] = useState(null)   // citirea completă a picat: mesaj + buton Reîncarcă (lista NU se arată parțial)
  // R5 (condiția 2): lista rândurilor nevalidate, trimisă aici de poarta graficului / H2 („lipsesc N rânduri nevalidate”)
  const [doarNevalidate, setDoarNevalidate] = useState(false)

  useEffect(() => {
    if (licId == null && active.length) {
      // implicit: licitația cu termenul cel mai apropiat
      const cuT = [...active].sort((a, b) => new Date(a.termen_depunere || '2099') - new Date(b.termen_depunere || '2099'))
      setLicId(cuT[0].id)
    }
  }, [licitatii])

  // generația + identitatea încărcării (L24; review #1530 r1 P2 / r2 P2): răspunsul unei încărcări mai vechi sau al unei licitații părăsite
  // nu suprascrie lista curentă; un load() pornit dintr-o închidere veche (salvare cu conflict pe licitația A după trecerea la B) nu face nimic
  const genLoad = useRef(0)
  const licCurenta = useRef(licId)
  useLayoutEffect(() => { licCurenta.current = licId }, [licId])   // în efect, nu la randare (o randare abandonată nu trebuie să mute identitatea)
  useEffect(() => () => { genLoad.current++ }, [])                  // la demontare, orice răspuns în zbor e ignorat
  // `dupa` = ce s-a scris deja înaintea reîncărcării („Rândul a fost adăugat”): dacă recitirea pică, mesajul NU spune „nimic salvat” — omul ar
  // repeta adăugarea și ar ieși alt rând (review #1530 Astra 6.3 P1)
  const load = async (dupa = null) => {
    const id = licId
    if (!id || id !== licCurenta.current) return
    const gen = generatieNoua(genLoad)
    const actuala = () => gen() && id === licCurenta.current
    try {
      const [c, clar] = await Promise.all([
        // audit 26.12.2026 D3: citire COMPLETĂ pe pagini — plafonul PostgREST de 1000 nu ține cont de .limit(20000): Domnești are 1069
        // de poziții și 69 lipseau din ecran (dar apăreau în Grafic / Propunere, care citesc paginat). Ordinea veche (ordine, NULL la sfârșit,
        // apoi id) se dă în client.
        citesteToate(() => supabase.from('ofertare_cantitati').select('*').eq('licitatie_id', licId)),
        // (Jakarinos r7 P2) și o promisiune RESPINSĂ (eroare de rețea, nu doar { error }) rămâne a numărului, nu a listei
        Promise.resolve(supabase.from('ofertare_clarificari').select('id', { count: 'exact', head: true }).eq('licitatie_id', licId)).catch(e => ({ error: e })),
      ])
      if (!actuala()) return
      // _orig = rândul cum e în BD (regula aprobării compară cu el; updated_at = garda de concurență)
      setCant(c.sort(ordineCantitati).map(x => ({ ...x, _orig: x }))); setEroareLista(null)
      // review Jakarinos #1530 r63 P2: numărul clarificărilor e doar informativ — eroarea lui NU ascunde cantitățile citite complet (ca pe main);
      // numărul rămâne necunoscut (nu „0”), cu mesaj
      if (clar.error) { setNrClar(null); showToast?.(`Numărul clarificărilor nu s-a putut citi (${clar.error.message || clar.error}); lista de cantități e completă.`, 'err') }
      else setNrClar(clar.count ?? 0)
    } catch (e) {   // L18: eroare ≠ listă goală — lista nu se arată, omul vede mesajul (cu ce s-a salvat deja) și butonul Reîncarcă
      if (!actuala()) return
      const msg = mesajListaIncompleta('Lista de cantități', e, dupa)
      setCant(null); setNrClar(null); setEroareLista(msg); showToast?.(msg, 'err')
    }
  }
  // actualizările pe rânduri tolerează lista nulă (încărcare / eroare): nu aruncă și nu transformă „necunoscut” în „gol”
  const peRanduri = f => setCant(cs => cs && cs.map(f))
  // la schimbarea licitației lista veche dispare imediat („...”), apoi se încarcă cea nouă; o reîncărcare pe aceeași licitație nu golește lista
  useEffect(() => { setCant(null); setNrClar(null); setEroareLista(null); load() }, [licId])

  const lic = active.find(l => l.id === licId)

  // ── cantități ──
  const setC = (id, k, v) => peRanduri(c => c.id === id ? { ...c, [k]: v, _mod: true } : c)
  // R5 (Copilot 26.09.2026, condiția 1): pe un rând VALIDAT, o schimbare relevantă (unitate, Dn / material / SDR în denumire sau
  // specificații, obiect = tronson / etapă, categorie, sursă, cifră) face aprobarea veche nevalabilă => rândul trece pe ⚠ diferență,
  // cu aprobarea veche numită în notă (în BD, trigger-ul propus o păstrează și în istoric). Omul e întrebat ÎNAINTE; refuzul
  // anulează editarea. Salvarea are gardă pe updated_at: dacă rândul s-a schimbat între timp (transfer din planșă, alt utilizator),
  // nu se scrie peste — se reîncarcă și se reface.
  const cuGarda = (qb, o) => (o.updated_at == null ? qb.is('updated_at', null) : qb.eq('updated_at', o.updated_at))
  const reimprospateaza = async (id) => {
    const { data: f } = await supabase.from('ofertare_cantitati').select('*').eq('id', id).maybeSingle()
    if (!f) { await load(); return }
    // doar câmpurile scrise de server (statusul, nota, cifra din planșă, categoria din dicționar); editările în curs rămân
    peRanduri(x => x.id === id ? { ...x, status: f.status, diferenta_nota: f.diferenta_nota, cantitate_plansa: f.cantitate_plansa, categorie: f.categorie, updated_at: f.updated_at, _orig: f } : x)
  }
  // R5 runda 5 (verificator, MAJOR 2): pragul se măsoară față de valoarea APROBATĂ (de la ultima validare, din istoric), nu față de
  // valoarea de dinainte: altfel 5 editări de câte 0,99 m mutau cifra fără ca rândul să iasă din „validat”. Istoric indisponibil
  // (migrarea neaplicată) => null => comparația cu rândul de acum (în BD, trigger-ul face aceeași comparație cu istoricul).
  // R5 sarcina 2 (c): citirea eșuată NU mai e „fără referință” tăcut: { ref, eroare } — saveC cere confirmare explicită (în BD, trigger-ul
  // compară oricum cu valoarea aprobată din istoric, deci decizia finală nu depinde de citirea de aici).
  const referintaAprobare = async (id) => {
    try {
      // runda 6: descrescător + paginat (citestePaginat) — un plafon PostgREST nu mai poate tăia tocmai ultima validare
      const { data, error } = await citestePaginat((a, b) => supabase.from('ofertare_cantitati_istoric').select('id, cantitate_id, motiv, valori_vechi, valori_noi')
        .eq('cantitate_id', id).order('id', { ascending: false }).range(a, b))
      return error ? { ref: null, eroare: error.message || String(error) } : { ref: referinteDinIstoric(data).get(Number(id)) || null, eroare: null }
    } catch (e) { return { ref: null, eroare: e?.message || String(e) } }
  }
  const saveC = async (c) => {
    if (!c._mod) return
    const o = c._orig || c
    const patch = {
      obiect: c.obiect || null, categorie: c.categorie || null, denumire: c.denumire,
      um: c.um || null, cantitate: c.cantitate !== '' && c.cantitate != null ? Number(c.cantitate) : null,
      specificatii: c.specificatii || null, sursa: c.sursa || null,
      diferenta_nota: c.diferenta_nota || null,
    }
    // runda 6 (decis în audit, reversibil): rândul NEAPROBAT care își schimbă unitatea din / în „m” (normalizat: „M” = „m”) iese /
    // intră în rețea — nota primește „Unitatea s-a schimbat (…) … de reverificat.”, ca să nu dispară tacit din semnalul de lipsă
    // (după migrare, trigger-ul scrie și evenimentul 'unitate_schimbata' în istoric)
    const ra = o.status === 'validat' ? await referintaAprobare(c.id) : { ref: null, eroare: null }
    if (ra.eroare && !window.confirm(`Nu putem verifica valoarea APROBATĂ a rândului (istoricul aprobărilor indisponibil: ${ra.eroare}).\n\n` +
      'Compar modificarea cu rândul de acum; în baza de date regula se aplică oricum față de valoarea aprobată. Salvezi totuși?')) {
      peRanduri(x => x.id === c.id ? { ...o, _orig: o } : x); return
    }
    const r = aplicaRegulaAprobare(o, aplicaRegulaUnitate(o, patch).patch, ra.ref)
    if (r.invalidat && !window.confirm(`Rândul e VALIDAT. Modificarea schimbă ce s-a aprobat: ${descrieSchimbari(r.schimbari)}.

` +
      'Aprobarea veche nu mai e valabilă: rândul trece pe ⚠ diferență și trebuie revalidat (✓). Valoarea veche rămâne în notă (și în istoric). Continui?')) {
      peRanduri(x => x.id === c.id ? { ...o, _orig: o } : x); return
    }
    const { data, error } = await cuGarda(supabase.from('ofertare_cantitati').update({ ...r.patch, updated_at: new Date().toISOString() })
      .eq('id', c.id), o).select('id')
    if (error) { showToast('Eroare la salvare: ' + error.message, 'err'); return }
    if (!data?.length) { showToast('Rândul s-a schimbat între timp (transfer din planșă sau alt utilizator) — l-am reîncărcat; refă modificarea.', 'err'); await load(); return }
    peRanduri(x => x.id === c.id ? { ...x, _mod: false } : x)
    await reimprospateaza(c.id)
    if (r.invalidat) showToast('Rândul a ieșit din „validat”: revalidează-l (✓) după verificare.', 'err')
  }
  // ✓ / ↩ = UPDATE doar de status (validarea explicită). Garda pe updated_at: nu se validează o cifră pe care n-ai văzut-o
  // (dacă un transfer a schimbat rândul după încărcarea ecranului, se reîncarcă în loc să se valideze).
  const valideazaC = async (c) => {
    const o = c._orig || c
    if (c._mod) { showToast('Salvează întâi modificarea rândului (ieși din câmp), apoi validează.', 'err'); return }
    const nou = o.status === 'validat' ? 'extras' : 'validat'
    const { data, error } = await cuGarda(supabase.from('ofertare_cantitati').update({ status: nou, updated_at: new Date().toISOString() })
      .eq('id', c.id), o).select('id')
    if (error) { showToast('Eroare: ' + error.message, 'err'); return }
    if (!data?.length) { showToast('Rândul s-a schimbat între timp — l-am reîncărcat; verifică-l din nou înainte de ✓.', 'err'); await load(); return }
    await load(nou === 'validat' ? 'Rândul a fost validat' : 'Rândul a fost redeschis')
  }
  const addC = async () => {
    const { error } = await supabase.from('ofertare_cantitati').insert({ licitatie_id: licId, denumire: 'Material/articol nou', status: 'extras', extras_de_ai: false })
    if (error) { showToast('Eroare: ' + error.message, 'err'); return }
    await load('Rândul a fost adăugat')
  }
  const delC = async (c) => {
    if (!window.confirm(`Ștergi „${(c.denumire || '').slice(0, 60)}"?`)) return
    const { error } = await supabase.from('ofertare_cantitati').delete().eq('id', c.id)
    if (error) { showToast('Eroare la ștergere: ' + error.message, 'err'); return }
    await load('Rândul a fost șters')
  }

  // 🤖 extragerea din documentație (ofertare-cantitati-extrage): funcția lucrează cu buget de timp
  // și întoarce `continua` + `urmatorul` — o reluăm până termină. Costă (model AI), deci cu confirmare.
  // Bucla + mesajele sunt în ofertareExtragereCantitati.js (25.09.2026, Jilava): eroarea reală (ex. 403
  // „doar ownerul sau responsabilul") nu mai e acoperită de un fals „terminată: 0 rânduri", iar o rulare
  // oprită de plafonul de apeluri SAU de o eroare trecătoare la mijloc (504/546, furnizor) se reia de unde
  // a rămas, nu de la zero (feliile deja plătite nu se replătesc). La 401/403 nu se oferă o reluare nouă,
  // dar se păstrează cea de dinainte de clic (reluareDupa(r, licId, reluare)).
  const [extrag, setExtrag] = useState(null)
  const [reluare, setReluare] = useState(null)   // { licId, deLa } după o rulare neterminată / întreruptă
  const extrage = async () => {
    if (!licId || extrag) return
    const deLa = reluare?.licId === licId ? reluare.deLa : 0
    const intrebare = deLa
      ? `Continui extragerea cantităților de la felia ${deLa + 1} (rularea anterioară s-a oprit acolo)? Costă (model AI).`
      : 'Extrag cantitățile din documentația licitației cu AI (cost de ordinul centimilor pe felie)? Rândurile existente nu se șterg.'
    if (!window.confirm(intrebare)) return
    let feliaCurenta = deLa
    try {
      const r = await ruleazaExtragere(
        body => supabase.functions.invoke('ofertare-cantitati-extrage', { body }),
        licId, { deLa, onPas: i => { feliaCurenta = i; setExtrag(`felia ${i + 1}…`) } })
      setReluare(reluareDupa(r, licId, reluare))
      const m = mesajExtragere(r)
      showToast(m.text, m.tip)
    } catch (e) {
      // excepție neașteptată (nu {error} de la invoke): păstrăm punctul de reluare dacă trecuserăm de prima felie
      setReluare(feliaCurenta > 0 ? { licId, deLa: feliaCurenta } : null)
      showToast('Extragere oprită: ' + (e?.message || e), 'err')
    } finally { setExtrag(null); await load() }
  }

  const fmtNr = v => (v || v === 0) ? new Intl.NumberFormat('ro-RO').format(v) : '—'
  const nrDif = (cant || []).filter(c => c.status === 'diferenta').length
  // R5 (Copilot 25.09.2026): doar 'validat' e cantitate aprobată; restul nu intră ca aprobat în grafic / poarta propunerii.
  const nrNevalidate = (cant || []).filter(c => c.status !== 'validat').length

  return (
    <div>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14, flexWrap:'wrap', gap:10 }}>
        <div>
          <div style={{ fontSize:19, fontWeight:800 }}>📋 Cantități</div>
          <div style={{ fontSize:12, color:G.muted }}>Extrase cu AI din documentație → verificate pe planșe → validate de om; diferențele merg în ❓ Clarificări</div>
        </div>
        <div style={{ display:'flex', gap:8, alignItems:'center', flex:1, minWidth:260 }}>
          {onInapoi && <button style={{ ...S.btnS, padding:'8px 14px', whiteSpace:'nowrap' }} onClick={onInapoi} title="Înapoi la fișa licitației">← Înapoi la fișă</button>}
          <select style={{ ...S.input, flex:1, minWidth:200, maxWidth:760 }} title="Licitația de lucru" value={licId || ''} onChange={e => setLicId(Number(e.target.value))}>
            {active.map(l => <option key={l.id} value={l.id}>{l.nr_anunt} · {(l.obiect || '').slice(0, 44)}</option>)}
          </select>
        </div>
      </div>

      {eroareLista && <div data-eroare-lista style={{ ...S.card, padding:'10px 14px', marginBottom:12, borderColor:G.red + '66', color:G.red, fontSize:12.5, display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
        <span style={{ flex:1 }}>⚠ {eroareLista}</span>
        <button style={{ ...S.btnS, padding:'5px 12px', fontSize:12 }} onClick={() => load()}>↻ Reîncarcă</button>
      </div>}

      {/* Cantități */}
      <div style={{ ...S.card, padding:14, marginBottom:12 }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8, flexWrap:'wrap', gap:8 }}>
          <div style={{ fontWeight:800, fontSize:13.5 }}>
            🧮 Cantități ({cant?.length ?? '...'})
            {nrDif > 0 && <span style={{ color:G.red, marginLeft:10, fontSize:12 }}>⚠ {nrDif} cu diferențe</span>}
            {nrNevalidate > 0 && <span style={{ color:G.yellow, marginLeft:10, fontSize:12, cursor:'pointer', textDecoration: doarNevalidate ? 'underline' : 'none' }} onClick={() => setDoarNevalidate(v => !v)}
              title="Rândurile nevalidate (🤖 extras / ⚠ diferență) sunt date de lucru: nu devin fronturi de grafic și nu trec drept F3 aprobată în poarta propunerii până nu le bifezi ✓. Click = arată doar rândurile nevalidate">{nrNevalidate} nevalidate{doarNevalidate ? ' (filtrat — click pentru toate)' : ''}</span>}
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button style={{ ...S.btnP, padding:'5px 12px', fontSize:12, opacity: extrag ? 0.6 : 1 }} disabled={!!extrag} onClick={extrage}
              title="Citește lista de cantități / caietele deja importate și scrie pozițiile (F3 pe obiecte, cu cod articol)">{extrag ? '⏳ ' + extrag : reluare?.licId === licId ? `🤖 Continuă extragerea (felia ${reluare.deLa + 1})` : '🤖 Extrage din documentație'}</button>
            <button style={{ ...S.btnS, padding:'5px 12px', fontSize:12 }} onClick={addC}>＋ rând</button>
          </div>
        </div>
        <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12, minWidth:860 }}>
            <thead><tr style={{ color:G.muted, fontSize:10.5, textTransform:'uppercase', textAlign:'left' }}>
              {['Status', 'Obiect', 'Cod', 'Denumire', 'UM', 'Cantitate', 'Specificații', 'Sursă', '', ''].map((h, i) => <th key={i} style={{ padding:'5px 7px', borderBottom:`1px solid ${G.border}` }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {(cant || []).filter(c => !doarNevalidate || c.status !== 'validat').map(c => {
                const [lbl, col] = CANT_STATUS[c.status] || CANT_STATUS.extras
                return (
                  <tr key={c.id} style={{ borderBottom:`1px solid ${G.border2}`, background: c.status === 'diferenta' ? G.red + '0D' : 'transparent' }}>
                    <td style={{ padding:'4px 7px', whiteSpace:'nowrap' }} title={c.diferenta_nota || ''}>
                      <span style={{ color:col, fontWeight:700, fontSize:11.5 }}>{lbl}</span>
                      {c.diferenta_nota && <span style={{ color:G.red }}> *</span>}
                    </td>
                    <td style={{ padding:'4px 7px', color:G.muted, fontSize:11, maxWidth:110, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }} title={c.obiect || ''}>{c.obiect || '—'}</td>
                    <td style={{ padding:'4px 7px', color:G.muted, fontSize:11, whiteSpace:'nowrap' }}>{c.cod_articol || '—'}</td>
                    <td style={{ padding:'4px 7px', minWidth:260 }}>
                      <input style={S.input} value={c.denumire || ''} onChange={e => setC(c.id, 'denumire', e.target.value)} onBlur={() => saveC(c)} title={c.diferenta_nota || ''} /></td>
                    <td style={{ padding:'4px 7px', width:60 }}>
                      <input style={S.input} value={c.um || ''} onChange={e => setC(c.id, 'um', e.target.value)} onBlur={() => saveC(c)} /></td>
                    <td style={{ padding:'4px 7px', width:100 }}>
                      <input style={S.input} type="number" value={c.cantitate ?? ''} onChange={e => setC(c.id, 'cantitate', e.target.value)} onBlur={() => saveC(c)} placeholder="?" /></td>
                    <td style={{ padding:'4px 7px', minWidth:150 }}>
                      <input style={S.input} value={c.specificatii || ''} onChange={e => setC(c.id, 'specificatii', e.target.value)} onBlur={() => saveC(c)} /></td>
                    <td style={{ padding:'4px 7px', color:G.dim, fontSize:11, maxWidth:170, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }} title={c.sursa || ''}>{c.sursa || '—'}</td>
                    <td style={{ padding:'4px 4px' }}>
                      <button title={c.status === 'validat' ? 'Redeschide' : 'Validează — ai verificat cifra; abia atunci intră ca aprobată în grafic și în poarta propunerii'} onClick={() => valideazaC(c)}
                        style={{ ...S.btnS, padding:'3px 9px', fontSize:11, color: c.status === 'validat' ? G.dim : G.green, borderColor: (c.status === 'validat' ? G.dim : G.green) + '66' }}>
                        {c.status === 'validat' ? '↩' : '✓'}</button></td>
                    <td style={{ padding:'4px 4px' }}>
                      <button title="Șterge" onClick={() => delC(c)} style={{ ...S.btnS, padding:'3px 8px', fontSize:11, color:G.red, borderColor:G.red + '66' }}>✕</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {cant !== null && !cant.length && <div style={{ color:G.dim, fontSize:12.5, padding:14, textAlign:'center' }}>Nicio cantitate încă — se extrag cu AI din documentație sau se adaugă manual.</div>}
      </div>

      {/* Clarificările s-au mutat în ecranul lor (Răzvan 15.09.2026) — aici rămâne doar trimiterea */}
      <div style={{ ...S.card, padding:'10px 14px', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
        <span style={{ fontSize:12.5, color:G.muted }}>❓ Clarificările s-au mutat în ecranul lor{nrClar != null ? ` (${nrClar} pe licitația asta)` : ''} — întrebări, adresa PDF, răspunsul autorității.</span>
        <button style={{ ...S.btnP, padding:'5px 14px', fontSize:12, marginLeft:'auto' }} disabled={!onGoClarificari || !licId} onClick={() => onGoClarificari?.(licId)}>Deschide Clarificări →</button>
      </div>
    </div>
  )
}
