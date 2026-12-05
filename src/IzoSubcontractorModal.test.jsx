import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { excelTest, fisier } from './izoSubcontractor.testutil.js'

const st=vi.hoisted(()=>({uploads:[],calls:[],files:{},response:null,wait:null,uploadError:false,downloadAlt:null}))
vi.mock('./lib/supabase.js',()=>({supabase:{
  auth:{getUser:async()=>({data:{user:{id:'u1'}},error:null})},
  rpc:async(name,p)=>{st.calls.push([name,p]); if(st.wait) await st.wait; return st.response || {data:{cheie:p.p_cheie,pachet_id:12,marcaj_id:9,nr_randuri:p.p_randuri?.length||1,cod_document:'REAL_00027_rev_2'},error:null,status:200}},
  // uploadError = obiectul s-a scris, dar răspunsul spune eroare (ex. „există deja” la reluare); downloadAlt = în arhivă e alt conținut
  storage:{from:bucket=>({upload:async(p,file,options)=>{st.uploads.push([bucket,p,options]); st.files[p]=file; return {error:st.uploadError?{message:'The resource already exists'}:null}},
    download:async p=>({data:st.downloadAlt||st.files[p],error:null})})},
}}))
import IzoSubcontractorModal from './IzoSubcontractorModal.jsx'
import IzoSubcontractorMarcaj from './IzoSubcontractorMarcaj.jsx'
let JSDOM
for(const s of [import.meta.url,process.env.REDARI_JSDOM_DIR&&path.join(process.env.REDARI_JSDOM_DIR,'package.json')].filter(Boolean)) {
  try {JSDOM=createRequire(s)('jsdom').JSDOM;break}catch{/* următoarea sursă */}
}
if(!JSDOM) console.warn('SĂRIT: PR6 UI necesită REDARI_JSDOM_DIR=<director cu jsdom>')
const dom=JSDOM?describe:describe.skip
const cleanup=[]
afterEach(()=>{while(cleanup.length)cleanup.pop()()})
async function mount(Component=IzoSubcontractorModal,props={}) {
  const j=new JSDOM('<div id="root"></div>',{url:'https://test.invalid'})
  const old={window:globalThis.window,document:globalThis.document,localStorage:globalThis.localStorage}
  Object.assign(globalThis,{window:j.window,document:j.window.document,localStorage:j.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true})
  const {createRoot}=await import('react-dom/client'),{act}=await import('react')
  const root=createRoot(document.getElementById('root'))
  const success=vi.fn(),close=vi.fn()
  let mounted=true
  const render=async({key,...p}={})=>{await act(async()=>{root.render(<Component key={key} proiectId={1} tronson={{id:10,cod:'T1'}} onClose={close} onSuccess={success} {...props} {...p}/>)}); await flush()}
  const flush=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,15))})}
  const unmount=()=>{if(mounted){act(()=>root.unmount());mounted=false}}
  cleanup.push(()=>{unmount();Object.assign(globalThis,old);j.window.close()})
  const field=s=>document.querySelector(`[aria-label="${s}"]`)
  const text=()=>document.body.textContent
  const button=s=>[...document.querySelectorAll('button')].find(x=>x.textContent===s)
  const value=async(s,v)=>{await act(async()=>{const el=field(s);Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new j.window.Event('input',{bubbles:true}));el.dispatchEvent(new j.window.Event('change',{bubbles:true}))});await flush()}
  const file=async(s,f)=>{await act(async()=>{Object.defineProperty(field(s),'files',{configurable:true,value:[f]});field(s).dispatchEvent(new j.window.Event('change',{bubbles:true}))});await flush()}
  const click=async s=>{await act(async()=>button(s).click());await flush()}
  st.uploads=[];st.calls=[];st.files={};st.response=null;st.wait=null;st.uploadError=false;st.downloadAlt=null
  await render()
  return {j,render,unmount,flush,field,text,button,value,file,click,success,close}
}
async function complete(e) {
  await e.value('Cod document real','REAL_00027');await e.value('Revizie','2');await e.value('Subcontractor','Firma')
  await e.file('PDF aprobat',fisier('aprobat.pdf','%PDF test'));await e.file('Centralizator Excel',excelTest())
}
dom('PR6 — ecran real cu client fals',()=>{
  it('preview existent, două uploaduri fără upsert, un singur RPC atomic',async()=>{
    const e=await mount();await complete(e)
    expect(e.text()).toContain('1 rânduri');expect(e.text()).toContain('S1')
    await e.click('Creează pachetul integral')
    expect(st.uploads).toHaveLength(2); expect(st.uploads.every(u=>u[0]==='izo-sud-doc'&&u[2].upsert===false)).toBe(true)
    expect(st.calls).toHaveLength(1);expect(st.calls[0][0]).toBe('fn_sud_subcontr_pachet_creeaza')
    expect(st.calls[0][1].p_randuri[0].serie_unica).toBe('S1')
    expect(e.success).toHaveBeenCalledOnce();expect(localStorage.length).toBe(0)
  })
  it('5xx păstrează cheia/payloadul până la rezultat cert; după remontare reia RPC fără uploaduri',async()=>{
    const e=await mount();await complete(e);st.response={status:503,error:{message:'gateway'}}
    await e.click('Creează pachetul integral')
    const original=st.calls[0][1],saved=localStorage.getItem('izo-subcontr-v1:u1:1:10')
    expect(saved).toContain(original.p_cheie);expect(e.success).not.toHaveBeenCalled()
    await e.click('Reia verificarea');expect(st.calls[1][1]).toEqual(original);expect(st.uploads).toHaveLength(2)
    e.unmount()
    const e2=await mount();localStorage.setItem('izo-subcontr-v1:u1:1:10',saved)
    // Efectul citește intenția la montare; remontează cu alt key, fără a înlocui storage-ul browserului.
    await e2.render({key:'reluare'})
    expect(e2.text()).toContain('rezultat de verificat')
    await e2.click('Reia verificarea')
    expect(st.calls[0][1]).toEqual(original);expect(st.uploads).toHaveLength(0);expect(e2.success).toHaveBeenCalledOnce()
  })
  it('refuz SQL cert afișează eroare și eliberează intenția; nu declară succes',async()=>{
    const e=await mount();await complete(e);st.response={status:400,error:{code:'22023',message:'cod nereprezentabil'}}
    await e.click('Creează pachetul integral')
    expect(e.text()).toContain('Import refuzat integral');expect(e.success).not.toHaveBeenCalled();expect(localStorage.length).toBe(0)
  })
  it('fără intenție salvată durabil nu începe nici uploadul (quota storage local)',async()=>{
    const e=await mount();await complete(e)
    const spy=vi.spyOn(e.j.window.Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota locală')})
    await e.click('Creează pachetul integral')
    expect(e.text()).toContain('quota locală');expect(st.uploads).toHaveLength(0);expect(st.calls).toHaveLength(0)
    spy.mockRestore()
  })
  it('upload cu eroare: obiectul din arhivă cu ACELAȘI SHA = continuă (fără upsert, aceeași cale); alt conținut = oprire, fără RPC, intenția rămâne',async()=>{
    const e=await mount();await complete(e);st.uploadError=true
    await e.click('Creează pachetul integral')
    expect(st.uploads).toHaveLength(2);expect(st.uploads.every(u=>u[2].upsert===false&&u[1].split('/').slice(0,2).join('/')==='1/10')).toBe(true)
    expect(st.calls).toHaveLength(1);expect(e.success).toHaveBeenCalledOnce()
    const e2=await mount();await complete(e2);st.uploadError=true;st.downloadAlt=fisier('alt.pdf','%PDF altceva')
    await e2.click('Creează pachetul integral')
    expect(st.calls).toHaveLength(0);expect(e2.text()).toContain('Încărcarea nu este confirmată')
    expect(localStorage.getItem('izo-subcontr-v1:u1:1:10')).toContain('"faza":"upload"')
    expect(e2.button('Reia încărcarea')).toBeTruthy()
  })
  it('42501 la RPC nu dovedește „nimic scris”: intenția rămâne; renunțarea locală cere confirmare și nu cheamă serverul',async()=>{
    const e=await mount();await complete(e);st.response={status:403,error:{code:'42501',message:'sud: fara drept de scriere pe proiect'}}
    await e.click('Creează pachetul integral')
    expect(e.text()).not.toContain('refuzat integral');expect(localStorage.getItem('izo-subcontr-v1:u1:1:10')).toContain('"faza":"rpc"')
    const apeluri=st.calls.length
    await e.click('Renunță la intenția locală');expect(localStorage.getItem('izo-subcontr-v1:u1:1:10')).not.toBeNull()
    await e.click('Confirm: renunț la intenția locală')
    expect(localStorage.getItem('izo-subcontr-v1:u1:1:10')).toBeNull();expect(st.calls).toHaveLength(apeluri)
    expect(e.text()).toContain('Reîncarcă lista pachetelor')
  })
  it('refuz cu numărul rândului trimis → mesajul arată rândul din Excel',async()=>{
    const e=await mount();await complete(e);st.response={status:400,error:{code:'22023',message:'sud: randul 1 are tipuri / valori invalide'}}
    await e.click('Creează pachetul integral')
    expect(e.text()).toContain('rândul 14 din Excel')
  })
  it('un rezultat vechi de Excel nu înlocuiește selecția nouă',async()=>{
    const e=await mount();let resolve;const old=excelTest();old.arrayBuffer=()=>new Promise(r=>{resolve=r})
    await e.file('Centralizator Excel',old)
    await e.file('Centralizator Excel',fisier('gresit.pdf','bad'))
    await resolve(await excelTest().arrayBuffer());await e.flush()
    expect(e.text()).toContain('Alege un Excel');expect(e.text()).not.toContain('1 rânduri')
  })
  it('dublu click + închidere în timpul RPC nu aplică rezultat pe componentă demontată',async()=>{
    const e=await mount();await complete(e);let release;st.wait=new Promise(r=>{release=r})
    // click() se încheie înainte de răspuns, RPC-ul rămâne în așteptare.
    await e.click('Creează pachetul integral')
    e.button('Se verifică…').click();expect(st.calls).toHaveLength(1)
    const saved=localStorage.getItem('izo-subcontr-v1:u1:1:10');e.unmount();release();await e.flush()
    expect(e.success).not.toHaveBeenCalled();expect(localStorage.getItem('izo-subcontr-v1:u1:1:10')).toBe(saved)
  })
  it('marcaj vizibil și retragere prin versiune + motiv',async()=>{
    const changed=vi.fn(),e=await mount(IzoSubcontractorMarcaj,{marcaj:{id:9,versiune:3,subcontractor:'Firma'},onChanged:changed})
    expect(e.text()).toContain('Subcontractor · PDF aprobat · Firma')
    await e.click('Retrage marcajul');await e.value('Motiv retragere marcaj','Corectare')
    await e.click('Confirmă retragerea')
    expect(st.calls).toEqual([['fn_sud_subcontr_retrage',{p_id:9,p_versiune:3,p_motiv:'Corectare'}]])
    expect(changed).toHaveBeenCalledOnce()
  })
})
