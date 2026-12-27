// meta-publish — modulul Marketing: ciorne AI + publicare pe pagina Facebook Gazpet Instal.
//
// Actiuni (POST JSON {actiune, ...}):
//   status                      → ce vede tokenul: pagina, urmaritori, Instagram legat, sarcinile pe pagina + permisiunile acordate
//                                 (verificarea dreptului de publicare FARA sa publice nimic)
//   genereaza {postare_id, indicatii} → text propus de AI. Santier: rapoartele zilnice + descrierea publica a santierului.
//                                 Libera: DOAR indicatiile scrise de om (fara rapoarte, fara continutul fisierelor).
//   publica  {postare_id, versiune?} → publica o singura data: rezervare atomica 'aprobata' -> 'in_publicare' (id de incercare),
//                                 reverificari, apoi poze (published=false + /feed) sau clip (/videos cu file_url semnat)
//   verifica {postare_id}       → clip in prelucrare / raspuns neclar / incercare intrerupta: citeste starea la Facebook (fara retrimitere);
//                                 la 'de_verificat' intoarce CANDIDATII de pe pagina (acelasi text, in fereastra incercarii), fara sa-i lege;
//                                 clipul oprit la plafon (are fb_video_id-ul nostru) se citeste intai direct (gata -> publicata)
//   confirma {postare_id, fb_id, incercare} → omul a ales candidatul care e postarea, pentru incercarea intoarsa de `verifica`
//                                 (re-cautat pe server, nelegat de alt rand; alta incercare intre timp = 409) → publicata / in_procesare
//   publica_programate          → (doar cron, antet x-marketing-secret din Vault) publica postarile aprobate cu programat_la <= now
//                                 + verifica clipurile in prelucrare si incercarile intrerupte (cele mai demult verificate intai)
//   analiza                     → statistici pe postarile publicate (reach/reactii/comentarii/distribuiri) + agregare zi/ora
//
// Publicare o singura data (20270315a): dupa ce cererea finala a plecat spre Facebook, doar un refuz DETERMINIST (acces.ts
// raspunsSigurRefuzat) duce postarea in 'eroare' (se poate reaproba). Orice alt raspuns = 'de_verificat': NU se retrimite; omul verifica
// pagina si alege postarea gasita sau "Nu a aparut" (= eroare, din ecran). Un clip acceptat de Facebook (are codul lui, fb_video_id, iar
// Facebook spune explicit ca il prelucreaza) sta in 'in_procesare' pana cand Facebook spune gata (publicata) sau eroare (eroare): omul nu
// primeste cale de republicare, iar codul cunoscut nu se poate inlocui cu altul (20270318a r2). Dupa prima zi se verifica rar
// (acces.ts CLIP_VERIFICARE_DEASA_MS / CLIP_VERIFICARE_RARA_MS), aceleasi praguri ca ceasul din baza (marketing_cron_tick, 20270318a),
// care cheama publica_programate si pentru clipurile / incercarile intrerupte, nu doar la scadente.
//
// Autentificare: JWT-ul userului (verify_jwt). Pentru `publica` / `verifica` userul trebuie sa fie owner sau in marketing_aprobatori
// (si editor). Baza (20270315a) decide si ea: clientul nu poate scrie starile / campurile de publicare. Tokenul Meta vine din Vault prin
// RPC marketing_meta_token() (doar service_role). Erorile de business se scriu in postare, nu se arunca (regula edge fn).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { mesajRefuz, textRaspuns } from '../_shared/haiku55.ts';
import { CANDIDATI_PAGINI_MAX, CLIP_VERIFICARE_DEASA_MS, CLIP_VERIFICARE_RARA_MS, clipVechi, decideActiune, editabila, ID_GRAPH, INCERCARE_BLOCATA_MS, INCERCARE_INCHIDERE_MS, poateAproba as poateAprobaDrept, raspunsSigurRefuzat, STARI_EDITABILE, type Drepturi } from './acces.ts';
import { MODEL_SONNET } from '../_shared/modele.mjs'

const GRAPH = 'https://graph.facebook.com/v22.0';
const BUCKET = 'rapoarte-zilnice';      // pozele postarilor de santier
const MEDIA = 'marketing-media';        // pozele / clipul postarilor libere (20270315a)
const MODEL = MODEL_SONNET;  // Sonnet 5.5 (17.10.2026; înainte Sonnet 5)
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SYSTEM_PROMPT = `Ești responsabilul de comunicare al Gazpet Instal SRL (Ploiești), firmă de construcții conducte de gaze:
rețele de distribuție PEHD, conducte de transport oțel pentru Transgaz, stații, probe de presiune.
Scrii postări pentru pagina de Facebook a firmei, în română, ton cald și profesionist, fără emfază.
REGULI STRICTE:
- 60–110 cuvinte, 2–3 paragrafe scurte, apoi 3–5 hashtag-uri pe ultimul rând.
- NU pomeni valori de contract, prețuri, clauze, penalități, termene contractuale, nume de persoane, plăcuțe de mașini.
- FĂRĂ CIFRE (decizie Răzvan 05.09.2026): nu scrie metri, bucăți, număr de branșamente, procente, date; vorbește la general („s-a montat conductă pe un nou tronson”, „au ajuns materialele pentru branșamente”). Excepție: doar dacă INDICAȚIILE autorului cer explicit o cifră.
- Beneficiarul se menționează doar dacă e în descrierea publică a șantierului; altfel spui „beneficiarul”.
- MESAJ DE FOND (Răzvan 05.09.2026): când lucrarea e pentru operatori naționali (Transgaz, Conpet, Romgaz, Depogaz) sau obiective de înmagazinare/tratare gaze, leagă natural lucrarea de contribuția la independența și securitatea energetică a României și la un viitor mai bun pentru comunități (ex. „lucrăm zi de zi pentru a oferi României independență energetică”). O singură frază de acest fel per postare, formulată diferit de fiecare dată, fără patos.
- Fără „suntem mândri”, fără superlative; concret dar general: ce fel de lucrări s-au făcut, de ce contează pentru localitate.
- Încheie cu o propoziție scurtă despre echipă sau despre siguranță, fără a numi oameni.
- Ultimul rând înainte de hashtag-uri, ÎNTOTDEAUNA: un îndemn scurt și natural să urmărească pagina, variat de la o postare la alta (ex. „Urmărește pagina Gazpet Instal pentru noutăți de pe șantiere.”).
Răspunde DOAR cu textul postării, fără titlu, fără ghilimele.`;

// Postarea libera (fara santier, ex. felicitare de sarbatori): textul vine DOAR din indicatiile scrise de om (20270315a)
const SYSTEM_PROMPT_LIBERA = `Ești responsabilul de comunicare al Gazpet Instal SRL (Ploiești), firmă de construcții conducte de gaze.
Scrii o postare pentru pagina de Facebook a firmei, în română, ton cald și profesionist, fără emfază, DOAR pe baza indicațiilor autorului.
REGULI STRICTE:
- 30–90 de cuvinte, 1–3 paragrafe scurte, apoi 2–4 hashtag-uri pe ultimul rând.
- Nu adăuga fapte care nu sunt în indicații: fără lucrări, șantiere, beneficiari, cifre, date sau nume de persoane pe care autorul nu le-a scris.
- NU pomeni valori de contract, prețuri, clauze, penalități, plăcuțe de mașini.
- Fără superlative și fără „suntem mândri”.
- Ultimul rând înainte de hashtag-uri: un îndemn scurt și natural să urmărească pagina Gazpet Instal.
Răspunde DOAR cu textul postării, fără titlu, fără ghilimele.`;

