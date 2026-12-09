// vicare — integrare Viessmann ViCare (API oficial IoT v2, OAuth2 PKCE) → iot_dispozitive / iot_citiri
//
// Actiuni (POST JSON {actiune}):
//   auth_url   (JWT owner)  → genereaza PKCE + URL de autorizare Viessmann; verifier-ul sta temporar in iot_integrari.config
//   callback   (JWT owner)  {code} → schimba codul pe access+refresh; refresh-ul in Vault (VICARE_REFRESH_TOKEN)
//   sync       (x-iot-secret cron sau JWT) → refresh token → instalatii/gateways/devices → features → iot_dispozitive + iot_citiri
//   deconecteaza (JWT owner) → sterge tokenul, stare neconectat
// Client ID (public) sta in iot_integrari.config. Rate limit Viessmann: ~1450 apeluri/zi pe planul de baza →
// sync la 10 min = 144 rulari × (1 + nr_device) apeluri; OK pentru 1-3 device-uri.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { poartaModul } from '../_shared/poartaModul.ts';

const IAM = 'https://iam.viessmann-climatesolutions.com/idp/v3';
const API = 'https://api.viessmann-climatesolutions.com/iot/v2';
const SCOPE = 'IoT User offline_access';
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-iot-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Ce citim din lista de features Viessmann (cheie → nume scurt); restul se pastreaza brut doar pentru cele „interesante”
const FEATURES: Record<string, string> = {
  'heating.sensors.temperature.outside': 'temp_exterior',
  'heating.boiler.sensors.temperature.commonSupply': 'temp_tur',
  'heating.boiler.temperature': 'temp_cazan',
  'heating.sensors.temperature.return': 'temp_retur',
  'heating.circuits.0.sensors.temperature.supply': 'temp_tur_circuit0',
  'heating.circuits.0.sensors.temperature.room': 'temp_camera',
  'heating.circuits.0.operating.modes.active': 'regim',
  'heating.circuits.0.operating.programs.active': 'program',
  'heating.dhw.sensors.temperature.hotWaterStorage': 'temp_acm',
  'heating.dhw.sensors.temperature.dhwCylinder': 'temp_acm',
  'heating.boiler.sensors.pressure.supply': 'presiune_bar',
  'heating.sensors.pressure.supply': 'presiune_bar',
  'heating.burners.0': 'arzator_activ',
  'heating.burners.0.modulation': 'modulatie_pct',
  'heating.burners.0.statistics': 'arzator_stat',
  'heating.gas.consumption.summary.heating': 'gaz_incalzire',
  'heating.gas.consumption.summary.dhw': 'gaz_acm',
  'heating.power.consumption.summary.heating': 'curent_incalzire',
  'device.messages.errors.raw': 'erori',
  'device.messages.status.raw': 'mesaje_status',
  'device.messages.service.raw': 'mesaje_service',
  'device.messages.info.raw': 'mesaje_info',
  'device.lock.malfunction': 'blocat',       // generatia E3: „System locked” = defectiune care blocheaza centrala
  'heating.boiler.serial': 'serie_cazan',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(SUPA_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let body: any = {}; try { body = await req.json(); } catch { /* gol */ }
  const actiune = String(body.actiune || '');

  // autentificare: secret cron (doar sync) sau JWT user (owner pentru auth/callback/deconectare)
  let user: any = null, isOwner = false;
  const sec = req.headers.get('x-iot-secret') || '';
  if (sec) {
    const { data: cs } = await db.rpc('iot_secret_get', { p_name: 'IOT_CRON_SECRET' });
    if (!cs || cs !== sec) return json({ error: 'secret invalid' }, 401);
    // F02 (audit edge 09.12.2026): secretul cron autorizează DOAR sincronizarea
    if (actiune !== 'sync') return json({ error: 'secretul cron autorizează doar sync' }, 403);
  } else {
    // F02: din interfață, doar cu acces la modulul Clădire (owner sau intrare explicită pe 'cladire'), înaintea citirii integrării,
    // a tokenului din Vault și a oricărei scrieri; auth_url / callback / deconecteaza cer în plus owner (mai jos).
    const acces = await poartaModul(req, db, ['cladire']);
    if (!acces.ok) return json({ error: acces.error }, acces.status);
    user = { id: acces.userId };
    const { data: prof, error: eProf } = await db.from('profiles').select('is_owner').eq('id', user.id).maybeSingle();
    if (eProf) return json({ error: 'Accesul nu a putut fi verificat' }, 403);
    isOwner = prof?.is_owner === true;
  }
  const { data: integ } = await db.from('iot_integrari').select('*').eq('cheie', 'vicare').maybeSingle();
  const cfg = integ?.config || {};
  if (!cfg.client_id) return json({ error: 'client_id ViCare lipsă în iot_integrari' }, 500);
  const setInteg = (patch: any) => db.from('iot_integrari').update({ ...patch, actualizat_la: new Date().toISOString() }).eq('cheie', 'vicare');

  try {
    // ── AUTH_URL ──
    if (actiune === 'auth_url') {
      if (!isOwner) return json({ error: 'doar owner' }, 403);
      const rnd = crypto.getRandomValues(new Uint8Array(48));
      const verifier = b64url(rnd.buffer);
      const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
      await setInteg({ config: { ...cfg, pkce_verifier: verifier } });
      const u = new URL(`${IAM}/authorize`);
      u.searchParams.set('client_id', cfg.client_id);
      u.searchParams.set('redirect_uri', cfg.redirect_uri);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('scope', SCOPE);
      u.searchParams.set('code_challenge', challenge);
      u.searchParams.set('code_challenge_method', 'S256');
      return json({ ok: true, url: u.toString() });
    }

    // ── CALLBACK ──
    if (actiune === 'callback') {
      if (!isOwner) return json({ error: 'doar owner' }, 403);
      if (!body.code) return json({ error: 'code lipsă' }, 400);
      if (!cfg.pkce_verifier) return json({ error: 'nu există o autorizare în curs — apasă din nou Conectează' }, 400);
      const r = await fetch(`${IAM}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: cfg.client_id, redirect_uri: cfg.redirect_uri, code: body.code, code_verifier: cfg.pkce_verifier }) });
      const t = await r.json().catch(() => ({}));
      if (!r.ok || !t.refresh_token) throw new Error(`token: ${t.error_description || t.error || r.status}`);
      await db.rpc('iot_secret_set', { p_name: 'VICARE_REFRESH_TOKEN', p_value: t.refresh_token });
      const { pkce_verifier: _v, ...rest } = cfg;
      await setInteg({ config: rest, stare: 'conectat', eroare: null, conectat_de: user.id, conectat_la: new Date().toISOString() });
      const rez = await sync(t.access_token);
      return json({ ok: true, ...rez });
    }

    // ── DECONECTEAZA ──
    if (actiune === 'deconecteaza') {
      if (!isOwner) return json({ error: 'doar owner' }, 403);
      await db.rpc('iot_secret_set', { p_name: 'VICARE_REFRESH_TOKEN', p_value: '' });
      await setInteg({ stare: 'neconectat', eroare: null });
      return json({ ok: true });
    }

    // ── SYNC ──
    if (actiune === 'sync') {
      const { data: rt } = await db.rpc('iot_secret_get', { p_name: 'VICARE_REFRESH_TOKEN' });
      if (!rt) return json({ error: 'ViCare neconectat' }, 400);
      const r = await fetch(`${IAM}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: cfg.client_id, refresh_token: rt }) });
      const t = await r.json().catch(() => ({}));
      if (!r.ok || !t.access_token) {
        await setInteg({ stare: 'eroare', eroare: `refresh: ${t.error_description || t.error || r.status}` });
        return json({ error: 'refresh token respins — reconectează ViCare' }, 401);
      }
      if (t.refresh_token && t.refresh_token !== rt) await db.rpc('iot_secret_set', { p_name: 'VICARE_REFRESH_TOKEN', p_value: t.refresh_token });
      const rez = await sync(t.access_token);
      return json({ ok: true, ...rez });
    }
    return json({ error: `acțiune necunoscută: ${actiune}` }, 400);
  } catch (e) {
    const msg = (e as Error)?.message || String(e);
    await setInteg({ stare: actiune === 'sync' ? 'eroare' : integ?.stare, eroare: msg });
    return json({ error: msg }, 500);
  }

  // Citeste toate instalatiile → gateways → devices → features; scrie in iot_dispozitive + iot_citiri
  async function sync(access: string) {
    const h = { Authorization: `Bearer ${access}` };
    const gi = async (path: string) => {
      const r = await fetch(`${API}${path}`, { headers: h });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${path}: ${j?.message || j?.error || r.status}`);
      return j.data ?? j;
    };
    const inst = await gi('/equipment/installations?includeGateways=true');
    const out: any[] = [];
    for (const i of inst || []) {
      for (const g of i.gateways || []) {
        for (const d of g.devices || []) {
          if (d.deviceType === 'vitoconnect' || d.roles?.includes('type:gateway')) continue;  // gateway-ul nu are senzori utili
          const key = `${i.id}/${g.serial}/${d.id}`;
          let feats: any[] = [];
          try { feats = await gi(`/features/installations/${i.id}/gateways/${g.serial}/devices/${d.id}/features`); } catch (e) { out.push({ device: key, ok: false, eroare: (e as Error).message }); continue; }
          const v: Record<string, unknown> = {};
          for (const f of feats) {
            const nume = FEATURES[f.feature]; if (!nume || !f.isEnabled) continue;
            const p = f.properties || {};
            if (f.feature === 'heating.burners.0') v[nume] = p.active?.value ?? null;
            else if (f.feature === 'heating.burners.0.statistics') v[nume] = { ore: p.hours?.value ?? null, porniri: p.starts?.value ?? null };
            else if (f.feature.startsWith('heating.gas.consumption') || f.feature.startsWith('heating.power.consumption')) v[nume] = { azi: p.currentDay?.value ?? null, luna: p.currentMonth?.value ?? null, an: p.currentYear?.value ?? null, um: p.currentDay?.unit ?? null };
            else if (f.feature.startsWith('device.messages.')) v[nume] = (p.entries?.value || []).map((e: any) => ({ cod: e.errorCode, prioritate: e.priority, la: e.timestamp }));
            else if (f.feature === 'device.lock.malfunction') v[nume] = p.active?.value ?? p.value?.value ?? null;
            else v[nume] = p.value?.value ?? p.value ?? null;
          }
          // Mesaje/erori: pe generatia E3 pot veni sub alte chei decat device.messages.errors.raw — le prindem pe toate
          // toate mesajele cu cod (erori + status + service) intr-o lista unica, cele mai noi primele
          const toate = ([] as any[]).concat(v.erori as any[] || [], v.mesaje_service as any[] || [], v.mesaje_status as any[] || [], v.mesaje_info as any[] || []).filter(m => m.cod);
          toate.sort((a, b) => String(b.la).localeCompare(String(a.la)));
          v.mesaje = toate.slice(0, 20);
          v.erori = toate.filter(m => /^(F|E)\./i.test(String(m.cod)) || m.prioritate === 'error' || m.prioritate === 'critical');
          const { data: disp } = await db.from('iot_dispozitive').upsert({
            sursa: 'vicare', extern_id: key, nume: `${d.modelId || d.deviceType || 'Viessmann'}${g.serial ? ' · ' + g.serial : ''}`,
            meta: { installation: i.id, gateway: g.serial, device: d.id, model: d.modelId, tip: d.deviceType, adresa: i.address || null, features: feats.map((f: any) => f.feature) },
            ultima_citire: v, citit_la: new Date().toISOString(),
          }, { onConflict: 'sursa,extern_id' }).select('id, site_id').single();
          if (disp?.id) await db.from('iot_citiri').insert({ dispozitiv_id: disp.id, valori: v });
          // Alerte (Răzvan 06.09.2026) → clopoțel owneri, dedupe 12h în iot_alerta(); blocaj / presiune / erori active
          // iot_alerta poate eșua silențios (ex. CHECK constraint pe notifications.modul) — logăm eroarea RPC ca să nu mai treacă neobservată.
          const alerta = async (p_title: string, p_message: string) => {
            const { error } = await db.rpc('iot_alerta', { p_type: 'warning', p_title, p_message });
            if (error) console.error('iot_alerta a eșuat:', p_title, error.message);
          };
          const nume = `Centrala ${d.modelId?.includes('Vitodens_100') ? 'Vitodens 100-W' : d.modelId || ''} (sediu)`;
          if (v.blocat === true) await alerta(`🔒 ${nume} este BLOCATĂ`, 'Centrala raportează defecțiune care o blochează (System locked). Verifică ViCare și cheamă service-ul.');
          const pres = typeof v.presiune_bar === 'number' ? v.presiune_bar : null;
          if (pres !== null && pres < 1) await alerta(`💧 ${nume}: presiune scăzută ${pres.toFixed(1)} bar`, 'Presiunea în instalație a scăzut sub 1 bar. Completează cu apă și verifică scurgeri / vas de expansiune.');
          if (pres !== null && pres > 2.8) await alerta(`💧 ${nume}: presiune mare ${pres.toFixed(1)} bar`, 'Presiunea a urcat peste 2,8 bar. Risc de deschidere a supapei de siguranță — verifică vasul de expansiune.');
          const err = (v.erori as any[]) || [];
          if (err.length) await alerta(`⚠ ${nume}: eroare ${err.map(e => e.cod).join(', ')}`, `Coduri active: ${err.map(e => `${e.cod} (${e.prioritate})`).join(', ')}. Vezi detalii în Clădire.`);
          out.push({ device: key, ok: true, ...v });
        }
      }
    }
    await setInteg({ stare: 'conectat', eroare: null });
    return { dispozitive: out };
  }
});
