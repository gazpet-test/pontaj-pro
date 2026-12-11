import React, { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { citesteCorectura, poateDecide, construiesteDecizie, statusDupaDecizie, amprentaCorectura } from './lib/tichetCorectura.js'

const G = { border:'#30363D', text:'#E6EDF3', muted:'#8B949E', green:'#3FB950', red:'#F85149', surface:'#161B22' }
const etichete = { ore:'Ore lucrate', diurna:'Diurna', supliment_hrana:'Supliment hrana', zi_stearsa:'Zi stearsa', zi_adaugata:'Zi adaugata', norma:'Norma' }

export default function TichetCorecturaPontaj({ tichet, profile, onDecis, show }) {
  const [lucreaza, setLucreaza] = useState(false)
  // reîncărcarea după un rezultat ambiguu a eșuat: deciziile rămân blocate până la o citire reușită (Jak #1375 r1 P2)
  const [nereconciliat, setNereconciliat] = useState(false)
  const stare = useRef({ montat:false, id:tichet?.id, generatie:0, ocupat:false })
  if (stare.current.id !== tichet?.id) {
    stare.current.id = tichet?.id
    stare.current.generatie++
    stare.current.ocupat = false
  }
  useEffect(() => {
    stare.current.montat = true
    return () => { stare.current.montat = false; stare.current.generatie++ }
  }, [])
  useEffect(() => { setLucreaza(false); setNereconciliat(false) }, [tichet?.id])
  // orice eșec al reîncărcării (false, null = depășită de altă citire, excepție) păstrează blocajul până la o citire reușită (Jak #1375 r2 P1)
  const reincarca = async (curent) => {
    let ok = false
    try { ok = (await onDecis()) === true } catch (_) { ok = false }
    if (curent()) setNereconciliat(!ok)
    return ok
  }

  const r = citesteCorectura(tichet?.metadata)
  const decide = async (valoare) => {
    if (stare.current.ocupat) return
    let motiv = null
    if (valoare === 'respins') {
      motiv = window.prompt('Motivul respingerii (minim 3 caractere):')
      if (motiv == null || !motiv.trim()) return
    }
    const id = tichet.id
    // ce a VĂZUT ownerul la click (Jak #1375 r1 P1): decizia e valabilă doar pentru exact această previzualizare
    const vazut = amprentaCorectura(r.ok ? r.corectura : null)
    const generatie = stare.current.generatie
    const curent = () => stare.current.montat && stare.current.id === id && stare.current.generatie === generatie
    stare.current.ocupat = true
    setLucreaza(true)
    try {
      const { data: row, error: eroareCitire } = await supabase.from('tichete').select('id,status,metadata,updated_at').eq('id', id).maybeSingle()
      if (!curent()) return
      if (eroareCitire) { show(eroareCitire.message, 'error'); return }
      const proaspat = citesteCorectura(row?.metadata)
      if (!row || !proaspat.ok || !poateDecide({ profil:profile, tichet:row, corectura:proaspat.corectura }) || amprentaCorectura(proaspat.corectura) !== vazut) {
        show('Corecturile s-au schimbat intre timp; verifica-le din nou inainte sa decizi.', 'warn')
        await reincarca(curent)
        return
      }
      const d = construiesteDecizie({ metadataCurenta:row.metadata, valoare, profil:profile, motiv, acum:new Date().toISOString() })
      if (!d.ok) { show(d.motiv, 'error'); return }
      const { data, error } = await supabase.from('tichete').update({ status:statusDupaDecizie(valoare), metadata:d.metadata }).eq('id', id).eq('status', 'in_analiza').eq('updated_at', row.updated_at).select('id')
      if (!curent()) return
      if (error) {
        show('Decizia NU s-a salvat sigur: ' + error.message + '. Reincarc.', 'error')
        await reincarca(curent)
        return
      }
      if (!data?.length) {
        show('Tichetul s-a schimbat intre timp; nimic salvat. Reincarc.', 'warn')
        await reincarca(curent)
        return
      }
      show(valoare === 'aprobat' ? 'Corecturile au fost aprobate. Le aplica echipa ERP.' : 'Corecturile au fost respinse.', 'success')
      await reincarca(curent)
    } catch (error) {
      if (!curent()) return
      show('Decizia NU s-a salvat sigur: ' + (error?.message || 'Eroare de retea') + '. Reincarc.', 'error')
      await reincarca(curent)
    } finally {
      if (curent()) { stare.current.ocupat = false; setLucreaza(false) }
    }
  }

  if (r.motiv === 'lipsa') return null
  if (!r.ok) return <div style={{ border:`1px solid ${G.red}`, color:G.red, padding:12 }}>Previzualizarea corecturilor e invalida: {r.motiv}</div>
  const { corectura } = r
  const decizie = corectura.decizie
  const celula = { padding:'6px 8px', borderBottom:`1px solid ${G.border}`, textAlign:'left' }
  return <section style={{ background:G.surface, border:`1px solid ${G.border}`, color:G.text, padding:12, marginBottom:12 }}>
    <h3>Corecturi de pontaj - de aprobat</h3>
    <div style={{ overflowX:'auto' }}><table style={{ width:'100%', borderCollapse:'collapse' }}>
      <thead><tr>{['Angajat', 'Data', 'Ce se schimba', 'Inainte', 'Dupa'].map(x => <th key={x} style={celula}>{x}</th>)}</tr></thead>
      <tbody>{corectura.randuri.map((rand, i) => <tr key={i}>
        <td style={celula}>{rand.angajat}</td><td style={celula}>{rand.data.split('-').reverse().join('.')}</td>
        <td style={celula}>{etichete[rand.camp]}</td><td style={celula}>{rand.inainte}</td><td style={celula}>{rand.dupa}</td>
      </tr>)}</tbody>
    </table></div>
    {corectura.nota && <p style={{ color:G.muted }}>{corectura.nota}</p>}
    {decizie && <p><span style={{ color:decizie.valoare === 'aprobat' ? G.green : G.red }}>{decizie.valoare === 'aprobat' ? 'Aprobat' : 'Respins'}</span> de {decizie.de_nume} la {new Date(decizie.la).toLocaleString('ro-RO', { timeZone:'Europe/Bucharest' })}{decizie.motiv && ` — ${decizie.motiv}`}</p>}
    {nereconciliat && <div style={{ border:`1px solid ${G.red}`, color:G.red, padding:8, marginTop:8 }}>Starea tichetului nu s-a putut reincarca: decizia nu e disponibila pana la o reincarcare reusita. <button onClick={() => reincarca(() => stare.current.montat)}>Reincarca</button></div>}
    {!nereconciliat && poateDecide({ profil:profile, tichet, corectura }) && <div style={{ display:'flex', gap:8, marginTop:12 }}>
      <button disabled={lucreaza} onClick={() => decide('aprobat')}>Aprob</button>
      <button disabled={lucreaza} onClick={() => decide('respins')}>Resping</button>
    </div>}
  </section>
}