// Textul pentru distribuirea de pe profilul vechi „Gazpet Instal” (profil personal, se retrage treptat → pagina nouă)
const PROMPT_DISTRIBUIRE = `Scrie în română un text de 25–45 de cuvinte care însoțește distribuirea unei postări de pe PAGINA oficială Gazpet Instal,
pusă de pe vechiul PROFIL personal „Gazpet Instal”. Scop: oamenii să dea „Urmărește” paginii noi; spune calm că acest profil se va retrage treptat
și că noutățile de pe șantiere vor apărea doar pe pagină. Ton prietenos, fără cifre, fără emoji-uri multe (max 1). Variază formularea. Răspunde DOAR cu textul.`;

// Eroare Graph clasificata: `sigur` = Facebook a raspuns clar ca a refuzat (nimic publicat); altfel rezultatul e necunoscut.
class GraphEroare extends Error {
  sigur: boolean;
  constructor(mesaj: string, sigur: boolean) { super(mesaj); this.sigur = sigur; }
}
// valorile documentate ale lui video_status (Graph: Video.status); altceva = citire fara rezultat (vezi stareClip)
const STARI_CLIP = new Set(['ready', 'processing', 'error']);
const MESAJ_NECLAR = 'Facebook nu a dat un răspuns clar. Postarea NU se retrimite singură: verifică pagina. Dacă a apărut, apasă „Verifică acum”; dacă nu a apărut, apasă „Nu a apărut” și o poți aproba din nou.';
// permalink-ul unui clip vine relativ ("/pagina/videos/123/"); un link din Graph ajunge in ecran (href) doar daca e spre facebook.com
const linkComplet = (l: unknown) => {
  const s = String(l || '');
  const abs = s.startsWith('/') && !s.startsWith('//') ? `https://www.facebook.com${s}` : s;
  return /^https:\/\/([a-z0-9-]+\.)*facebook\.com\/[^\s"'<>]*$/i.test(abs) ? abs : '';
};
// created_time din Graph: "2026-12-26T10:00:00+0000"
const dataGraph = (s: unknown) => Date.parse(String(s || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
  const db = createClient(SUPA_URL, SERVICE);
  let body: any = {};
  try { body = await req.json(); } catch { /* gol */ }
  const actiune = String(body.actiune || '');

  // Mod CRON (verify_jwt=false la gateway): antetul x-marketing-secret trebuie sa fie egal cu secretul din Vault.
  // Altfel e nevoie de JWT-ul unui user (ca inainte). Secretul nu sta nici in repo, nici in cron.job.
  const secretAntet = req.headers.get('x-marketing-secret') || '';
  let cronMode = false;
  if (secretAntet) {
    const { data: cs } = await db.rpc('marketing_cron_secret');
    cronMode = !!cs && cs === secretAntet;
    if (!cronMode) return json({ error: 'secret cron invalid' }, 401);
  }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let user: { id: string } | null = null;
  if (!cronMode) {
    if (!jwt) return json({ error: 'fără autentificare' }, 401);
    const userClient = createClient(SUPA_URL, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const { data } = await userClient.auth.getUser();
    user = data?.user ?? null;
    if (!user) return json({ error: 'token invalid' }, 401);
  }

  // F01 (audit edge 09.12.2026): drepturile se citesc și se decid ÎNAINTEA oricărei ramuri (inclusiv tokenul Meta).
  // Orice eroare de citire = refuz (fail closed); vezi acces.ts pentru regula pe fiecare acțiune.
  let prof: { id: string; name: string | null; is_owner: boolean | null } | null = null;
  let drepturi: Drepturi = { cron: cronMode, owner: false, nivel: null, aprobator: false };
  if (user) {
    const [rp, ra, rm] = await Promise.all([
      db.from('profiles').select('id, name, is_owner').eq('id', user.id).maybeSingle(),
      db.from('marketing_aprobatori').select('profile_id').eq('profile_id', user.id).maybeSingle(),
      db.from('user_module_access').select('access_level').eq('profile_id', user.id).eq('module', 'marketing').maybeSingle(),
    ]);
    if (rp.error || ra.error || rm.error) return json({ error: 'accesul nu a putut fi verificat' }, 403);
    prof = rp.data;
    drepturi = { cron: false, owner: rp.data?.is_owner === true, nivel: rm.data ? String(rm.data.access_level || 'viewer') : null, aprobator: !!ra.data };
  }
  const verdict = decideActiune(actiune, drepturi);
  if (!verdict.ok) return json({ error: verdict.error }, verdict.status);
  const poateAproba = poateAprobaDrept(drepturi);

  const { data: tok, error: et } = await db.rpc('marketing_meta_token');
  if (et || !tok) return json({ error: 'META_PAGE_TOKEN lipsă în Vault' }, 500);
  const TOKEN = tok as string;

  // `tok` = tokenul cu care se face apelul: implicit system user; pentru actiuni PE pagina (poze
  // nepublicate, feed, clipuri) Meta cere PAGE access token — eroarea (#200) „Unpublished posts must be
  // posted to a page as the page itself" (05.09.2026). Page token-ul vine din me/accounts.
  // Fiecare apel are timp limita; orice raspuns care nu e nici succes clar, nici refuz clar arunca GraphEroare(sigur=false).
  const graph = async (path: string, init?: { form?: Record<string, string>; tok?: string; timeoutMs?: number }) => {
    const url = `${GRAPH}/${path}`;
    const t = init?.tok || TOKEN;
    const semnal = AbortSignal.timeout(init?.timeoutMs ?? 30000);
    let r: Response;
    try {
      if (init?.form) {
        const fd = new URLSearchParams({ ...init.form, access_token: t });
        r = await fetch(url, { method: 'POST', body: fd, signal: semnal });
      } else {
        const sep = url.includes('?') ? '&' : '?';
        r = await fetch(`${url}${sep}access_token=${encodeURIComponent(t)}`, { signal: semnal });
      }
    } catch (e) {
      throw new GraphEroare((e as Error)?.name === 'TimeoutError' ? 'Facebook nu a răspuns la timp' : 'legătura cu Facebook s-a întrerupt', false);
    }
    let text = '';
    try { text = await r.text(); } catch { throw new GraphEroare(`răspunsul Facebook s-a întrerupt (${r.status})`, false); }
    let j: any = null;
    try { j = JSON.parse(text); } catch { /* raspuns de necitit */ }
    if (r.ok && j && typeof j === 'object' && !j.error) return j;
    const mesaj = typeof j?.error?.message === 'string' ? j.error.message.slice(0, 300) : `Graph ${r.status}`;
    throw new GraphEroare(mesaj, raspunsSigurRefuzat(r.status, j?.error));
  };

  // Pagina administrata (prima din /me/accounts); tokenul e system user → tasks include CREATE_CONTENT
  const pagina = async () => {
    const acc = await graph('me/accounts?fields=id,name,link,followers_count,instagram_business_account{id,username},tasks,access_token');
    const p = acc?.data?.[0];
    if (!p) throw new GraphEroare('tokenul nu vede nicio pagină', true);
    return p;
  };

  try {
    // ── STATUS ── + verificarea dreptului de publicare FARA sa publice: sarcinile pe pagina (CREATE_CONTENT) si permisiunile tokenului
    if (actiune === 'status') {
      const { access_token: _t, ...p } = await pagina();
      let permisiuni: string[] | null = null;
      try {
        const pr = await graph('me/permissions');
        permisiuni = (pr.data || []).filter((x: any) => x?.status === 'granted').map((x: any) => String(x.permission));
      } catch { /* tokenul de system user poate sa nu expuna lista; ramane null (necunoscut) */ }
      const sarcini: string[] = Array.isArray(p.tasks) ? p.tasks.map(String) : [];
      const poatePublica = sarcini.includes('CREATE_CONTENT') && (permisiuni == null || permisiuni.includes('pages_manage_posts'));
      return json({ ok: true, pagina: p, poateAproba, user: prof?.name, permisiuni, poate_publica: poatePublica });
    }

    // ── PUBLICA_PROGRAMATE (cron) ── postarile aprobate cu ora programata trecuta + verificarea clipurilor / incercarilor intrerupte
    if (actiune === 'publica_programate') {
      if (!cronMode && !prof?.is_owner) return json({ error: 'doar cron/owner' }, 403);
      const acum = new Date().toISOString();
      const { data: scad, error: es } = await db.from('marketing_postari').select('id').eq('status', 'aprobata')
        .not('programat_la', 'is', null).lte('programat_la', acum).order('programat_la').limit(20);
      if (es) return json({ error: 'postările programate nu au putut fi citite' }, 500);
      const rez: any[] = [];
      for (const ps of scad || []) {
        // rezervarea din publicaPost e blocarea anti-dublu (un tick paralel sau butonul nu mai gasesc 'aprobata')
        const r = await publicaPost(ps.id, { manual: false });
        rez.push({ id: ps.id, ...r });
      }
      // r1 Jakarinos P2-5: cele mai demult verificate intai (o verificare fara rezultat muta updated_at → rotatie, niciun clip ignorat
      // permanent); erorile de citire se raporteaza (nu „nimic de verificat”).
      // 20270318a r2 (Astra 6.3 P2-01): selectia = EXACT ce porneste ceasul din baza (marketing_cron_tick), aceleasi praguri (acces.ts):
      //   clipurile din prima zi, sau cele vechi a caror ultima verificare (updated_at) e mai veche de CLIP_VERIFICARE_RARA_MS (verificare rara);
      //   incercarile in_publicare intre 15 min si 25 h (peste 25 h le inchide ceasul local; nu ocupa locurile din apel).
      const acumMs = Date.now();
      const limita = new Date(acumMs - INCERCARE_BLOCATA_MS).toISOString();
      const limitaInchidere = new Date(acumMs - INCERCARE_INCHIDERE_MS).toISOString();
      const limitaDeasa = new Date(acumMs - CLIP_VERIFICARE_DEASA_MS).toISOString();
      const limitaRara = new Date(acumMs - CLIP_VERIFICARE_RARA_MS).toISOString();
      const [rProc, rBloc] = await Promise.all([
        db.from('marketing_postari').select('*').eq('status', 'in_procesare')
          .or(`publicare_inceput_la.gt.${limitaDeasa},updated_at.lt.${limitaRara}`).order('updated_at').order('id').limit(20),
        db.from('marketing_postari').select('*').eq('status', 'in_publicare').lt('publicare_inceput_la', limita).gt('publicare_inceput_la', limitaInchidere)
          .order('updated_at').order('id').limit(20),
      ]);
      const erori: string[] = [];
      if (rProc.error) erori.push('clipurile în prelucrare nu au putut fi citite');
      if (rBloc.error) erori.push('încercările întrerupte nu au putut fi citite');
      const verificate: any[] = [];
      for (const ps of [...(rProc.data || []), ...(rBloc.data || [])]) verificate.push({ id: ps.id, ...(await verificaPost(ps)) });
      return json({ ok: erori.length === 0, publicate: rez, verificate, erori }, erori.length ? 500 : 200);
    }

    // ── ANALIZA ── reimprospateaza statisticile postarilor publicate (max 50) + agregare zi/ora (Europe/Bucharest)
    if (actiune === 'analiza') {
      const p = await pagina();
      const PT = p.access_token as string;
      const { data: pubs, error: ePubs } = await db.from('marketing_postari').select('id, tip, titlu, fb_post_id, fb_video_id, publicat_la, site_id, fb_reach, fb_impresii, fb_reactii, fb_comentarii, fb_distribuiri, fb_stats_la')
        .eq('status', 'publicata').not('fb_post_id', 'is', null).order('publicat_la', { ascending: false }).limit(50);
      // Copilot f17 r4 P3-01: eroarea de citire nu mai e tratata ca „nicio postare”
      if (ePubs) return json({ error: `citire postari: ${ePubs.message}` }, 500);
      const out: any[] = [];
      const erori = new Set<string>();
      for (const ps of pubs || []) {
        let st: Record<string, number | null> = { fb_reach: ps.fb_reach, fb_impresii: ps.fb_impresii, fb_reactii: ps.fb_reactii, fb_comentarii: ps.fb_comentarii, fb_distribuiri: ps.fb_distribuiri };
        const video = !!ps.fb_video_id;
        // reach / impresii lipsă = insights necitite → se reîncearcă la fiecare deschidere a Analizei (max 50 de postări, doar la cererea userului), nu după 6 h
        const vechi = !ps.fb_stats_la || ps.fb_reach == null || ps.fb_impresii == null || (Date.now() - new Date(ps.fb_stats_la).getTime()) > 6 * 3600e3;
        if (vechi || body.forta) {
          // audit 02.11 #17: interactiunile si insights-urile se cer SEPARAT si independent — o metrica retrasa de Meta (impresiile pe Pages)
          // facea sa pice tot apelul, iar eroarea era inghitita (fb_stats_la a ramas NULL la toate postarile). Ce nu se poate citi pastreaza
          // valoarea veche; fb_stats_la se pune doar daca macar o parte s-a citit si UPDATE-ul a reusit. Erorile se intorc in raspuns (doar mesajul Graph).
          // Clipul (20270315a): obiectul e video-ul (fara campul shares; insights prin video_insights).
          const nou: Record<string, number | null> = {}
          let interOk = false
          try {
            const campuri = video ? 'reactions.summary(true).limit(0),comments.summary(true).limit(0)' : 'reactions.summary(true).limit(0),comments.summary(true).limit(0),shares';
            const f = await graph(`${ps.fb_post_id}?fields=${campuri}`, { tok: PT });
            // câmp lipsă din răspunsul Graph = valoarea veche (shares lipsește legitim când nu există distribuiri → 0 doar dacă nu aveam nimic)
            Object.assign(nou, { fb_reactii: f.reactions?.summary?.total_count ?? st.fb_reactii ?? null, fb_comentarii: f.comments?.summary?.total_count ?? st.fb_comentarii ?? null, fb_distribuiri: f.shares?.count ?? st.fb_distribuiri ?? 0 });
            interOk = true
          } catch (e) { erori.add(`interactiuni: ${String((e as Error)?.message || e).slice(0, 160)}`); }
          const ins: Record<string, number> = {}, eroriIns: string[] = [];
          const variante = video
            ? [['video_insights', 'total_video_impressions_unique,total_video_impressions']]
            : [['insights', 'post_impressions_unique,post_impressions'], ['insights', 'post_total_media_view_unique,post_media_view']];
          for (const [cale, metrici] of variante) {
            try {
              const r = await graph(`${ps.fb_post_id}/${cale}?metric=${metrici}`, { tok: PT });
              for (const m of r.data || []) ins[m.name] = Number(m.values?.[0]?.value ?? 0);
              if (Object.keys(ins).length) break;
            } catch (e) { eroriIns.push(`insights (${metrici.split(',')[0]}): ${String((e as Error)?.message || e).slice(0, 160)}`); }
          }
          if (Object.keys(ins).length) {
            // rezerva (vizualizari media) nu e identica semantic cu reach/impresii — o folosim doar cand metricile vechi lipsesc
            nou.fb_reach = ins.post_impressions_unique ?? ins.post_total_media_view_unique ?? ins.total_video_impressions_unique ?? st.fb_reach ?? null;
            nou.fb_impresii = ins.post_impressions ?? ins.post_media_view ?? ins.total_video_impressions ?? st.fb_impresii ?? null;
          } else eroriIns.forEach(x => erori.add(x));   // eroare raportata doar daca nicio varianta n-a mers
          if (Object.keys(nou).length) {
            // fara interactiuni nu marcam postarea ca proaspata (fb_stats_la ramane)
            const { error: eu } = await db.from('marketing_postari').update(interOk ? { ...nou, fb_stats_la: new Date().toISOString() } : nou).eq('id', ps.id);
            if (eu) erori.add(`salvare: ${String(eu.message).slice(0, 160)}`);
            else st = { ...st, ...nou };
          }
        }
        out.push({ id: ps.id, site_id: ps.site_id ?? null, tip: ps.tip ?? 'santier', titlu: ps.titlu ?? null, video, publicat_la: ps.publicat_la, ...st });
      }
      // agregare: zi a saptamanii (0=Luni) x interval orar, dupa ora Romaniei
      const agg: Record<string, { n: number; reach: number; engaj: number }> = {};
      for (const o of out) {
        const d = new Date(o.publicat_la);
        if (Number.isNaN(d.getTime())) continue;
        const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(d);
        const wd = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(parts.find(x => x.type === 'weekday')?.value || 'Mon');
        const h = Number(parts.find(x => x.type === 'hour')?.value || 0) % 24;
        const slot = h < 7 ? 'noapte' : h < 11 ? 'dimineata' : h < 15 ? 'pranz' : h < 19 ? 'dupa-amiaza' : 'seara';
        const k = `${wd}|${slot}`;
        agg[k] ||= { n: 0, reach: 0, engaj: 0 };
        agg[k].n++; agg[k].reach += o.fb_reach || 0; agg[k].engaj += (o.fb_reactii || 0) + (o.fb_comentarii || 0) + (o.fb_distribuiri || 0);
      }
      return json({ ok: true, postari: out, agregare: agg, urmaritori: p.followers_count ?? null, erori: [...erori].slice(0, 5) });
    }

    if (!body.postare_id) return json({ error: 'postare_id lipsă' }, 400);
    const { data: post } = await db.from('marketing_postari').select('*').eq('id', body.postare_id).maybeSingle();
    if (!post) return json({ error: 'postarea nu există' }, 404);
    const libera = post.tip === 'libera';

    // ── GENEREAZA (AI) ──
    if (actiune === 'genereaza') {
      // F01: textul unei postări aprobate / programate / publicate nu se rescrie (aprobatorul a văzut alt text);
      // întâi „Înapoi în ciornă”, apoi generare, apoi aprobare din nou
      if (!editabila(post.status)) return json({ error: `postarea e „${post.status}”: textul se poate genera doar pe ciornă sau eroare` }, 409);
      const indicatii = String(body.indicatii || '').trim().slice(0, 2000);
      // postarea libera: AI-ul primeste DOAR ce a scris omul (fara rapoarte, fara santier, fara continutul fisierelor)
      if (libera && !indicatii) return json({ error: 'Scrie întâi pe scurt ce vrei să spună postarea.' }, 400);
      const KEY = Deno.env.get('ANTHROPIC_API_KEY');
      if (!KEY) return json({ error: 'ANTHROPIC_API_KEY lipsă' }, 500);
      let system = SYSTEM_PROMPT, userMsg = '';
      if (libera) {
        system = SYSTEM_PROMPT_LIBERA;
        userMsg = `ATAȘAT: ${post.clip ? 'un clip video' : `${(post.poze || []).length} poze`}
INDICAȚIILE AUTORULUI:
${indicatii}`;
      } else {
        const { data: site } = await db.from('sites').select('id, name, beneficiar_principal').eq('id', post.site_id).maybeSingle();
        const { data: mk } = await db.from('marketing_santiere').select('*').eq('site_id', post.site_id).maybeSingle();
        const { data: rap } = await db.from('rapoarte_zilnice').select('data, lucrari_efectuate, plan_maine, subcontractori')
          .in('id', (post.raport_ids || []).length ? post.raport_ids : [-1]).order('data');
        const lucrari = (rap || []).map(r => `— ${r.data}: ${(r.lucrari_efectuate || '').trim() || '(fără text, doar poze)'}`).join('\n');
        userMsg = `ȘANTIER: ${site?.name || '?'}
DESCRIERE PUBLICĂ (ce avem voie să spunem): ${mk?.descriere_publica || '(nu e completată — rămâi general: „rețea/conductă de gaze”)'}
RESTRICȚII: ${mk?.restrictii || '—'}
HASHTAG-URI PREFERATE: ${mk?.hashtaguri || '#GazpetInstal #gazenaturale #constructii'}
NUMĂR POZE ATAȘATE: ${(post.poze || []).length}
INDICAȚII DE LA AUTOR: ${indicatii || '—'}
RAPOARTE ZILNICE FOLOSITE:
${lucrari || '(niciun raport selectat — scrie despre progresul general al lucrării)'}`;
      }
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 3000, system, messages: [{ role: 'user', content: userMsg }] }),
      });
      if (!r.ok) return json({ error: `Anthropic ${r.status}: ${(await r.text()).slice(0, 300)}` }, 502);
      const j = await r.json();
      if (j.stop_reason === 'max_tokens') return json({ error: 'Raspuns AI incomplet (max_tokens); reincearca' }, 422);
      const refuz = mesajRefuz(j);
      if (refuz) return json({ error: refuz }, 422);
      const text = textRaspuns(j).trim();
      if (!text) return json({ error: 'Raspuns AI fara text' }, 422);
      let textDistribuire = post.text_distribuire || '';
      try {
        const r2 = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: MODEL, max_tokens: 800, system: PROMPT_DISTRIBUIRE, messages: [{ role: 'user', content: `Postarea distribuită:\n${text}` }] }),
        });
        const j2 = await r2.json();
        if (r2.ok && j2.stop_reason !== 'max_tokens' && !mesajRefuz(j2)) {
          textDistribuire = textRaspuns(j2).trim() || textDistribuire;
        }
      } catch { /* textul de distribuire e opțional */ }
      // Link-ul paginii noi la finalul textului de distribuire (Răzvan 05.09.2026)
      try { const pg = await pagina(); if (pg.link && textDistribuire && !textDistribuire.includes(pg.link)) textDistribuire = `${textDistribuire}\n${pg.link}`; } catch { /* fără link */ }
      // F01: scriere condiționată (CAS) pe starea și versiunea citite la început — dacă între timp postarea a fost aprobată,
      // programată sau modificată de altcineva, nu se suprascrie nimic (0 rânduri = conflict). Schimbarea de conținut
      // invalidează orice aprobare rămasă pe rând (aprobat_de / aprobat_la / programarea se golesc).
      let upd = db.from('marketing_postari').update({
        text_postare: text, text_distribuire: textDistribuire, ai_generat: true, updated_at: new Date().toISOString(),
        aprobat_de: null, aprobat_la: null, programat_la: null,
      }).eq('id', post.id).in('status', [...STARI_EDITABILE]);
      upd = post.updated_at == null ? upd.is('updated_at', null) : upd.eq('updated_at', post.updated_at);
      const { data: scris, error: eScris } = await upd.select('id');
      if (eScris) return json({ error: 'textul nu a putut fi salvat' }, 500);
      if (!scris?.length) return json({ error: 'postarea a fost modificată între timp (aprobată sau editată); reîncarcă și reîncearcă' }, 409);
      return json({ ok: true, text, text_distribuire: textDistribuire });
    }

    // ── PUBLICA ── o singura data: starea o verifica rezervarea atomica din publicaPost (dublu-click, cron in paralel = 409)
    if (actiune === 'publica') {
      if (!poateAproba) return json({ error: 'doar aprobatorii pot publica' }, 403);
      if (post.status !== 'aprobata') return json({ error: `postarea e „${post.status}”: se publică doar o postare aprobată` }, 409);
      const versiune = typeof body.versiune === 'string' && body.versiune ? body.versiune : null;
      const r = await publicaPost(post.id, { manual: true, uid: user!.id, versiune });
      if (r.http) return json({ error: r.error }, r.http);
      return json(r);
    }

    // ── VERIFICA ── clip in prelucrare / raspuns neclar / incercare intrerupta (nu retrimite nimic)
    if (actiune === 'verifica') {
      if (!poateAproba) return json({ error: 'doar aprobatorii pot verifica publicarea' }, 403);
      if (!['in_publicare', 'in_procesare', 'de_verificat'].includes(post.status)) return json({ ok: true, stare: post.status, mesaj: 'Nu e nimic de verificat.' });
      return json(await verificaPost(post));
    }

    // ── CONFIRMA ── omul a ales, dintre candidații întorși de `verifica`, postarea care e a lui (r1 Jakarinos P1-2: textul și ora dau doar
    // candidați; legarea o face omul). Candidatul se caută din nou pe server (același text, fereastra încercării) și nu poate fi legat de alt
    // rând (verificat aici + indexul unic din bază); scrierea e condiționată de starea și încercarea citite.
    if (actiune === 'confirma') {
      if (!poateAproba) return json({ error: 'doar aprobatorii pot verifica publicarea' }, 403);
      const fbId = typeof body.fb_id === 'string' ? body.fb_id : '';
      if (!ID_GRAPH.test(fbId)) return json({ error: 'alegerea nu e validă' }, 400);
      // r2 Jakarinos P1: confirmarea e pentru incercarea pe care a VAZUT-O omul (intoarsa de `verifica`); alta incercare = 409, nimic scris
      const incercareVazuta = typeof body.incercare === 'string' ? body.incercare : '';
      if (!/^[0-9a-f-]{36}$/i.test(incercareVazuta)) return json({ error: 'alegerea nu e validă (lipsește încercarea verificată)' }, 400);
      if (post.status !== 'de_verificat') return json({ error: `postarea e „${post.status}”: nu e nimic de confirmat` }, 409);
      if (post.publicare_incercare !== incercareVazuta) return json({ error: 'Postarea a fost publicată din nou între timp; verifică din nou.' }, 409);
      // 20270318a r2 (Astra 6.3 P1-02): un cod deja cunoscut (intors de Facebook la trimitere) nu se inlocuieste cu altul: altfel clipul
      // nostru, inca in prelucrare, apare mai tarziu pe pagina pe langa cel legat. Refuz inainte de orice apel la Facebook.
      const codCunoscut = post.fb_video_id ?? post.fb_post_id ?? null;
      if (codCunoscut != null && String(codCunoscut) !== fbId) {
        return json({ error: 'Postarea are deja codul primit de la Facebook la trimitere; nu se poate lega de altă postare. Apasă „Verifică acum”: starea clipului trimis se citește direct.' }, 409);
      }
      const p = await pagina();
      const PT = p.access_token as string;
      const { lista: cand, incompleta } = await cautaCandidati(post, String(p.id), PT);
      const c = cand.find((x) => x.id === fbId && x.legata_de == null);
      if (!c) {
        return json({ error: incompleta
          ? 'Nu am găsit postarea aleasă în ce am putut citi de pe pagină (nu am putut citi toată pagina de Facebook). Verifică din nou.'
          : 'Postarea aleasă nu mai corespunde (alt text, altă oră sau e deja legată de altă postare). Verifică din nou.' }, 409);
      }
      const deCine = post.programat_de || post.aprobat_de || null;
      // 20270318a r3 (Jakarinos P1-04): legatura se scrie conditionat si de codurile citite la inceput (fb_video_id / fb_post_id: null sau
      // aceleasi): un cod aparut pe rand intre citire si scriere (alt tab, ceasul) nu e suprascris - 0 randuri = conflict.
      const scrieLegatura = async (patch: Record<string, unknown>) => {
        // deno-lint-ignore no-explicit-any -- lanțul de filtre condiționat depășește adâncimea tipurilor supabase-js
        let q: any = db.from('marketing_postari').update({ ...patch, publicat_de: deCine, publicat_la: c.la, updated_at: new Date().toISOString() })
          .eq('id', post.id).eq('status', 'de_verificat').eq('publicare_incercare', incercareVazuta);
        for (const col of ['fb_video_id', 'fb_post_id'] as const) q = post[col] == null ? q.is(col, null) : q.eq(col, String(post[col]));
        const { data, error } = await q.select('id');
        if (error) return json({ error: 'legătura nu a putut fi salvată (poate e deja folosită de altă postare)' }, 409);
        if (!data?.length) return json({ error: 'Starea postării s-a schimbat între timp; reîncarcă pagina.' }, 409);
        return null;
      };
      let patch: Record<string, unknown>;
      let stare = 'publicata';
      if (c.video) {
        let s: { gata: boolean; eroare: string | null; permalink: string } | null = null;
        let motivNecitit = '';
        try { s = await stareClip(c.id, PT); } catch (e) { motivNecitit = (e as Error)?.message || String(e); }
        if (!s) {
          // P1-04: starea nu se stie, dar clipul ales e al nostru (omul l-a ales, serverul l-a regasit: acelasi text, fereastra incercarii,
          // nelegat de alt rand): codul se PASTREAZA pe rand - de_verificat cu cod protejat (fara „Nu a aparut”: ecran + trigger-ul din
          // baza; fara reaprobare, deci fara a doua trimitere); „Verifica acum” ii citeste starea direct, dupa cod. Nimic nu se retrimite.
          const mesaj = `Clipul ales e legat de postare (codul e salvat), dar Facebook nu i-a spus starea acum (${motivNecitit}). Nu se retrimite: apasă „Verifică acum” mai târziu.`;
          // (starea nu se scrie: ramane cea din filtru, de_verificat; trecerea IN de_verificat o face doar in_publicare / raspunsul neclar)
          const refuz = await scrieLegatura({ fb_video_id: c.id, fb_post_id: c.id, ...cuLink(c.permalink), eroare: mesaj });
          if (refuz) return refuz;
          return json({ ok: true, stare: 'de_verificat', permalink: c.permalink || post.fb_permalink || '', mesaj });
        }
        stare = s.gata ? 'publicata' : s.eroare ? 'de_verificat' : 'in_procesare';
        if (stare === 'de_verificat') return json({ error: `Clipul găsit are o eroare la Facebook (${s.eroare}); nu l-am legat.` }, 409);
        patch = { fb_video_id: c.id, fb_post_id: c.id, ...cuLink(s.permalink || c.permalink) };
      } else {
        patch = { fb_post_id: c.id, fb_video_id: null, ...cuLink(c.permalink) };
      }
      const refuz = await scrieLegatura({ ...patch, status: stare, eroare: null });
      if (refuz) return refuz;
      return json({ ok: true, stare, permalink: patch.fb_permalink || post.fb_permalink || '' });
    }

    return json({ error: `acțiune necunoscută: ${actiune}` }, 400);
  } catch (e) {
    // aici ajung doar erorile DINAINTEA rezervarii (publicaPost / verificaPost isi scriu singure starea): nimic de marcat pe postare
    const msg = (e as Error)?.message || String(e);
    return json({ error: msg }, 500);
  }

  // ── Publicarea propriu-zisa (butonul `publica` si cron-ul `publica_programate`) ──
  // 1. rezervare atomica aprobata -> in_publicare cu id de incercare (o singura cerere castiga);
  // 2. reverificari pe randul REZERVAT (continutul care pleaca = cel din baza in clipa rezervarii): aprobatorul / cine a programat au
  //    si ACUM drept de aprobare (fn_marketing_poate_aproba, aceeasi functie ca baza), text, santier postabil / fisierele postarii libere;
  // 3. Graph; fiecare scriere ulterioara e conditionata de id-ul incercarii (CAS).
  type RezPublicare = { ok: boolean; stare: string | null; http?: number; error?: string; [k: string]: unknown };
  async function publicaPost(id: number, cine: { manual: true; uid: string; versiune: string | null } | { manual: false }): Promise<RezPublicare> {
    const inc = crypto.randomUUID();
    const acum = new Date().toISOString();
    // deno-lint-ignore no-explicit-any -- lanțul de filtre condiționat depășește adâncimea tipurilor supabase-js
    // r1 Jakarinos P2-4: rezultatul unei încercări vechi (ex. clipul refuzat la prelucrare, apoi înlocuit cu poze) nu rămâne pe rând
    const fara = { fb_post_id: null, fb_permalink: null, fb_photo_ids: null, fb_video_id: null, publicat_de: null, publicat_la: null,
      fb_reach: null, fb_impresii: null, fb_reactii: null, fb_comentarii: null, fb_distribuiri: null, fb_stats_la: null };
    let q: any = db.from('marketing_postari').update({ status: 'in_publicare', publicare_incercare: inc, publicare_inceput_la: acum, programat_la: null, eroare: null, updated_at: acum, ...fara })
      .eq('id', id).eq('status', 'aprobata').not('aprobat_de', 'is', null);
    if (cine.manual) { if (cine.versiune) q = q.eq('updated_at', cine.versiune); }
    else q = q.not('programat_la', 'is', null).lte('programat_la', acum);
    const { data: luat, error: el } = await q.select('*');
    if (el) return { ok: false, stare: null, http: 500, error: 'postarea nu a putut fi pregătită pentru publicare' };
    if (!luat?.length) return { ok: false, stare: null, http: 409, error: 'postarea nu mai e aprobată (se publică deja, s-a publicat sau a fost schimbată între timp); reîncarcă pagina' };
    const ps = luat[0];
    const prefix = cine.manual ? '' : 'programată: ';
    const deCine = cine.manual ? cine.uid : (ps.programat_de || ps.aprobat_de);
    const scrie = async (patch: Record<string, unknown>, din = 'in_publicare') => {
      const { data, error } = await db.from('marketing_postari').update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id).eq('status', din).eq('publicare_incercare', inc).select('id');
      return !error && !!data?.length;
    };
    const esec = async (motiv: string) => {
      await scrie({ status: 'eroare', eroare: prefix + motiv });
      return { ok: false, stare: 'eroare', error: prefix + motiv };
    };

    // 2. reverificari (nimic trimis inca: orice refuz = 'eroare', se poate reaproba)
    const verificati = [...new Set([ps.aprobat_de, cine.manual ? null : ps.programat_de].filter(Boolean))];
    for (const u of verificati) {
      const { data: are, error } = await db.rpc('fn_marketing_poate_aproba', { p_uid: u });
      if (error) return await esec('dreptul aprobatorului nu a putut fi verificat');
      if (are !== true) return await esec('cine a aprobat sau a programat postarea nu mai are drept de aprobare; trebuie aprobată din nou');
    }
    if (!String(ps.text_postare || '').trim()) return await esec('textul e gol');
    const libera = ps.tip === 'libera';
    if (libera) {
      if (!(ps.poze || []).length && !ps.clip) return await esec('postarea nu are nicio poză sau clip');
      const { data: lipsa, error } = await db.rpc('fn_marketing_media_lipsa', { p_id: ps.id, p_poze: ps.poze || [], p_clip: ps.clip ?? null });
      if (error) return await esec('fișierele nu au putut fi verificate');
      if (lipsa) return await esec(`fișierele postării nu sunt în regulă (${lipsa})`);
    } else {
      const { data: mks, error } = await db.from('marketing_santiere').select('postabil').eq('site_id', ps.site_id).maybeSingle();
      if (error) return await esec('șantierul nu a putut fi verificat');
      if (mks?.postabil !== true) return await esec('șantierul nu mai e postabil');
    }

    // 3. Graph. `trimis` = cererea finala (feed / videos) a plecat: de aici, fara refuz clar, rezultatul e necunoscut.
    let trimis = false;
    let rezultat!: { postId: string; videoId: string | null; pozeIds: string[]; PT: string };
    try {
      const p = await pagina();
      const PT = p.access_token as string;  // page token
      if (!PT) throw new GraphEroare('Meta nu a returnat tokenul paginii (me/accounts.access_token)', true);
      if (ps.clip) {
        // clipul: Facebook il descarca singur de la adresa semnata (valabila 3 ore) si il prelucreaza dupa ce raspunde
        const { data: su, error: es } = await db.storage.from(MEDIA).createSignedUrl(ps.clip, 3 * 3600);
        if (es || !su?.signedUrl) throw new GraphEroare(`clipul: ${es?.message || 'fără adresă'}`, true);
        trimis = true;
        const v = await graph(`${p.id}/videos`, { form: { file_url: su.signedUrl, description: ps.text_postare }, tok: PT, timeoutMs: 120000 });
        if (!v.id) throw new GraphEroare('Facebook nu a întors codul clipului', false);
        rezultat = { postId: String(v.id), videoId: String(v.id), pozeIds: [], PT };
      } else {
        const pozeIds: string[] = [];
        for (const path of (ps.poze || []).slice(0, 10)) {
          const { data: su, error: es } = await db.storage.from(libera ? MEDIA : BUCKET).createSignedUrl(path, 900);
          if (es || !su?.signedUrl) throw new GraphEroare(`poza ${path}: ${es?.message || 'fără adresă'}`, true);
          // poza nepublicata nu apare pe pagina: o eroare aici nu publica nimic
          const ph = await graph(`${p.id}/photos`, { form: { url: su.signedUrl, published: 'false' }, tok: PT, timeoutMs: 60000 });
          pozeIds.push(ph.id);
        }
        const form: Record<string, string> = { message: ps.text_postare };
        pozeIds.forEach((pid, i) => { form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: pid }); });
        trimis = true;
        const fp = await graph(`${p.id}/feed`, { form, tok: PT, timeoutMs: 90000 });
        if (!fp.id) throw new GraphEroare('Facebook nu a întors codul postării', false);
        rezultat = { postId: String(fp.id), videoId: null, pozeIds, PT };
      }
    } catch (e) {
      const ge = e instanceof GraphEroare ? e : null;
      const msg = (e as Error)?.message || String(e);
      if (trimis && !ge?.sigur) {
        const mesaj = `${prefix}${MESAJ_NECLAR} (${msg})`;
        await scrie({ status: 'de_verificat', eroare: mesaj });
        return { ok: false, stare: 'de_verificat', error: mesaj };
      }
      return await esec(msg);
    }

    // publicat (sau clip acceptat): starea se scrie IMEDIAT; linkul / starea clipului se citesc dupa (nu blocheaza)
    const momentul = new Date().toISOString();
    if (rezultat.videoId) {
      const scris = await scrie({ status: 'in_procesare', fb_video_id: rezultat.videoId, fb_post_id: rezultat.postId, publicat_de: deCine, publicat_la: momentul, eroare: null });
      // `cod_salvat` (r3 Jakarinos P2): ecranul deosebeste „codul e in baza, doar starea nu s-a putut citi” de „codul NU s-a putut salva”
      if (!scris) return { ok: true, stare: 'in_procesare', cod_salvat: false, avertisment: 'Clipul a plecat, dar starea nu s-a salvat; se verifică automat.', clip: true, fb_video_id: rezultat.videoId };
      const v = await verificaPost({ ...ps, status: 'in_procesare', fb_video_id: rezultat.videoId, publicare_incercare: inc }, rezultat.PT);
      // 20270318a r3 (Jakarinos P2-01): clipul e acceptat si codul salvat; daca prima citire a starii nu are rezultat (stare necitibila,
      // consemnare nescrisa), publicarea NU a esuat: se spune ca avertisment, nu ca `error` (ecranul ar zice „Publicarea a eșuat”).
      // Eroarea de prelucrare spusa de Facebook (stare 'eroare') ramane eroare.
      if (!v.ok && v.stare === 'in_procesare') return { ok: true, stare: 'in_procesare', clip: true, poze: 0, fb_video_id: rezultat.videoId, cod_salvat: true, avertisment: v.error };
      return { ...v, ok: true, clip: true, poze: 0, fb_video_id: rezultat.videoId, cod_salvat: true };
    }
    let permalink = '';
    try { const pl = await graph(`${rezultat.postId}?fields=permalink_url`, { tok: rezultat.PT }); permalink = linkComplet(pl.permalink_url); } catch { /* nu blocam */ }
    const scris = await scrie({
      status: 'publicata', fb_post_id: rezultat.postId, fb_permalink: permalink, fb_photo_ids: rezultat.pozeIds, fb_video_id: null,
      publicat_de: deCine, publicat_la: momentul, eroare: null,
    });
    return {
      ok: true, stare: 'publicata', fb_post_id: rezultat.postId, permalink, poze: rezultat.pozeIds.length,
      ...(scris ? {} : { avertisment: 'Postarea a apărut, dar starea nu s-a salvat; se verifică automat.' }),
    };
  }

  // ── Verificarea fara retrimitere ── (butonul `verifica`, cron-ul, si imediat dupa ce Facebook a acceptat un clip)
  //   in_publicare mai veche de 15 min (functia oprita la jumatate) -> de_verificat;
  //   in_procesare: starea clipului la Facebook (gata -> publicata, eroare de prelucrare -> eroare, "se prelucreaza" -> ramane, oricat;
  //   stare necitibila / necunoscuta -> nimic schimbat, se reincearca);
  //   de_verificat: CANDIDATII de pe pagina (acelasi text, in fereastra incercarii, nelegati de alt rand) se intorc omului; NU se leaga
  //   automat (r1 Jakarinos P1-2: textul si ora nu identifica sigur incercarea) - omul alege (`confirma`) sau "Nu a aparut".
  //   Fiecare scriere e conditionata de starea + incercarea citite; o verificare fara rezultat muta updated_at (rotatia din cron).
  //   Rezultatul unui clip cu cod cunoscut (gata / eroare) se scrie pe incercare + cod, din 'in_procesare' SAU 'de_verificat' (20270318a r2,
  //   Astra 6.3 P2-02: o trecere la om intre citire si scriere nu pierde rezultatul); eroarea de scriere e spusa ca atare (P2-03).
  type Candidat = { id: string; video: boolean; permalink: string; la: string; legata_de: number | null };
  type Scris = 'ok' | 'conflict' | 'eroare';
  async function verificaPost(ps: any, ptDat?: string): Promise<{ ok: boolean; stare: string; mesaj?: string; error?: string; permalink?: string; candidati?: Candidat[]; incompleta?: boolean; incercare?: string }> {
    const rezultatScriere = ({ data, error }: { data: unknown[] | null; error: unknown }): Scris => error ? 'eroare' : data?.length ? 'ok' : 'conflict';
    const cas = async (din: string, patch: Record<string, unknown>): Promise<Scris> => rezultatScriere(await db.from('marketing_postari')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', ps.id).eq('status', din).eq('publicare_incercare', ps.publicare_incercare).select('id'));
    // rezultatul clipului cu codul nostru: aceeasi incercare + acelasi cod, din oricare dintre cele doua stari in care poate sta
    const casClip = async (patch: Record<string, unknown>): Promise<Scris> => rezultatScriere(await db.from('marketing_postari')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', ps.id).in('status', ['in_procesare', 'de_verificat']).eq('publicare_incercare', ps.publicare_incercare).eq('fb_video_id', String(ps.fb_video_id)).select('id'));
    const conflict = { ok: false, stare: ps.status, error: 'Starea postării s-a schimbat între timp; reîncarcă pagina.' };
    const eroareScriere = { ok: false, stare: ps.status, error: 'Rezultatul verificării nu a putut fi salvat (eroare la scriere); starea rămâne cea de dinainte, reîncearcă.' };
    const dupaScriere = (s: Scris, reusit: { ok: boolean; stare: string; mesaj?: string; error?: string; permalink?: string }) => s === 'ok' ? reusit : s === 'conflict' ? conflict : eroareScriere;
    let stare = String(ps.status);
    if (stare === 'in_publicare') {
      const inceput = Date.parse(String(ps.publicare_inceput_la || ''));
      if (!(Date.now() - inceput > INCERCARE_BLOCATA_MS)) return { ok: true, stare, mesaj: 'Publicarea e în curs. Mai verifică peste câteva minute.' };
      const w = await cas('in_publicare', { status: 'de_verificat', eroare: `Publicarea s-a întrerupt fără răspuns. ${MESAJ_NECLAR}` });
      if (w !== 'ok') return w === 'conflict' ? conflict : eroareScriere;
      stare = 'de_verificat';
    }
    let PT = ptDat || '';
    let paginaId = '';
    // rezultatul citirii clipului nostru, comun pentru in_procesare si de_verificat (cu cod cunoscut); null = Facebook spune ca inca il prelucreaza
    const rezultatClip = async (s: { gata: boolean; eroare: string | null; permalink: string }) => {
      if (s.gata) return dupaScriere(await casClip({ status: 'publicata', ...cuLink(s.permalink), eroare: null }), { ok: true, stare: 'publicata', permalink: s.permalink || ps.fb_permalink || '', mesaj: 'Clipul e pe pagină.' });
      if (s.eroare) {
        const motiv = `Facebook nu a putut prelucra clipul: ${s.eroare}. Clipul nu a apărut; postarea se poate aproba din nou.`;
        return dupaScriere(await casClip({ status: 'eroare', eroare: motiv }), { ok: false, stare: 'eroare', error: motiv });
      }
      return null;
    };
    try {
      if (!PT || stare === 'de_verificat') { const p = await pagina(); PT = p.access_token as string; paginaId = String(p.id); }
      if (stare === 'in_procesare') {
        const r = await rezultatClip(await stareClip(String(ps.fb_video_id), PT));
        if (r) return r;
        // Facebook spune explicit ca il prelucreaza: ramane in_procesare, oricat (fara cale de republicare); doar updated_at (rotatia din cron,
        // iar dupa prima zi ceasul il mai verifica doar la CLIP_VERIFICARE_RARA_MS de la ultima verificare). Rezultatul scrierii conteaza
        // (r5 Jakarinos P2): nescris = ceasul il tot cheama la fiecare tick; conflict = randul s-a schimbat intre citire si scriere.
        const wp = await cas('in_procesare', {});
        if (wp !== 'ok') return wp === 'conflict' ? conflict : eroareScriere;
        return { ok: true, stare, mesaj: clipVechi(ps.publicare_inceput_la, Date.now())
          ? 'Facebook încă prelucrează clipul, de peste o zi. Se mai verifică din când în când (la câteva ore); clipul NU se retrimite. Poți apăsa și „Verifică acum”.'
          : 'Facebook încă prelucrează clipul. Apare pe pagină când e gata (de obicei câteva minute).' };
      }
      if (stare === 'de_verificat') {
        // clipul cu codul NOSTRU (fb_video_id, intors de Facebook la trimitere) se citeste direct, nu prin candidati (descrierea poate fi
        // schimbata pe Facebook): gata -> publicata, eroare -> eroare, "se prelucreaza" -> inapoi in_procesare (Facebook l-a confirmat: nu e
        // nimic de verificat pe pagina si nicio cale de republicare); necitibil -> ramane la om, cu motivul spus.
        if (ps.fb_video_id != null && ID_GRAPH.test(String(ps.fb_video_id))) {
          let s: { gata: boolean; eroare: string | null; permalink: string } | null = null;
          let motivNecitit = '';
          try { s = await stareClip(String(ps.fb_video_id), PT); }
          catch (e) { motivNecitit = (e as Error)?.message || String(e); }
          if (s) {
            const r = await rezultatClip(s);
            if (r) return r;
            return dupaScriere(await casClip({ status: 'in_procesare', eroare: null }),
              { ok: true, stare: 'in_procesare', mesaj: 'Facebook confirmă că încă prelucrează clipul trimis; se verifică din nou automat și NU se retrimite.' });
          }
          // 20270318a r3 (Jakarinos P2-02): codul e cunoscut, iar starea nu s-a putut citi: alt clip de pe pagina nu poate fi legat oricum
          // (`confirma` il refuza), iar „Nu a aparut” nu exista pentru acest rand → fara cautare pe pagina si fara candidati; doar motivul
          // si ce poate face omul.
          return { ok: true, stare, candidati: [], incompleta: false, incercare: ps.publicare_incercare,
            mesaj: `Clipul are codul primit de la Facebook, dar starea lui nu a putut fi citită acum (${motivNecitit}). Nu se retrimite și nu se leagă de alt clip: apasă „Verifică acum” mai târziu.` };
        }
        const { lista: candidati, incompleta } = await cautaCandidati(ps, paginaId, PT);
        const liberi = candidati.filter((c) => c.legata_de == null);
        const nota = incompleta ? ' Nu am putut citi toată pagina de Facebook: uită-te și tu pe pagină.' : '';
        return {
          ok: true, stare, candidati, incompleta, incercare: ps.publicare_incercare,
          mesaj: (liberi.length
            ? `Am găsit pe pagină ${liberi.length === 1 ? 'o postare' : `${liberi.length} postări`} cu același text. Deschide linkul și confirmă dacă e aceasta; dacă nu, apasă „Nu a apărut”.`
            : 'Nu am găsit-o pe pagină. Uită-te și tu pe pagina de Facebook: dacă nu a apărut, apasă „Nu a apărut”.') + nota,
        };
      }
      return { ok: true, stare, mesaj: 'Nu e nimic de verificat.' };
    } catch (e) {
      // verificarea nu schimba starea la eroare (se poate repeta, oricat: necunoscut nu e nici gata, nici esec); clipul trece la coada rotatiei
      // (daca nici rotatia nu s-a putut scrie, se spune: ceasul il va chema iar la tick-ul urmator)
      const rotatie = stare === 'in_procesare' ? await cas('in_procesare', {}) : 'ok';
      return { ok: false, stare, error: `Verificarea nu a mers acum: ${(e as Error)?.message || e}${rotatie === 'ok' ? '' : ' (nici ultima verificare nu s-a putut consemna)'}` };
    }
  }

  // r4 (Astra 6.3 P1-05): un link gol de la Facebook nu sterge linkul deja salvat pe rand (coloana lipseste din UPDATE).
  function cuLink(link: string) { return link ? { fb_permalink: link } : {}; }

  // Starea clipului la Facebook. Doar valorile documentate ale lui video_status sunt un raspuns: 'ready' (gata cand si publicarea e
  // completa), 'error' (prelucrarea a esuat), 'processing' (se prelucreaza). Orice altceva - camp lipsa, alt text, raspuns 200 fara status
  // (20270318a r2, Astra 6.3 P2-03) - NU inseamna "se prelucreaza": e o citire fara rezultat (GraphEroare, nesigura), nimic nu se schimba.
  async function stareClip(videoId: string, PT: string) {
    const v = await graph(`${videoId}?fields=status,permalink_url`, { tok: PT });
    const vs = v?.status?.video_status;
    if (typeof vs !== 'string' || !STARI_CLIP.has(vs)) {
      throw new GraphEroare(`Facebook nu a spus starea clipului (${vs === undefined ? 'fără stare' : String(vs).slice(0, 40)})`, false);
    }
    const pub = String(v.status?.publishing_phase?.status || 'complete');
    return {
      gata: vs === 'ready' && pub === 'complete',
      eroare: vs === 'error' ? String(v.status?.processing_phase?.error?.message || 'eroare de prelucrare') : null,
      permalink: linkComplet(v.permalink_url),
    };
  }

  // Candidatii de pe pagina pentru o incercare cu raspuns neclar: postari / clipuri cu EXACT textul postarii, aparute in fereastra
  // [inceputul incercarii - 2 min, + 60 min]; fiecare cu randul ERP de care e deja legat (legata_de). Continut extern: id-urile intra in
  // filtru doar cu forma unui id Graph, linkurile doar spre facebook.com.
  // r2 Jakarinos P2: fara trunchiere - se citesc paginile (cursorul `after`, construit de noi, nu linkul `next` primit) pana cand pagina
  // coboara sub inceputul ferestrei sau nu mai exista pagini; peste CANDIDATI_PAGINI_MAX pagini cautarea e semnalata `incompleta`.
  async function cautaCandidati(ps: any, paginaId: string, PT: string): Promise<{ lista: Candidat[]; incompleta: boolean }> {
    const text = String(ps.text_postare || '').trim();
    const inceput = Date.parse(String(ps.publicare_inceput_la || ''));
    if (!text || Number.isNaN(inceput)) return { lista: [], incompleta: false };
    const video = !!ps.clip;
    const deLa = inceput - 120000;
    const panaLa = inceput + 3600000;
    const gasiti: { id: string; video: boolean; permalink: string; t: number }[] = [];
    let after = '';
    let incompleta = true;
    for (let pag = 0; pag < CANDIDATI_PAGINI_MAX; pag++) {
      const cursor = after ? `&after=${encodeURIComponent(after)}` : '';
      const r = video
        ? await graph(`${paginaId}/videos?fields=id,description,permalink_url,created_time&limit=50${cursor}`, { tok: PT })
        : await graph(`${paginaId}/posts?fields=id,message,permalink_url,created_time&limit=50${cursor}`, { tok: PT });
      if (!Array.isArray(r?.data)) break;   // raspuns cu alta forma: cautarea ramane incompleta (spus omului)
      const date = r.data;
      let celMaiVechi = Infinity;
      for (const x of date) {
        const t = dataGraph(x?.created_time);
        if (Number.isFinite(t)) celMaiVechi = Math.min(celMaiVechi, t);
        if (!ID_GRAPH.test(String(x?.id ?? ''))) continue;
        if (String((video ? x.description : x.message) || '').trim() !== text) continue;
        if (!(Number.isFinite(t) && t >= deLa && t <= panaLa)) continue;
        if (!gasiti.some((g) => g.id === String(x.id))) gasiti.push({ id: String(x.id), video, permalink: linkComplet(x.permalink_url), t });
      }
      // completa DOAR daca lista s-a terminat (fara `next`) sau a coborat sub inceputul ferestrei (Facebook da intai cele noi);
      // o pagina goala CU continuare se sare (r3 Jakarinos P2); continuare fara cursor bun / care nu avanseaza = incompleta
      if (celMaiVechi < deLa || !r?.paging?.next) { incompleta = false; break; }
      const urm = r?.paging?.cursors?.after;
      if (typeof urm !== 'string' || !/^[A-Za-z0-9_\-=%]{1,512}$/.test(urm) || urm === after) break;
      after = urm;
    }
    if (!gasiti.length) return { lista: [], incompleta };
    const legate: any[] = [];
    for (let i = 0; i < gasiti.length; i += 50) {
      const bucata = gasiti.slice(i, i + 50).map((g) => g.id).join(',');
      const { data, error } = await db.from('marketing_postari').select('id, fb_post_id, fb_video_id')
        .or(`fb_post_id.in.(${bucata}),fb_video_id.in.(${bucata})`);
      if (error) throw new Error('legăturile existente nu au putut fi verificate');
      legate.push(...(data || []));
    }
    return {
      incompleta,
      lista: gasiti.map((g) => ({
        id: g.id, video: g.video, permalink: g.permalink, la: new Date(g.t).toISOString(),
        legata_de: legate.find((l: any) => l.id !== ps.id && (l.fb_post_id === g.id || l.fb_video_id === g.id))?.id ?? null,
      })),
    };
  }

});
