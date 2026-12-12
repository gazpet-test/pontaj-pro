// instruiri-semnatura-primeste — PUBLICĂ (verify_jwt = false, prin construcție: omul care își înregistrează semnătura n-are cont). E3b / S2 al „Instruirilor zilnice”.
// GET  → pagina de desen (canvas); tokenul stă în fragmentul linkului (#t=…): NU ajunge în jurnalele serverului și se scoate din adresă după citire.
// POST → { token, imagine } (JSON, data-URL PNG): totul în supabase/functions/_shared/instruiriSemnatura.mjs → proceseazaDepunere (limită de rată atomică în BD, token valid o singură
//        dată, imagine PNG validată strict ÎNAINTE de orice scriere, cale decisă de server, depunere atomică). Semnătura rămâne ÎN AȘTEPTARE până o confirmă un om (nu apare pe documente).
// Identitate: service_role, DOAR pentru RPC-urile rezervate ei (fn_instruiri_semnatura_admite / _rezultat / fn_instruiri_invitatie_valideaza / fn_instruiri_semnatura_depune) și pentru
// urcarea / ștergerea fișierului în hr-semnaturi la o cale construită de server. Secret dedicat: INSTRUIRI_IP_HMAC_KEY (lipsește ⇒ 503, fail-closed; nu cade pe altă cheie).
// Fișa a–e: docs/executie/INSTRUIRI_SEMNATURI.md. Fără CORS: pagina și POST-ul sunt aceeași origine (funcția își servește singură pagina).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { proceseazaDepunere, BUCKET_SEMNATURI, MESAJE } from '../_shared/instruiriSemnatura.mjs'

const MAX_CORP = 450_000   // octeți; data-URL-ul PNG plafonat în modul la 420 000 de caractere + câmpurile JSON
const ANTETE = {
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
}
const json = (corp: unknown, status = 200) => new Response(JSON.stringify(corp), { status, headers: new Headers({ ...ANTETE, 'Content-Type': 'application/json; charset=utf-8' }) })
const html = (body: string) => new Response(body, { status: 200, headers: new Headers({ ...ANTETE, 'Content-Type': 'text/html; charset=utf-8' }) })

