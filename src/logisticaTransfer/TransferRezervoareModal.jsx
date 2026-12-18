// TransferRezervoareModal.jsx — „Transfer între rezervoare” (A156): formularul (sursă, destinație, litri, dată, observații, motivul de stoc) + lista
// transferurilor cu anulare. Scrierile DOAR prin RPC-urile migrării 20270230a (dreptul și stocul verificate în BD, sub lock); aici doar ecranul.
// L05: cheia cererii se păstrează până la un rezultat dovedit; înainte de trimitere cererea intră în registrul local (localStorage). Un rezultat
// necunoscut (rețea / 5xx / răspuns incomplet) o marchează „nelămurită”: iese din registru doar când e găsită pe server (citire pe cheie) sau la
// „Renunță”; cât există o cerere nelămurită cu ALTĂ cheie decât formularul, formularul e blocat — și după reîncărcarea paginii.
// L24: încărcările au token „ultimul câștigă”; acțiunile au gardă și nu-și aplică rezultatul după închiderea ferestrei.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { ziBucuresti } from '../adminAlerte.js'
import { toate } from '../instruiriZilnice/instruiriApi.js'
import { ultimulCastiga } from '../instruiriZilnice/utilajeMpApi.js'
import { areDreptScriere } from '../logisticaAlocari/alocariApi.js'
import { dataRo, litri as fmtL } from '../lib/intrariVrac.js'
import * as T from '../lib/transferRezervoare.js'

const uuid = () => globalThis.crypto.randomUUID()
const storageImplicit = () => { try { return globalThis.window?.localStorage || null } catch { return null } }
const textEroare = e => {
  const m = e?.message || String(e || 'eroare necunoscută')
  return T.MIGRARE_TRANSFER_LIPSA.test(m) || T.MIGRARE_TRANSFER_LIPSA.test(e?.code || '') ? 'Transferurile între rezervoare nu sunt încă active în baza de date.' : m
}
const stocText = r => (T.stocSutimi(r) === null ? 'stoc necunoscut' : `${fmtL(T.stocSutimi(r) / 100)} L`)
const formGol = azi => ({ sursa: '', destinatie: '', litri: '', data: azi, observatii: '', motiv: '' })

