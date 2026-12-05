import { describe,it,expect,vi } from 'vitest'
import { parseCentralizator, randCentralizator } from './lib/izoCentralizator.js'
import * as XLSX from 'xlsx-js-style'
import { aplicaIntentie, bazaCod, cheieCod, cheieLocala, citesteCentralizator, citesteMarcaje, intentiiLocale, mesajCuRandExcel, prefixLocal,
  pregatesteIntentie, randuriDeImportat, scrieIntentie, stergeIntentie, verificaIdentitateExcel, verificaLungimi } from './lib/izoSubcontractor.js'
import { workbook, fisier, excelTest } from './izoSubcontractor.testutil.js'

describe('PR6 — parser unic / identitate reală / intenție',()=>{
  it('parserul păstrează rândul complet, maparea nu trimite chei ale serverului',()=>{
    const p=parseCentralizator(workbook())
    expect(randCentralizator(p.rows[0])).toEqual({tip_rand:'teava',lot:null,serie_unica:'S1',tip:'L360',dimensiune:'610x8',sarja:null,lungime_m:12,
      sudura_cod:'T1S1',sudura_refacuta:false,sudura_sant_pending:false,pm_cod:null,pa_ut_cod:null,ut_cod:null,observatii:null,unghi_curba:null,import_metadata:null})
    expect(p.summary.revExcel).toBe(2)
  })
  it('strict nu pierde rânduri după goluri >360; refuză cantități ambigue și documente multiple',()=>{
    const p=parseCentralizator(workbook([{r:14,serie:'S1',cant:12},{r:400,serie:'S2',cant:10}]),{strict:true})
    expect(p.rows.filter(r=>r.tip_rand==='teava').map(r=>r.serie_unica)).toEqual(['S1','S2'])
    expect(()=>parseCentralizator(workbook([{r:14,serie:'S1',cant:'1,23'}]),{strict:true})).toThrow('ambiguă')
    expect(()=>parseCentralizator(workbook([{r:14,serie:'S1',cant:12,doc:'A'},{r:15,serie:'S2',cant:12,doc:'B'}]),{strict:true})).toThrow('mai multe')
    expect(()=>parseCentralizator(workbook([{r:14,serie:null,cant:null,tip:'',poz:1,obs:'DATE NECUNOSCUTE'}]),{strict:true})).toThrow('nerecunoscute')
    const tail=workbook([{r:14,serie:'S1',cant:12},{r:400,serie:null,cant:17,tip:'',poz:''}])
    expect(parseCentralizator(tail,{strict:true}).rows.at(-1).lungime_m).toBe(17)
    expect(()=>parseCentralizator(workbook([{r:14,serie:'S1',cant:0}]),{strict:true})).toThrow('cantitate')
  })
  it('Jak r1 P1: cantitatea BRUTĂ cu > 3 zecimale e refuzată în strict ÎNAINTEA rotunjirii (12.00001 / 12.000049 nu mai devin 12); importul obișnuit neschimbat',async()=>{
    for(const cant of [12.00001,12.000049,12.0005,'12.0001','12.3450'])
      expect(()=>parseCentralizator(workbook([{r:14,serie:'S1',cant,tronson:'T1'}]),{strict:true}),String(cant)).toThrow('mai mult de 3 zecimale')
    for(const [cant,asteptat] of [[12.345,12.345],[12.1,12.1],[0.001,0.001],['11.75',11.75],[100,100]])
      expect(parseCentralizator(workbook([{r:14,serie:'S1',cant,tronson:'T1'}]),{strict:true}).rows[0].lungime_m,String(cant)).toBe(asteptat)
    // calea obișnuită (fără strict) rămâne cea de pe main: rotunjire toFixed(4)
    expect(parseCentralizator(workbook([{r:14,serie:'S1',cant:12.00001}])).rows[0].lungime_m).toBe(12)
    // traseul complet al ecranului (fișier → citesteCentralizator strict) refuză, nu trimite 12
    const f=fisier('c.xlsx',XLSX.write(workbook([{r:14,serie:'S1',cant:12.00001,tronson:'T1'}]),{type:'array',bookType:'xlsx'}))
    await expect(citesteCentralizator(f,'T1')).rejects.toThrow('mai mult de 3 zecimale')
  })
  it('Jak r2 P1: celulele-eroare Excel (#DIV/0!, #VALUE!, #REF!, #NUM!, #N/A) și cantitatea TRUE / FALSE = refuz, probat prin fișier XLSX efectiv',async()=>{
    const fisierCu=celula=>{const w=workbook([{r:14,serie:'S1',cant:12,tronson:'T1'}]);Object.assign(w.Sheets.CENTRALIZATOR,celula)
      return fisier('c.xlsx',XLSX.write(w,{type:'array',bookType:'xlsx'}))}
    for(const [cod,text] of [[7,'#DIV/0!'],[15,'#VALUE!'],[23,'#REF!'],[36,'#NUM!'],[42,'#N/A']]) {
      const f=fisierCu({G14:{t:'e',v:cod,w:text}})
      // dovada că fișierul chiar conține eroarea: citit înapoi, celula e de tip 'e' cu codul numeric (ce ajungea înainte ca lungime)
      const c=XLSX.read(await f.arrayBuffer(),{type:'array'}).Sheets.CENTRALIZATOR.G14
      expect(c.t,text).toBe('e');expect(c.v,text).toBe(cod)
      await expect(citesteCentralizator(f,'T1'),text).rejects.toThrow('eroare Excel')
      // calea obișnuită (fără strict) rămâne cea de pe main
      expect(parseCentralizator(XLSX.read(await f.arrayBuffer(),{type:'array'})).rows[0].lungime_m,text).toBe(cod)
    }
    await expect(citesteCentralizator(fisierCu({L14:{t:'e',v:42,w:'#N/A'}}),'T1')).rejects.toThrow('coloana L: eroare Excel')
    for(const v of [true,false]) await expect(citesteCentralizator(fisierCu({G14:{t:'b',v}}),'T1'),String(v)).rejects.toThrow('valoare logică')
    expect((await citesteCentralizator(fisierCu({}),'T1')).rows[0].lungime_m).toBe(12)
  })
  it('Jak r3 P2: formula fără rezultat calculat salvat = refuz explicit (nu lungime lipsă), probat prin fișier XLSX efectiv; formula CU rezultat trece',async()=>{
    const fisierCu=celula=>{const w=workbook([{r:14,serie:'S1',cant:12,tronson:'T1',sudura:'T1S1'}]);Object.assign(w.Sheets.CENTRALIZATOR,celula)
      return fisier('c.xlsx',XLSX.write(w,{type:'array',bookType:'xlsx'}))}
    const f=fisierCu({G14:{t:'n',f:'6+6'}})
    // dovada defectului vechi: cu opțiunile implicite celula dispare și rândul ar pleca cu lungime_m = null
    const vechi=parseCentralizator(XLSX.read(await f.arrayBuffer(),{type:'array'}),{strict:true})
    expect(vechi.rows[0].tip_rand).toBe('teava');expect(vechi.rows[0].lungime_m).toBeNull()
    await expect(citesteCentralizator(f,'T1')).rejects.toThrow('formulă fără rezultat calculat (6+6)')
    await expect(citesteCentralizator(fisierCu({O14:{t:'s',f:'"SANT"&""'}}),'T1')).rejects.toThrow('coloana O: formulă fără rezultat')
    const calculat=await citesteCentralizator(fisierCu({G14:{t:'n',f:'6+6',v:12}}),'T1')
    expect(calculat.rows[0].lungime_m).toBe(12)
    // celulele goale formatate (stub-uri fără formulă) rămân goale, nu schimbă clasificarea
    const stub=await citesteCentralizator(fisierCu({F14:{t:'z'}}),'T1')
    expect(stub.rows.map(r=>r.tip_rand)).toEqual(['teava']);expect(stub.rows[0].sarja).toBeNull()
  })
  it('Jak r4 P2: formula MATRICEALĂ cu o celulă secundară fără rezultat = refuz (fișier XLSX efectiv); matricea complet calculată trece',async()=>{
    const fisierCu=celule=>{const w=workbook([{r:14,serie:'S1',cant:12,tronson:'T1'},{r:15,serie:'S2',cant:12,tronson:'T1'}]);Object.assign(w.Sheets.CENTRALIZATOR,celule)
      return fisier('c.xlsx',XLSX.write(w,{type:'array',bookType:'xlsx'}))}
    const f=fisierCu({G14:{t:'n',f:'ROW(G14:G15)',F:'G14:G15',v:14},G15:{t:'n',F:'G14:G15'}})
    // dovada scenariului: fără garda nouă payload-ul ar fi [14, null] (celula secundară lipsește la citire)
    const brut=XLSX.read(await f.arrayBuffer(),{type:'array',sheetStubs:true,cellFormula:true}).Sheets.CENTRALIZATOR
    expect(brut.G14.F).toBe('G14:G15');expect(brut.G15?.v).toBeUndefined()
    await expect(citesteCentralizator(f,'T1')).rejects.toThrow('Rândul 15, coloana G: formulă matriceală (G14:G15) fără rezultat')
    const ok=await citesteCentralizator(fisierCu({G14:{t:'n',f:'ROW(G14:G15)',F:'G14:G15',v:14},G15:{t:'n',F:'G14:G15',v:15}}),'T1')
    expect(ok.rows.map(r=>r.lungime_m)).toEqual([14,15])
  })
  it('Jak r5 P2: verificarea matricelor e LINIARĂ (fiecare interval distinct o dată): 1000 × 9 celule matriceale calculate = număr de citiri de celule proporțional cu celulele',()=>{
    const randuri=Array.from({length:1000},(_,i)=>({r:14+i,serie:'S'+i,cant:12,tronson:'T1'}))
    const w=workbook(randuri),sh=w.Sheets.CENTRALIZATOR,F='A14:I1013'
    for(let r=14;r<=1013;r++) for(const c of 'ABCDEFGHI') sh[c+r]={...(sh[c+r]||{t:'n',v:0}),F}
    sh.A14.f='ROW(A14:I1013)'
    let citiri=0
    const numarat=new Proxy(sh,{get:(t,k)=>{if(typeof k==='string'&&/^[A-Z]+[0-9]+$/.test(k))citiri++;return t[k]}})
    const p=parseCentralizator({...w,Sheets:{CENTRALIZATOR:numarat}},{strict:true})
    expect(p.rows).toHaveLength(1000)
    // liniar: intervalul (9000 de celule) o dată + bucla de rânduri (~3 × 15 citiri / rând); pătratic ar fi ~81 milioane
    expect(citiri).toBeLessThan(80000)
  })
  it('Jak r1 P1: registrul local are O INTRARE PE INTENȚIE (UUID); scriere verificată prin recitire; ștergerea atinge doar intenția proprie',()=>{
    const m=new Map(),s={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}
    const i=(c,t)=>({user:'u1',proiect:1,tronson:10,faza:'rpc',creat_la:t,payload:{p_cheie:c}})
    const X=i('x-1','2026-12-05T10:00:00Z'),Y=i('y-2','2026-12-05T09:00:00Z')
    scrieIntentie(s,X);scrieIntentie(s,Y);s.setItem(prefixLocal('u1',1,10)+'rau','{');s.setItem(prefixLocal('u1',1,20)+'z',JSON.stringify(i('z','')))
    s.setItem(prefixLocal('u1',1,10)+'alt-nume',JSON.stringify(i('nu-se-potriveste','')))
    expect(cheieLocala('u1',1,10,'x-1')).toBe('izo-subcontr-v2:u1:1:10:x-1')
    const r=intentiiLocale(s,'u1',1,10)
    expect(r.intentii.map(x=>x.payload.p_cheie)).toEqual(['y-2','x-1'])   // cea mai veche întâi
    expect(r.corupte.sort()).toEqual([prefixLocal('u1',1,10)+'alt-nume',prefixLocal('u1',1,10)+'rau'])
    stergeIntentie(s,X);expect(intentiiLocale(s,'u1',1,10).intentii.map(x=>x.payload.p_cheie)).toEqual(['y-2'])
    const surd={...s,setItem:()=>{},getItem:()=>null}
    expect(()=>scrieIntentie(surd,X)).toThrow('nu a putut fi salvată')
  })
  it('foaie/header greșite, rând peste plafon, alt tronson și Excel gol = refuz',async()=>{
    expect(()=>parseCentralizator({Sheets:{}})).toThrow('CENTRALIZATOR')
    const w=workbook(); delete w.Sheets.CENTRALIZATOR.G12
    expect(()=>parseCentralizator(w)).toThrow('G12')
    const large=workbook(); large.Sheets.CENTRALIZATOR['!ref']='A1:O6000'
    expect(()=>parseCentralizator(large,{strict:true})).toThrow('5000')
    await expect(citesteCentralizator(excelTest(),'T2')).rejects.toThrow('altui tronson')
    await expect(citesteCentralizator(fisier('alt.pdf','X'),'T1')).rejects.toThrow('Excel')
  })
  it('codul din Excel prin regula parserului existent (codClean); cheia ca pe server (spații / majuscule / sufixul revizicei declarate)',()=>{
    const p=parseCentralizator(workbook([{r:14,serie:'S1',cant:1,doc:'REAL-00027 rev.2'}]))
    expect(p.summary.codClean).toBe('REAL_00027')
    expect(()=>verificaIdentitateExcel(p,'REAL_00027',2)).not.toThrow()
    expect(()=>verificaIdentitateExcel(p,' real_00027_REV_2 ',2)).not.toThrow()
    expect(()=>verificaIdentitateExcel(p,'REAL_00028',2)).toThrow('Codul real')
    expect(()=>verificaIdentitateExcel(p,'REAL_00027_rev_3',2)).toThrow('Codul real')
    expect(()=>verificaIdentitateExcel(p,'REAL_00027',0)).toThrow('Revizia')
    expect(bazaCod('x_00001_rev_0',0)).toBe('X_00001_REV_0')
    expect(cheieCod('  a b\tc ')).toBe('ABC')
    // fără cod în Excel: nimic de comparat (serverul decide forma)
    expect(()=>verificaIdentitateExcel(parseCentralizator(workbook([{r:14,serie:'S1',cant:1}])),'ORICE_00001',0)).not.toThrow()
  })
  it('separatoarele nu se trimit (ca la importul obișnuit); lungimile cu > 3 zecimale refuzate cu rândul din Excel; mesajul serverului tradus',async()=>{
    const p=parseCentralizator(workbook([{r:14,serie:'S1',cant:12,tronson:'T1'},{r:16,serie:'S2',cant:11.5,tronson:'T1'}]),{strict:true})
    expect(p.rows.map(r=>r.tip_rand)).toEqual(['teava','separator','teava'])
    expect(randuriDeImportat(p).map(r=>r._row)).toEqual([14,16])
    const excel=fisier('c.xlsx',XLSX.write(workbook([{r:14,serie:'S1',cant:12,tronson:'T1'},{r:16,serie:'S2',cant:11.5,tronson:'T1'}]),{type:'array',bookType:'xlsx'}))
    const i=await pregatesteIntentie({user:'u1',proiect:1,tronson:10,cod:'REAL_00027',revizie:0,subcontractor:'Firma',pdf:fisier('a.pdf','%PDF'),excel,parsed:p})
    expect(i.payload.p_randuri.map(r=>r.serie_unica)).toEqual(['S1','S2']); expect(i.randuriExcel).toEqual([14,16])
    expect(mesajCuRandExcel('sud: randul 2 are lungimea invalida',i.randuriExcel)).toBe('sud: rândul 16 din Excel are lungimea invalida')
    expect(mesajCuRandExcel('sud: randul 9 are lungimea invalida',i.randuriExcel)).toBe('sud: randul 9 are lungimea invalida')
    expect(()=>verificaLungimi([{_row:14,lungime_m:12.345},{_row:15,lungime_m:null}])).not.toThrow()
    expect(()=>verificaLungimi([{_row:14,lungime_m:12},{_row:15,lungime_m:12.0005}])).toThrow('Rândul 15 din Excel')
    const sep=parseCentralizator(workbook([{r:14,serie:null,cant:null,tip:'',poz:'',dim:''}]),{strict:true})
    await expect(pregatesteIntentie({user:'u1',proiect:1,tronson:10,cod:'REAL_00027',revizie:0,subcontractor:'Firma',pdf:fisier('a.pdf','%PDF'),excel,parsed:sep})).rejects.toThrow('rânduri de date')
  })
  it('intenția conține amprente SHA pe conținut și TOATE rândurile',async()=>{
    const excel=excelTest(), parsed=await citesteCentralizator(excel,'TR1')
    const i=await pregatesteIntentie({user:'u1',proiect:1,tronson:10,cod:'REAL_00027',revizie:2,subcontractor:'Firma',pdf:fisier('aprobat.pdf','%PDF test'),excel,parsed})
    expect(i.payload.p_pdf_sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(i.payload.p_excel_sha256).not.toBe(i.payload.p_pdf_sha256)
    expect(i.payload.p_randuri).toHaveLength(1)
    expect(i.payload.p_cheie).toMatch(/^[0-9a-f-]{36}$/)
    expect(i.payload.p_pdf_path).toBe(`1/10/${i.payload.p_cheie}.pdf`)
  })
})
describe('PR6 — L05 / paginare',()=>{
  const intentie={payload:{p_cheie:'intentia'}}
  it.each([
    [{status:503,error:{message:'gateway',code:'503'}},'necunoscut'],
    [{status:400,error:{message:'refuz',code:'22023'}},'refuz'],
    [{status:409,error:{message:'duplicat',code:'23505'}},'refuz'],
    [{status:403,error:{message:'fara drept',code:'42501'}},'necunoscut'],   // dreptul e verificat înaintea cheii: 42501 nu dovedește „nimic scris”
    [{status:500,error:{message:'reincarca',code:'40001'}},'necunoscut'],
    [{status:500,error:{message:'lock',code:'55P03'}},'necunoscut'],
    [{status:400,error:{message:'timeout',code:'57014'}},'necunoscut'],
    [{status:200,data:null,error:null},'necunoscut'],
    [{status:200,data:{cheie:'intentia',pachet_id:12,marcaj_id:5,nr_randuri:1}},'succes'],
    [{status:200,data:{cheie:'alta',pachet_id:12,marcaj_id:5,nr_randuri:1}},'necunoscut'],
  ])('clasifică răspunsul %#',async(response,stare)=>{
    const rpc=vi.fn().mockResolvedValue(response)
    expect((await aplicaIntentie({rpc},intentie)).stare).toBe(stare)
    expect(rpc).toHaveBeenCalledWith('fn_sud_subcontr_pachet_creeaza',intentie.payload)
  })
  it('excepție transport = necunoscut',async()=>{
    expect((await aplicaIntentie({rpc:async()=>{throw Error('offline')}},intentie)).stare).toBe('necunoscut')
  })
  it('paginare până la gol când serverul plafonează sub 500 + eroare vizibilă',async()=>{
    let min=0; const cursori=[]
    const data=[{id:1},{id:2},{id:3}]
    const q={select:()=>q,eq:()=>q,gt:(_,v)=>{min=v;cursori.push(v);return q},order:()=>q,limit:()=>q,then:res=>res({data:data.filter(r=>r.id>min).slice(0,1),error:null})}
    expect(await citesteMarcaje({from:()=>q},1,10)).toEqual(data)
    expect(cursori).toEqual([0,1,2,3])
    q.then=res=>res({error:{message:'offline'}})
    await expect(citesteMarcaje({from:()=>q},1,10)).rejects.toThrow('offline')
    const from=vi.fn();expect(await citesteMarcaje({from},1,10,()=>false)).toEqual([]);expect(from).not.toHaveBeenCalled()
  })
})
