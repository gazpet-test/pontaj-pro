import * as XLSX from 'xlsx-js-style'
export function workbook(rows = [{r:14,serie:'S1',cant:12,doc:'REAL_00027 rev.2',tronson:'T1',sudura:'T1S1'}]) {
  const sheet = { A12:{t:'s',v:'POZ.'}, G12:{t:'s',v:'CANT.'}, '!ref':`A1:O${Math.max(14,...rows.map(r=>r.r))}` }
  for(const x of rows) {
    for(const [col,v] of Object.entries({A:x.poz??1,C:x.serie,D:x.tip??'L360',E:x.dim??'610x8',G:x.cant,H:x.tronson,J:x.sudura,N:x.doc,O:x.obs}))
      if(v != null) sheet[col+x.r] = {t:typeof v==='number'?'n':'s',v}
  }
  return { SheetNames:['CENTRALIZATOR'], Sheets:{CENTRALIZATOR:sheet} }
}
export function fisier(name, content) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content instanceof ArrayBuffer ? new Uint8Array(content) : content
  return { name,size:bytes.byteLength, arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) }
}
export const excelTest = () => fisier('centralizator.xlsx',XLSX.write(workbook(),{type:'array',bookType:'xlsx'}))