export default function TransferRezervoareModal({ G, S, canEdit = false, onClose, onChanged, showToast, client = supabase, storage = storageImplicit(), azi = ziBucuresti() }) {
  const [rez, setRez] = useState(null)               // toate rezervoarele (citite aici, proaspete: stocul contează)
  const [lista, setLista] = useState(null)           // transferurile; null = se încarcă
  const [eroareLista, setEroareLista] = useState('')
  const [uid, setUid] = useState(undefined)          // undefined = se verifică
  const [drept, setDrept] = useState(false)          // dreptul REAL (owner / logistica / logistica.active admin|editor), aliniat cu RPC-ul
  const [eroareDrept, setEroareDrept] = useState('')
  const [form, setForm] = useState(() => formGol(azi))
  const [arataMotiv, setArataMotiv] = useState(false)
  const [pendinte, setPendinte] = useState([])       // cereri cu rezultat necunoscut (registrul local al contului)
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState('')
  const [eroare, setEroare] = useState('')
  // cheia intenției din formular: se schimbă DOAR după un rezultat dovedit (salvat / găsit pe server) sau la „Renunță”; o cerere nelămurită cu
  // aceeași cheie poate fi verificată, retrimisă sau modificată fără risc de dublare (serverul compară cheia + conținutul)
  const cheie = useRef(null); if (!cheie.current) cheie.current = uuid()
  const [cheieForm, setCheieForm] = useState(() => cheie.current)   // copia pentru randare (blocarea formularului)
  const seteazaCheie = k => { cheie.current = k; setCheieForm(k) }
  const verificari = useRef(new Map())   // L24 (r2): numărul de ordine al verificării pe fiecare cheie; doar cea mai nouă își aplică rezultatul
  // r3 (Jakarinos r2 P1): cheile nelămurite ținute ȘI în memorie — dacă marcajul din browser nu se poate scrie, refuzul unei retrimiteri tot nu
  // scoate cererea (marcajul persistent servește reîncărcarea; la deschidere orice intrare găsită intră aici, oricum ar fi marcată)
  const nelamurite = useRef(new Set())
  const eNelamurita = k => nelamurite.current.has(k) || T.intrare(storage, k)?.ambiguu === true
  const gen = useRef(null); if (!gen.current) gen.current = ultimulCastiga()
  const viu = useRef(true)
  const ocupat = useRef(false)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current.invalideaza() } }, [])

  const incarca = useCallback(async () => {
    const g = gen.current.nou()
    setEroareLista('')
    try {
      const [r, t] = await Promise.all([
        toate(() => client.from('logistica_rezervoare').select('id, nume, tip, activ, stoc_curent_litri, capacitate_litri')),
        toate(() => client.from('logistica_transferuri_rezervor').select(T.COLOANE_TRANSFER)),
      ])
      if (!gen.current.curent(g)) return
      setRez(r); setLista(T.ordoneazaTransferuri(t))
    } catch (e) { if (gen.current.curent(g)) { setEroareLista(textEroare(e)); setLista(l => l || []) } }   // eroarea NU e „nicio înregistrare” (L18)
  }, [client])
  useEffect(() => { incarca() }, [incarca])
  useEffect(() => {
    let ok = true
    ;(async () => {
      try {
        const g = (await client.auth?.getUser?.()) || {}
        if (g.error) throw g.error
        const id = g.data?.user?.id || null
        if (!ok) return
        setUid(id)
        setDrept(id ? !!(await areDreptScriere(client)) : false)
      } catch (e) { if (ok) { setUid(null); setEroareDrept(`Nu am putut verifica dreptul de scriere (formularul lipsește): ${e?.message || e}`) } }
    })()
    return () => { ok = false }
  }, [client])

  // ── registrul local: cererile nelămurite ale contului se reconciliază la deschidere (citire pe cheie) ──
  const citestePeCheie = useCallback(async k => {
    const r = await client.from('logistica_transferuri_rezervor').select(T.COLOANE_TRANSFER).eq('cheie', k)
    if (r?.error || !Array.isArray(r?.data)) return { eroare: r?.error?.message || 'răspuns fără listă' }
    return { rand: r.data[0] || null }
  }, [client])
  const dupaSucces = useCallback((rezultat, text) => {
    seteazaCheie(uuid())
    setForm(f => formGol(f.data || azi)); setArataMotiv(false)
    setMesaj(text + (rezultat?.depaseste_capacitate ? ' Atenție: destinația a trecut peste capacitate.' : ''))
    incarca(); onChanged?.()
  }, [azi, incarca, onChanged])
  // rezultatul unei trimiteri (sau al unei verificări), lămurit pe server prin citirea pe cheie:
  //   găsit + identic = salvat; găsit + alt conținut = cheia e a altui transfer; negăsit + refuz cert = scos din registru DOAR dacă cererea n-a fost
  //   niciodată nelămurită (r2, Jakarinos P1: refuzul unei RETRIMITERI nu dovedește că originalul nu mai ajunge); altfel rămâne nelămurită
  const lamureste = useCallback(async (intr, clasa) => {
    const p = intr.payload, k = p.p_cheie
    const nr = (verificari.current.get(k) || 0) + 1
    verificari.current.set(k, nr)
    if (clasa?.tip === 'necunoscut') { nelamurite.current.add(k); T.marcheazaAmbiguu(storage, k) }   // marcajul persistent poate eșua: memoria rămâne
    const r = await citestePeCheie(k)
    if (!viu.current || verificari.current.get(k) !== nr) return   // a pornit între timp o verificare / trimitere mai nouă pe aceeași cheie: ea decide
    const actualizeaza = () => setPendinte(T.citesteInZbor(storage, uid))
    if (r.eroare) {
      actualizeaza()
      setEroare(`Nu se știe dacă transferul s-a salvat (${clasa?.motiv || r.eroare}). Cererea rămâne cu aceeași cheie: verifică din nou, retrimite sau modific-o — nu se poate dubla.`)
      return
    }
    if (r.rand) {
      T.stergeInZbor(storage, k); nelamurite.current.delete(k); actualizeaza()
      if (T.potrivesteRand(r.rand, p, uid)) {
        if (k === cheie.current) dupaSucces(null, `Transferul ${r.rand.numar_aviz} e înregistrat.`)
        else { setMesaj(`Transferul ${r.rand.numar_aviz} e înregistrat.`); incarca(); onChanged?.() }
      } else {
        if (k === cheie.current) seteazaCheie(uuid())
        setEroare(`Cheia cererii aparține transferului ${r.rand.numar_aviz}, salvat cu alt conținut: verifică lista înainte de orice reintroducere.`); incarca()
      }
      return
    }
    const ramane = eNelamurita(k)
    if (clasa && (clasa.tip === 'refuz' || clasa.tip === 'drept')) {
      if (!ramane) T.stergeInZbor(storage, k)
      actualizeaza()
      if (T.CODURI_CER_MOTIV.has(clasa.cod)) setArataMotiv(true)
      setEroare(clasa.mesaj + (ramane ? ' O cerere anterioară cu aceeași cheie e încă nelămurită: rămâne în evidență (verifică, modific-o sau retrimite — cu aceeași cheie nu se poate dubla).' : ''))
      if (clasa.cod === 'STOC_INSUFICIENT' || clasa.cod === 'STOC_NECUNOSCUT' || clasa.cod === 'REZERVOR_INACTIV') incarca()
      return
    }
    actualizeaza()
    setEroare(`Nu se știe dacă transferul s-a salvat${clasa?.motiv ? ` (${clasa.motiv})` : ''}: pe server nu apare încă. Cererea rămâne cu aceeași cheie: verifică din nou, retrimite sau modific-o — nu se poate dubla.`)
  }, [citestePeCheie, storage, uid, dupaSucces, incarca, onChanged])

  useEffect(() => {
    if (uid === undefined) return
    // ce a rămas în registru de la o deschidere anterioară e, prin definiție, nelămurit (poate fi încă în drum spre server)
    const p = T.citesteInZbor(storage, uid)
    for (const x of p) { nelamurite.current.add(x.payload.p_cheie); T.marcheazaAmbiguu(storage, x.payload.p_cheie) }
    setPendinte(T.citesteInZbor(storage, uid))
    if (p.length) (async () => { for (const x of p) { if (!viu.current) return; await lamureste(x, null) } })()
  }, [uid])   // eslint-disable-line react-hooks/exhaustive-deps

  const trimite = async intr => {
    const k = intr.payload.p_cheie
    verificari.current.set(k, (verificari.current.get(k) || 0) + 1)   // o verificare mai veche a acestei chei nu mai decide nimic
    let res
    try { res = await client.rpc('fn_logistica_transfer_rezervor', intr.payload) } catch (e) { res = { data: null, error: { message: e?.message || String(e) }, status: 0 } }
    if (!viu.current) return   // fereastra s-a închis: cererea rămâne în registrul local și se lămurește la următoarea deschidere
    const c = T.clasificaRaspuns(res)
    if (c.tip === 'ok') {
      verificari.current.set(k, (verificari.current.get(k) || 0) + 1)
      T.stergeInZbor(storage, k); nelamurite.current.delete(k)
      setPendinte(T.citesteInZbor(storage, uid))
      if (k === cheie.current) dupaSucces(c.rezultat, `Transferul ${c.rezultat.numar_aviz} s-a înregistrat${c.rezultat.deja ? ' (era deja salvat)' : ''}.`)
      else { setMesaj(`Transferul ${c.rezultat.numar_aviz} e înregistrat.`); incarca(); onChanged?.() }
      return
    }
    await lamureste(intr, c)
  }
  const ruleaza = async f => {
    if (ocupat.current) return
    ocupat.current = true; setLucru(true); setEroare(''); setMesaj('')
    try { await f() } catch (e) { if (viu.current) setEroare(textEroare(e)) } finally { ocupat.current = false; if (viu.current) setLucru(false) }
  }

  const eligibile = useMemo(() => T.rezervoareEligibile(rez), [rez])
  const v = useMemo(() => T.valideazaTransfer(form, eligibile, azi), [form, eligibile, azi])
  // formularul se blochează doar cât există o cerere nelămurită CU ALTĂ CHEIE (cea cu cheia formularului se poate verifica / retrimite / modifica)
  const blocat = pendinte.some(x => x.payload.p_cheie !== cheieForm)
  const set = (k, val) => setForm(f => ({ ...f, [k]: val }))
  const numeRez = id => (rez || []).find(r => r.id === id)?.nume || `rezervor #${id}`

  const inregistreaza = () => ruleaza(async () => {
    if (blocat) return
    if (!v.ok) { if (v.necesitaMotiv) setArataMotiv(true); setEroare(v.erori.join(' ')); return }
    const src = eligibile.find(r => String(r.id) === String(form.sursa)), dst = eligibile.find(r => String(r.id) === String(form.destinatie))
    const q = T.payloadTransfer(cheie.current, form).p_cantitate
    const text = `Transferi ${fmtL(q)} L din ${src.nume} în ${dst.nume}, cu data ${dataRo(form.data)}?\n\n`
      + `${src.nume}: ${stocText(src)} → ${v.stocSursaDupa === null ? 'necunoscut' : fmtL(v.stocSursaDupa) + ' L'}\n`
      + `${dst.nume}: ${stocText(dst)} → ${v.stocDestDupa === null ? 'necunoscut' : fmtL(v.stocDestDupa) + ' L'}`
      + (v.avertismente.length ? `\n\n⚠️ ${v.avertismente.join('\n⚠️ ')}` : '')
    if (!window.confirm(text)) return
    const payload = T.payloadTransfer(cheie.current, form)
    try { T.scrieInZbor(storage, payload, uid) } catch (e) {
      setEroare(`Cererea nu se poate păstra în browser (${e?.message || e}), deci NU am trimis-o: fără ea, un răspuns pierdut n-ar mai putea fi verificat.`); return
    }
    setPendinte(T.citesteInZbor(storage, uid))
    await trimite({ payload })
  })
  const verifica = x => ruleaza(() => lamureste(x, null))
  const retrimite = x => ruleaza(() => trimite(x))
  // continuarea în formular: aceeași cheie (cererea originală și cea modificată nu pot exista amândouă: serverul refuză CHEIE_ALTA)
  const continua = x => { seteazaCheie(x.payload.p_cheie); setForm(T.formDinPayload(x.payload)); setArataMotiv(!!x.payload.p_motiv_stoc); setEroare(''); setMesaj('') }
  const renunta = x => {
    if (!window.confirm('Scoți cererea nelămurită din evidența acestui browser?\n\nDacă ea ajunge totuși la server, transferul va apărea în listă: verifică lista înainte să-l reintroduci.')) return
    T.stergeInZbor(storage, x.payload.p_cheie); nelamurite.current.delete(x.payload.p_cheie)
    setPendinte(T.citesteInZbor(storage, uid))
    if (x.payload.p_cheie === cheie.current) seteazaCheie(uuid())
  }
  const anuleaza = t => ruleaza(async () => {
    const m = window.prompt(`Anulezi transferul ${t.numar_aviz} (${fmtL(t.cantitate_litri)} L din ${numeRez(t.rezervor_sursa_id)} în ${numeRez(t.rezervor_destinatie_id)})?\nStocurile se întorc; rândul rămâne în listă, marcat anulat.\n\nMotivul (obligatoriu):`)
    if (m === null) return
    if (m.trim().length < T.MOTIV_MIN) { setEroare(T.MESAJ_COD.MOTIV_ANULARE_INVALID); return }
    const dst = (rez || []).find(r => r.id === t.rezervor_destinatie_id)
    const sd = T.stocSutimi(dst)
    if (sd !== null && sd - Math.round(Number(t.cantitate_litri) * 100) < 0
        && !window.confirm(`${dst.nume} are acum ${fmtL(sd / 100)} L: după anulare ajunge sub zero (${fmtL((sd - Math.round(Number(t.cantitate_litri) * 100)) / 100)} L). Continui?`)) return
    let res
    try { res = await client.rpc('fn_logistica_transfer_rezervor_anuleaza', { p_transfer: t.id, p_cheie: uuid(), p_motiv: m.trim() }) } catch (e) { res = { data: null, error: { message: e?.message || String(e) }, status: 0 } }
    if (!viu.current) return
    const c = T.clasificaRaspuns(res)
    if (c.tip === 'ok') setMesaj(`Transferul ${c.rezultat.numar_aviz} a fost anulat; stocurile s-au întors.${c.rezultat.destinatie_sub_zero ? ' Atenție: destinația e sub zero.' : ''}`)
    else if (c.tip === 'necunoscut') setEroare(`Nu se știe dacă anularea a trecut (${c.motiv}). Am reîncărcat lista: verifică starea rândului înainte să reîncerci (o a doua anulare e oricum refuzată).`)
    else setEroare(c.mesaj)
    incarca(); onChanged?.()
  })

  const inp = { ...S.input, padding: '7px 10px', fontSize: 13 }
  const lbl = { fontSize: 11, color: G.muted, fontWeight: 600, display: 'block', marginBottom: 3 }
  const th = { textAlign: 'left', fontSize: 11, color: G.muted, padding: '5px 6px', borderBottom: `1px solid ${G.border2}` }
  const td = { padding: '5px 6px', fontSize: 12, borderBottom: `1px solid ${G.border2}55`, verticalAlign: 'top' }
  const poateScrie = canEdit || drept
  const sursa = eligibile.find(r => String(r.id) === String(form.sursa)), dest = eligibile.find(r => String(r.id) === String(form.destinatie))

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 300, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 16px', overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} style={{ ...S.card, padding: 22, width: '100%', maxWidth: 900, boxShadow: '0 20px 80px rgba(0,0,0,.6)', borderTop: `3px solid ${G.blue}` }} className="fi" data-test="transfer-modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, paddingBottom: 12, borderBottom: `1px solid ${G.border}` }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, color: G.text, marginBottom: 4 }}>⇄ Transfer între rezervoare</div>
            <div style={{ fontSize: 12, color: G.muted }}>Motorina mutată dintr-un rezervor propriu în altul: scade din sursă, crește în destinație, cu aviz intern de transfer (TR-an-număr).</div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 22, cursor: 'pointer', padding: 4 }}>×</button>
        </div>

        {eroareDrept && <div style={{ padding: '8px 10px', marginBottom: 10, background: G.redDim, border: `1px solid ${G.red}55`, borderRadius: 8, fontSize: 12, color: G.text }} data-test="transfer-eroare-drept">{eroareDrept}</div>}
        {mesaj && <div style={{ padding: '8px 10px', marginBottom: 10, background: G.greenDim, border: `1px solid ${G.green}55`, borderRadius: 8, fontSize: 13, color: G.text }} data-test="transfer-mesaj">✓ {mesaj}</div>}
        {eroare && <div style={{ padding: '8px 10px', marginBottom: 10, background: G.redDim, border: `1px solid ${G.red}55`, borderRadius: 8, fontSize: 13, color: G.text }} data-test="transfer-eroare">{eroare}</div>}

        {pendinte.length > 0 && (
          <div style={{ padding: '10px 12px', marginBottom: 12, background: G.yellowDim, border: `1px solid ${G.yellow}66`, borderRadius: 8, fontSize: 12, color: G.text }} data-test="transfer-nelamurit">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>⚠️ Cereri de transfer al căror rezultat nu se știe încă{blocat ? ' (formularul e blocat până se lămuresc sau continui una dintre ele)' : ''}</div>
            {pendinte.map(x => (
              <div key={x.payload.p_cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }} data-test="transfer-nelamurit-rand">
                <span>{fmtL(x.payload.p_cantitate)} L din {numeRez(x.payload.p_sursa)} în {numeRez(x.payload.p_destinatie)}, {dataRo(x.payload.p_data)}{x.payload.p_cheie === cheieForm ? ' (cererea din formular)' : ''}</span>
                {x.payload.p_cheie !== cheieForm && <button style={{ ...S.btnS, padding: '3px 8px', fontSize: 11 }} disabled={lucru} onClick={() => continua(x)} data-test="transfer-continua">Continuă în formular</button>}
                <button style={{ ...S.btnS, padding: '3px 8px', fontSize: 11 }} disabled={lucru} onClick={() => verifica(x)} data-test="transfer-verifica">Verifică din nou</button>
                <button style={{ ...S.btnS, padding: '3px 8px', fontSize: 11 }} disabled={lucru} onClick={() => retrimite(x)} data-test="transfer-retrimite">Retrimite aceeași cerere</button>
                <button style={{ ...S.btnS, padding: '3px 8px', fontSize: 11, color: G.muted }} disabled={lucru} onClick={() => renunta(x)} data-test="transfer-renunta">Renunță</button>
              </div>
            ))}
          </div>
        )}

        {poateScrie && uid && (
          <div style={{ border: `1px solid ${G.border2}`, borderRadius: 10, padding: 12, marginBottom: 14 }} data-test="transfer-form">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              <label><span style={lbl}>Din rezervorul (sursă)</span>
                <select style={inp} value={form.sursa} disabled={blocat || lucru} onChange={e => set('sursa', e.target.value)} data-test="transfer-sursa">
                  <option value="">— alege —</option>
                  {eligibile.map(r => <option key={r.id} value={r.id}>{r.nume} ({stocText(r)})</option>)}
                </select></label>
              <label><span style={lbl}>În rezervorul (destinație)</span>
                <select style={inp} value={form.destinatie} disabled={blocat || lucru} onChange={e => set('destinatie', e.target.value)} data-test="transfer-destinatie">
                  <option value="">— alege —</option>
                  {eligibile.map(r => <option key={r.id} value={r.id}>{r.nume} ({stocText(r)})</option>)}
                </select></label>
              <label><span style={lbl}>Cantitate (litri)</span>
                <input style={inp} type="number" min="0" step="0.01" inputMode="decimal" value={form.litri} disabled={blocat || lucru} onChange={e => set('litri', e.target.value)} placeholder="ex: 1500" data-test="transfer-litri" /></label>
              <label><span style={lbl}>Data transferului</span>
                <input style={inp} type="date" max={azi} min={T.DATA_MIN} value={form.data} disabled={blocat || lucru} onChange={e => set('data', e.target.value)} data-test="transfer-data" /></label>
            </div>
            <label style={{ display: 'block', marginTop: 10 }}><span style={lbl}>Observații (opțional)</span>
              <input style={inp} value={form.observatii} maxLength={T.OBS_MAX} disabled={blocat || lucru} onChange={e => set('observatii', e.target.value)} placeholder="ex: mutat cu cisterna, șofer …" data-test="transfer-observatii" /></label>
            {(arataMotiv || v.necesitaMotiv) && (
              <label style={{ display: 'block', marginTop: 10 }}><span style={{ ...lbl, color: G.orange }}>Motiv (obligatoriu: {v.stocNecunoscut ? 'stocul sursei nu e cunoscut' : 'stocul sursei e mai mic decât cantitatea'})</span>
                <input style={inp} value={form.motiv} maxLength={T.MOTIV_MAX} disabled={blocat || lucru} onChange={e => set('motiv', e.target.value)} placeholder="ex: stocul din aplicație e greșit, măsurat cu ruleta: 2.300 L" data-test="transfer-motiv" /></label>
            )}
            {sursa && dest && sursa.id !== dest.id && T.payloadTransfer('x', form).p_cantitate > 0 && (
              <div style={{ marginTop: 10, padding: '8px 10px', background: G.bg, border: `1px solid ${G.border2}`, borderRadius: 8, fontSize: 12, color: G.muted }} data-test="transfer-previzualizare">
                {sursa.nume}: {stocText(sursa)} → <strong style={{ color: G.text }}>{v.stocSursaDupa === null ? 'necunoscut' : `${fmtL(v.stocSursaDupa)} L`}</strong>
                {' · '}{dest.nume}: {stocText(dest)} → <strong style={{ color: G.text }}>{v.stocDestDupa === null ? 'necunoscut' : `${fmtL(v.stocDestDupa)} L`}</strong>
                {v.avertismente.map(a => <div key={a} style={{ color: G.orange, marginTop: 4 }} data-test="transfer-avertisment">⚠️ {a}</div>)}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button onClick={inregistreaza} disabled={blocat || lucru || rez === null} style={{ ...S.btnP, opacity: blocat || lucru ? 0.6 : 1, cursor: lucru ? 'wait' : 'pointer' }} data-test="transfer-trimite">
                {lucru ? '⏳ Se salvează…' : '⇄ Înregistrează transferul'}
              </button>
            </div>
          </div>
        )}

        <div style={{ fontSize: 13, fontWeight: 700, color: G.text, marginBottom: 6 }}>Transferuri înregistrate</div>
        {eroareLista && <div style={{ padding: '8px 10px', marginBottom: 8, background: G.redDim, border: `1px solid ${G.red}55`, borderRadius: 8, fontSize: 12, color: G.text }} data-test="transfer-eroare-lista">Lista nu s-a putut citi: {eroareLista}</div>}
        {lista === null && !eroareLista && <div style={{ fontSize: 12, color: G.muted }}>Se încarcă…</div>}
        {lista && !eroareLista && lista.length === 0 && <div style={{ fontSize: 12, color: G.muted }} data-test="transfer-gol">Niciun transfer înregistrat.</div>}
        {lista && lista.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }} data-test="transfer-lista">
              <thead><tr><th style={th}>Aviz</th><th style={th}>Data</th><th style={th}>Din → În</th><th style={{ ...th, textAlign: 'right' }}>Litri</th><th style={th}>Detalii</th><th style={th}>Stare</th>{poateScrie && <th style={th} />}</tr></thead>
              <tbody>{lista.map(t => {
                const anulat = !!t.anulat_la
                return (
                  <tr key={t.id} style={{ opacity: anulat ? 0.6 : 1 }} data-test="transfer-rand">
                    <td style={{ ...td, fontWeight: 700, whiteSpace: 'nowrap' }}>{t.numar_aviz}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{dataRo(t.data_transfer)}</td>
                    <td style={td}>{numeRez(t.rezervor_sursa_id)} → {numeRez(t.rezervor_destinatie_id)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', textDecoration: anulat ? 'line-through' : 'none' }}>{fmtL(t.cantitate_litri)}</td>
                    <td style={{ ...td, color: G.muted }}>
                      {t.observatii && <div>{t.observatii}</div>}
                      {t.motiv_stoc && <div style={{ color: G.orange }}>Motiv stoc: {t.motiv_stoc}</div>}
                      <div style={{ fontSize: 11 }}>de {t.creat_de_nume || '—'}</div>
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{anulat
                      ? <span style={{ color: G.red }} data-test="transfer-anulat" title={t.motiv_anulare || ''}>Anulat {t.anulat_de_nume ? `de ${t.anulat_de_nume}` : ''}<div style={{ fontSize: 11, color: G.muted, whiteSpace: 'normal' }}>{t.motiv_anulare}</div></span>
                      : <span style={{ color: G.green }}>Activ</span>}</td>
                    {poateScrie && <td style={td}>{!anulat && <button style={{ ...S.btnS, padding: '3px 8px', fontSize: 11, color: G.red }} disabled={lucru} onClick={() => anuleaza(t)} data-test="transfer-anuleaza">Anulează</button>}</td>}
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
        <div style={{ fontSize: 11, color: G.muted, marginTop: 10, lineHeight: 1.5 }}>
          Stocul sursei mai mic decât cantitatea (sau necunoscut) cere un motiv scris, păstrat pe transfer. Depășirea capacității destinației e doar semnalată.
          Anularea întoarce ambele stocuri; transferul rămâne în listă, cu cine, când și de ce l-a anulat.
        </div>
      </div>
    </div>
  )
}