const PAGINA = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Semnătura ta — Gazpet Instal</title><style>
body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f4f6f8;margin:0;padding:16px;color:#1a2733}
.card{max-width:640px;margin:12px auto;background:#fff;border-radius:12px;box-shadow:0 2px 14px #0002;padding:18px}
h1{font-size:19px;margin:0 0 6px;color:#0b4f8a}p{font-size:14px;line-height:1.45;margin:6px 0}
canvas{width:100%;height:auto;aspect-ratio:3/1;border:2px dashed #8aa;border-radius:8px;background:#fff;touch-action:none;display:block}
.rand{display:flex;gap:10px;margin-top:12px}button{flex:1;padding:13px;border:none;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer}
#sterge{background:#e8eef3;color:#234}#trimite{background:#0b7a3b;color:#fff}button:disabled{opacity:.5}
#msg{margin-top:12px;padding:10px 12px;border-radius:8px;font-size:14px;display:none}.ok{background:#e7f7ec;border:1px solid #b2e2c3;color:#186a34}.err{background:#fdeeee;border:1px solid #f2c2c2;color:#a33}
</style></head><body><div class="card"><h1>Semnătura ta electronică</h1>
<p>Desenează semnătura în chenar, cu degetul sau cu creionul. Apoi apasă „Trimite”. Un responsabil o va verifica înainte să fie folosită.</p>
<canvas id="c" width="900" height="300"></canvas>
<div class="rand"><button id="sterge" type="button">Șterge</button><button id="trimite" type="button">Trimite</button></div>
<div id="msg"></div></div><script>
(function(){
var m=/^#t=([0-9a-f]{64})$/.exec(location.hash||''),token=m?m[1]:'';
try{history.replaceState(null,'',location.pathname)}catch(e){}
var c=document.getElementById('c'),x=c.getContext('2d'),msg=document.getElementById('msg'),b=document.getElementById('trimite'),desen=false,puncte=0,minX=1e9,maxX=-1;
x.lineWidth=5;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#111';
function poz(e){var r=c.getBoundingClientRect();return{x:(e.clientX-r.left)*c.width/r.width,y:(e.clientY-r.top)*c.height/r.height}}
function arata(t,ok){msg.textContent=t;msg.className=ok?'ok':'err';msg.style.display='block'}
c.addEventListener('pointerdown',function(e){e.preventDefault();c.setPointerCapture(e.pointerId);desen=true;var p=poz(e);x.beginPath();x.moveTo(p.x,p.y);x.lineTo(p.x+0.1,p.y+0.1);x.stroke()});
c.addEventListener('pointermove',function(e){if(!desen)return;e.preventDefault();var p=poz(e);x.lineTo(p.x,p.y);x.stroke();puncte++;if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x});
['pointerup','pointercancel','pointerleave'].forEach(function(n){c.addEventListener(n,function(){desen=false})});
document.getElementById('sterge').onclick=function(){x.clearRect(0,0,c.width,c.height);puncte=0;minX=1e9;maxX=-1;msg.style.display='none'};
if(!token){arata('Linkul nu este complet. Deschide din nou linkul primit.',false);b.disabled=true}
b.onclick=function(){
  if(puncte<25||(maxX-minX)<c.width*0.08){arata('Desenează o semnătură mai clară înainte să trimiți.',false);return}
  b.disabled=true;arata('Se trimite…',true);
  fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token,imagine:c.toDataURL('image/png')})})
   .then(function(r){return r.json().catch(function(){return{ok:false,mesaj:'Răspuns neașteptat.'}})})
   .then(function(j){if(j.ok){arata(j.mesaj,true)}else{arata(j.mesaj||'Eroare.',false);b.disabled=false}})
   .catch(function(){arata('Nu am putut trimite. Verifică internetul și încearcă din nou.',false);b.disabled=false});
};
})();
</script></body></html>`

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') return html(PAGINA)
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: new Headers({ ...ANTETE, Allow: 'GET, POST' }) })
  const lungime = Number(req.headers.get('content-length') || '0')
  if (lungime > MAX_CORP) return json({ ok: false, mesaj: MESAJE.cerere }, 413)
  // citire INCREMENTALĂ, oprită la plafon (nu se bazează pe Content-Length): corpul peste MAX_CORP nu ajunge niciodată integral în memorie
  let text = ''
  try {
    const rd = req.body?.getReader()
    if (!rd) return json({ ok: false, mesaj: MESAJE.cerere }, 400)
    const parti: Uint8Array[] = []; let total = 0
    for (;;) {
      const { done, value } = await rd.read()
      if (done) break
      total += value.length
      if (total > MAX_CORP) { try { await rd.cancel() } catch { /* ignorat */ } return json({ ok: false, mesaj: MESAJE.cerere }, 413) }
      parti.push(value)
    }
    const toti = new Uint8Array(total); let q = 0; for (const x of parti) { toti.set(x, q); q += x.length }
    text = new TextDecoder().decode(toti)
  } catch { return json({ ok: false, mesaj: MESAJE.cerere }, 400) }
  let corp: unknown = null
  try { corp = JSON.parse(text) } catch { return json({ ok: false, mesaj: MESAJE.cerere }, 400) }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const rez = await proceseazaDepunere({
    corp: corp as { token?: string, imagine?: string }, get: (n: string) => req.headers.get(n), cheieHmac: Deno.env.get('INSTRUIRI_IP_HMAC_KEY') || '',
    rpc: async (nume: string, args: Record<string, unknown>) => { try { return await sb.rpc(nume, args) } catch (e) { return { data: null, error: e } } },
    urca: async (cale: string, octeti: Uint8Array) => { try { return await sb.storage.from(BUCKET_SEMNATURI).upload(cale, octeti, { contentType: 'image/png', upsert: false }) } catch (e) { return { error: e } } },
    sterge: async (cale: string) => { await sb.storage.from(BUCKET_SEMNATURI).remove([cale]) },
    acum: () => new Date(), hexAleator: () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) => v.toString(16).padStart(2, '0')).join(''),
  })
  return json(rez.corp, rez.status)
})
