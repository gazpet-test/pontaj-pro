"""Evaluarea (CPU, fara retea): zonele setului in citirile vechi (LightOn-2, MinerU-Pro, de pe disc) si in citirile noi (citiri/<model>).
Iese in <iesire>: rezultate.json (cifrele), zone_rezultate.jsonl (zona cu zona), raport.md, la_om.md. Textele din documente raman
DOAR in <iesire> (paw-data), niciodata in repo.

Ce se numara (nimic nu dispare tacit, L12): o zona se evalueaza doar daca dezacordul se reface identic din citirile de pe disc
(altfel 'nereprodus') si daca ancorele de consens exista (altfel 'nelocalizabil:<motiv>', la fel pentru toti cititorii). Un cititor
care nu gaseste zona (ancora lipsa / neunica, rand nealiniat, citire esuata) primeste ESEC pe zona (CER 1), nu e scos din numitor."""
import collections
import json
import pathlib
import statistics

from ocr_local.compare import TABLE_MARK

from . import cai
from .zone import (acelasi_item, ancore_consens, cheie_rand, consens_pastrat, fara_spatii, flux, forma_comparatie, itemi_refacuti,
                   randuri_chei, scor_rand, scor_rand_absent, scor_text, zona_rand, zona_text)
from .setul import TIPURI_RAND

VECHI = ('lighton', 'mineru')
CATEGORII = ('toate', 'cifre', 'tabel', 'text', 'diacritice', 'rusa', 'marcaje')


def _json(p): return json.loads(pathlib.Path(p).read_text(encoding='utf-8'))


class Surse:
    """Citirile de pe disc, cu cache pe banda. Vechi: <plan>/pageNNNN/<banda>/<cititor>/{raw.txt,result.json} (citire doar)."""
    def __init__(self, iesire, modele):
        self.iesire, self.modele = cai.locala(iesire), modele; self._plan = {}; self._vechi = {}; self._nou = {}

    def banda(self, plan, plan_dir, band_id):
        if plan not in self._plan:
            self._plan[plan] = {b['id']: b for b in _json(cai.locala(plan_dir) / 'plan.json')['bands']}
        return self._plan[plan].get(band_id)

    def vechi(self, plan, plan_dir, page, band_id):
        k = (plan, band_id)
        if k not in self._vechi:
            got = {}
            for r in VECHI:
                d = cai.sub(plan_dir, 'page%04d/%s/%s' % (page, band_id, r))
                if (d / 'result.json').is_file() and (d / 'raw.txt').is_file():
                    got[r] = ((d / 'raw.txt').read_bytes().decode('utf-8'), _json(d / 'result.json'))
            self._vechi[k] = got if len(got) == 2 else None
        return self._vechi[k]

    def nou(self, model, plan, band_id):
        """(text, meta) sau (None, motiv)."""
        k = (model, plan, band_id)
        if k not in self._nou:
            d = self.iesire / 'citiri' / model / plan / band_id
            if not (d / 'result.json').is_file(): self._nou[k] = (None, 'citire_lipsa')
            else:
                m = _json(d / 'result.json')
                self._nou[k] = ((d / 'text.md').read_bytes().decode('utf-8'), m) if m.get('ok') else (None, 'citire_esuata')
        return self._nou[k]


def _forma(z, extras):
    if extras is None: return None
    return tuple(cheie_rand(extras)) if z['tip'] in TIPURI_RAND else fara_spatii(extras)


def evalueaza_zona(z, s, modele, refacute):
    r = {'zona': z['zona'], 'selectie': z['selectie'], 'categorii': z['categorii'], 'decizie': z['decizie'], 'tip': z['tip'],
         'image': str(cai.sub(z['plan_dir'], z['image'])), 'scoruri': {}, 'extras': {}, 'motive': {}}
    v = s.vechi(z['plan'], z['plan_dir'], z['page'], z['band']); band = s.banda(z['plan'], z['plan_dir'], z['band'])
    if v is None or band is None: r['status'] = 'citiri_vechi_lipsa'; return r
    (raw_l, res_l), (raw_m, res_m) = v['lighton'], v['mineru']
    k = (z['plan'], z['band'])
    if k not in refacute: refacute[k] = itemi_refacuti(band, raw_l, res_l, raw_m, res_m)
    it = refacute[k].get(z['id'])
    if not acelasi_item(z, it): r['status'] = 'nereprodus'; return r
    if z.get('selectie') == 'la_om' and not z.get('suportat', True): r['status'] = 'tip_banda_vezi_citirea_intreaga'; return r
    sa, sb, _ = forma_comparatie(raw_l, raw_m)
    if z['tip'] in TIPURI_RAND:
        extrage = lambda raw: zona_rand(it, sa, sb, raw)
    else:
        adv = (z.get('adevar') or {}).get('text') or ''
        if TABLE_MARK in (z['citire_lighton'] or '') + (z['citire_mineru'] or '') + adv: r['status'] = 'exclus_marcaj_tabel'; return r
        alte = [tuple(x['pozitie']['lighton']) for x in refacute[k].values() if x['tip'] == 'text' and x['id'] != z['id']]
        sus, jos, motiv = ancore_consens(it, alte, sa)
        if motiv: r['status'] = 'nelocalizabil:' + motiv; return r
        extrage = lambda raw: zona_text(sus, jos, flux(raw))
    r['status'] = 'ok'; r['_forma'] = {}
    for cit in VECHI + tuple(modele):
        if cit == 'lighton': raw, st0 = raw_l, None
        elif cit == 'mineru': raw, st0 = raw_m, None
        else:
            raw, meta = s.nou(cit, z['plan'], z['band']); st0 = None if raw is not None else meta
        ex, st = (None, st0) if st0 else extrage(raw)
        r['extras'][cit] = (' | '.join(ex) if isinstance(ex, list) else ex); r['motive'][cit] = st
        r['_forma'][cit] = _forma(z, ex)
        a = z.get('adevar')
        if z['selectie'] == 'aur':
            if z['tip'] in TIPURI_RAND and a.get('absent'):
                sc = scor_rand_absent(a['rand_fals'], raw) if not st0 else dict(scor_rand([], None), rand_absent=True)
            elif z['tip'] in TIPURI_RAND:
                sc = scor_rand(a['celule'], ex)
                sc['prezent'] = not st0 and cheie_rand(a['celule']) in randuri_chei(raw)
            else:
                sc = scor_text(a['text'], ex); ref = fara_spatii(a['text'])
                sc['prezent'] = None if not ref else (not st0 and ref in fara_spatii(flux(raw)[0]))
            r['scoruri'][cit] = sc
        elif z['selectie'] == 'diacritice':
            ref = z['referinta_proxy']; alt = 'mineru' if ref == 'lighton' else 'lighton'
            if z['tip'] in TIPURI_RAND:
                cr, ca = z['celule_' + ref], z['celule_' + alt]
                sc = scor_rand(cr, ex) if cr is not None else None
                sc_alt = scor_rand(ca, ex) if (sc is not None and ca is not None) else None
            else:
                sc = scor_text(z['citire_' + ref] or '', ex); sc_alt = scor_text(z['citire_' + alt] or '', ex)
            if sc is not None: sc['egal_cu_saracul'] = bool(sc_alt and sc_alt['exact_norm'])
            r['scoruri'][cit] = sc
    if z['selectie'] == 'aur':  # acord fals: cititorul nou da EXACT ce a dat un cititor vechi, iar acela e gresit
        f = r.pop('_forma')
        for m in modele:
            for vch in VECHI:
                if f[m] is not None and f[m] == f[vch]:
                    gres = not r['scoruri'][vch]['exact_norm']
                    r['scoruri'][m]['acord_' + ('fals_' if gres else 'corect_') + vch] = True
    else: r.pop('_forma', None)
    return r


def _medie(x): return round(sum(x) / len(x), 4) if x else None


def agrega(rez, cititori):
    out = {}
    for cit in cititori:
        o = out[cit] = {'aur': {}, 'diacritice': {}}
        for cat in CATEGORII:
            zs = [r for r in rez if r['selectie'] == 'aur' and r['status'] == 'ok' and cat in r['categorii'] and r['scoruri'].get(cit)]
            if not zs: continue
            sc = [r['scoruri'][cit] for r in zs]; cif = [r['scoruri'][cit] for r in zs if 'cifre' in r['categorii']]
            d = [x['diacritice'] for x in sc if x.get('diacritice')]
            o['aur'][cat] = {
                'n': len(sc), 'localizate': sum(x['localizat'] for x in sc), 'exact': sum(x['exact'] for x in sc),
                'exact_norm': sum(x['exact_norm'] for x in sc), 'continut': sum(x.get('continut', x['exact_norm']) for x in sc),
                'prezent_in_banda': sum(bool(x.get('prezent')) for x in sc),
                'n_cifre': len(cif), 'cifre_egale': sum(x['cifre_egale'] for x in cif),
                'cer_medie': _medie([x['cer'] for x in sc]), 'cer_medie_localizate': _medie([x['cer'] for x in sc if x['localizat']]),
                'diacritice': [sum(x[0] for x in d), sum(x[1] for x in d)], 'diacritice_in_plus': sum(x.get('diacritice_in_plus', 0) for x in sc),
                **{k: sum(bool(x.get(k)) for x in sc) for k in ('acord_fals_lighton', 'acord_fals_mineru', 'acord_corect_lighton', 'acord_corect_mineru')}}
        for cat in CATEGORII:
            zs = [r for r in rez if r['selectie'] == 'diacritice' and r['status'] == 'ok' and cat in r['categorii'] and r['scoruri'].get(cit)]
            if not zs: continue
            sc = [r['scoruri'][cit] for r in zs]; d = [x['diacritice'] for x in sc if x.get('diacritice')]
            o['diacritice'][cat] = {'n': len(sc), 'localizate': sum(x['localizat'] for x in sc), 'egal_cu_bogatul': sum(x['exact_norm'] for x in sc),
                                    'egal_cu_saracul': sum(bool(x.get('egal_cu_saracul')) for x in sc),
                                    'diacritice': [sum(x[0] for x in d), sum(x[1] for x in d)],
                                    'diacritice_in_plus': sum(x.get('diacritice_in_plus', 0) for x in sc)}
    return out


def autoverificare(rez):
    """Pe zonele aur cu decizia ales_<cititor>, cititorul ales trebuie sa-si regaseasca EXACT textul (altfel extragerea e gresita)."""
    gres = []; n = 0
    for r in rez:
        if r['selectie'] != 'aur' or r['status'] != 'ok' or r['decizie'] not in ('ales_lighton', 'ales_mineru'): continue
        cit = r['decizie'].split('_', 1)[1]; n += 1
        if not r['scoruri'][cit]['exact']: gres.append({'zona': r['zona'], 'cititor': cit, 'motiv': r['motive'].get(cit), 'extras': r['extras'].get(cit)})
    return {'zone': n, 'gresite': len(gres), 'detalii': gres}


def timp_si_memorie(set_doc, s, modele):
    out = {}
    for cit in VECHI + tuple(modele):
        sec, pe_pag, ok, esuate = [], collections.defaultdict(list), 0, 0
        for b in set_doc['benzi']:
            if cit in VECHI:
                v = s.vechi(b['plan'], b['plan_dir'], b['page'], b['band']); m = v[cit][1] if v else None
            else:
                d = s.iesire / 'citiri' / cit / b['plan'] / b['band'] / 'result.json'; m = _json(d) if d.is_file() else None
            if m is None: pe_pag[(b['plan'], b['page'])].append(None); continue
            ok += bool(m.get('ok')); esuate += not m.get('ok')
            if isinstance(m.get('seconds'), (int, float)): sec.append(m['seconds']); pe_pag[(b['plan'], b['page'])].append(m['seconds'])
            else: pe_pag[(b['plan'], b['page'])].append(None)
        pagini = [sum(x) for x in pe_pag.values() if x and None not in x]
        o = {'benzi': len(set_doc['benzi']), 'citite_ok': ok, 'esuate': esuate, 's_banda_mediana': round(statistics.median(sec), 2) if sec else None,
             's_pagina_medie': round(sum(pagini) / len(pagini), 2) if pagini else None, 'pagini_complete': len(pagini), 'pagini': len(pe_pag)}
        if cit not in VECHI:
            st = s.iesire / 'citiri' / cit / 'stare.json'
            if st.is_file():
                j = _json(st)
                o.update(status=j.get('status'), memorie_max_mib=j.get('memorie_max_mib'), memorie_inainte_mib=j.get('memorie_inainte_mib'),
                         memorie_total_mib=j.get('memorie_total_mib'), incarcare_s=j.get('incarcare_s'), oprit_curat=j.get('oprit_curat'),
                         revizie=j.get('revizie'), adaptor=j.get('adaptor'))
        else: o['nota'] = 'timpi din rularea de productie (coada OCR), alte conditii'
        out[cit] = o
    return out


def consens(set_doc, s, modele):
    out = {m: [0, 0, 0, 0, 0] for m in modele}  # pastrati, total, cifre pastrate, cifre total, benzi
    for b in set_doc['benzi']:
        v = s.vechi(b['plan'], b['plan_dir'], b['page'], b['band'])
        if v is None or not (v['lighton'][1].get('ok') and v['mineru'][1].get('ok')): continue
        for m in modele:
            t, _ = s.nou(m, b['plan'], b['band'])
            if t is None: continue
            x = consens_pastrat(v['lighton'][0], v['mineru'][0], t)
            for i in range(4): out[m][i] += x[i]
            out[m][4] += 1
    return {m: {'benzi': x[4], 'tokeni_consens': x[1], 'pastrati': x[0], 'cifre_consens': x[3], 'cifre_pastrate': x[2]} for m, x in out.items()}


def ruleaza(set_doc, iesire, modele):
    iesire = cai.locala(iesire); s = Surse(iesire, modele); refacute = {}; rez = []
    for z in set_doc['zone']: rez.append(evalueaza_zona(z, s, modele, refacute))
    cit = VECHI + tuple(modele)
    rezultate = {'set_versiune': set_doc.get('versiune'), 'set_numarare': set_doc.get('numarare'), 'modele': list(modele),
                 'status_zone': {sel: dict(collections.Counter(r['status'] for r in rez if r['selectie'] == sel)) for sel in ('aur', 'la_om', 'diacritice')},
                 'autoverificare': autoverificare(rez), 'pe_cititor': agrega(rez, cit),
                 'timp_memorie': timp_si_memorie(set_doc, s, modele), 'consens': consens(set_doc, s, modele)}
    (iesire / 'rezultate.json').write_text(json.dumps(rezultate, ensure_ascii=False, indent=1), encoding='utf-8')
    with (iesire / 'zone_rezultate.jsonl').open('w', encoding='utf-8') as f:
        for r in rez: f.write(json.dumps(r, ensure_ascii=False) + '\n')
    (iesire / 'raport.md').write_text(raport(rezultate, cit), encoding='utf-8')
    (iesire / 'la_om.md').write_text(la_om(set_doc, rez, cit), encoding='utf-8')
    return rezultate


# ---------- rapoarte ----------
def _p(a, b): return '-' if not b else '%d/%d (%.0f%%)' % (a, b, 100.0 * a / b)


def raport(R, cit):
    L = ['# Banc OCR - cititori noi (rezultate)', '',
         'Setul = DOAR zonele unde LightOn-2 si MinerU-Pro NU s-au inteles (cazurile grele). Pe zonele „aur”, unul dintre cei doi',
         'vechi are dreptate prin constructie (ales_lighton / ales_mineru), deci scorurile lor de aici NU sunt calitatea lor generala;',
         'sunt reperul fata de care se vede daca un model nou rezolva singur cazurile grele.', '',
         '- exact = identic dupa unificarea spatiilor; exact_norm = si fara spatii, ș = ş; cifre = aceleasi numere, in ordine;',
         '- CER = distanta de editare / lungimea adevarului (zona negasita = 1); diacritice = cate din adevar se regasesc pe loc;',
         '- acord fals cu X = modelul nou da EXACT ce a dat X, iar X e gresit (periculos intr-o pereche: dezacordul dispare).', '']
    a = R['autoverificare']
    L += ['## Autoverificare', '', 'Zone ales_* in care cititorul ales trebuie sa-si regaseasca textul: %d, gresite: %d %s' % (
        a['zone'], a['gresite'], '(OK)' if not a['gresite'] else '(ATENTIE: extragerea are probleme, cifrele de mai jos nu sunt sigure)'), '']
    L += ['## Starea zonelor', '', '```', json.dumps(R['status_zone'], ensure_ascii=False, indent=1), '```', '']
    for cat in CATEGORII:
        rows = [(c, R['pe_cititor'][c]['aur'].get(cat)) for c in cit]
        if not any(x for _, x in rows): continue
        L += ['## Aur - %s' % cat, '', '| cititor | n | localizate | exact | exact_norm | cifre | CER mediu | diacritice | acord fals LightOn | acord fals MinerU |',
              '|---|---|---|---|---|---|---|---|---|---|']
        for c, x in rows:
            if not x: continue
            L.append('| %s | %d | %s | %s | %s | %s | %s | %s | %d | %d |' % (
                c, x['n'], _p(x['localizate'], x['n']), _p(x['exact'], x['n']), _p(x['exact_norm'], x['n']),
                _p(x['cifre_egale'], x['n_cifre']), x['cer_medie'], _p(*x['diacritice']), x['acord_fals_lighton'], x['acord_fals_mineru']))
        L.append('')
    L += ['## Diacritice (proxy pe dezacorduri „fara_ai”: referinta = citirea veche cu mai multe diacritice, NU adevar confirmat)', '',
          '| cititor | n | egal cu cea bogata | egal cu cea saraca | diacritice pastrate | diacritice in plus |', '|---|---|---|---|---|---|']
    for c in cit:
        x = R['pe_cititor'][c]['diacritice'].get('toate')
        if x: L.append('| %s | %d | %s | %s | %s | %d |' % (c, x['n'], _p(x['egal_cu_bogatul'], x['n']), _p(x['egal_cu_saracul'], x['n']),
                                                           _p(*x['diacritice']), x['diacritice_in_plus']))
    L += ['', '## Consens pastrat (tot textul benzilor citite identic de LightOn si MinerU)', '', '| model | benzi | tokeni | cifre |', '|---|---|---|---|']
    for m, x in R['consens'].items():
        L.append('| %s | %d | %s | %s |' % (m, x['benzi'], _p(x['pastrati'], x['tokeni_consens']), _p(x['cifre_pastrate'], x['cifre_consens'])))
    L += ['', '## Timp si memorie', '', '| cititor | benzi ok / total | esuate | s/banda (mediana) | s/pagina | VRAM max (MiB) | inainte | stare |',
          '|---|---|---|---|---|---|---|---|']
    for c, x in R['timp_memorie'].items():
        L.append('| %s | %d/%d | %d | %s | %s | %s | %s | %s |' % (c, x['citite_ok'], x['benzi'], x['esuate'], x['s_banda_mediana'], x['s_pagina_medie'],
                                                               x.get('memorie_max_mib', '-'), x.get('memorie_inainte_mib', '-'), x.get('status', x.get('nota', '-'))))
    L += ['', 'La vLLM memoria maxima e rezervarea serverului (--gpu-memory-utilization), nu necesarul minim: „incape” = serverul a pornit',
          'si a citit toate benzile cu setarea din modele.json pe placa de 16 GB.', '']
    return '\n'.join(L) + '\n'


def _bloc(t):
    t = '(nimic)' if t is None else t
    if len(t) > 2000: t = t[:2000] + '\n[... taiat la 2000 de caractere]'
    return ['~~~~', t.replace('~~~~', '~ ~ ~ ~'), '~~~~']


def la_om(set_doc, rez, cit):
    L = ['# Zone needs_human - citirile modelelor noi, pentru verificare pe imagine', '',
         'Nimic de aici nu e adevar: omul verifica pe imaginea benzii. Cifrele din scanari nu intra in ERP fara confirmare umana.', '']
    z_by = {z['zona']: z for z in set_doc['zone']}
    for r in rez:
        if r['selectie'] != 'la_om': continue
        z = z_by[r['zona']]
        L += ['## %s (%s, %s)' % (r['zona'], r['tip'], r['status']), '', 'Imagine: `%s`' % r['image'], '',
              'Motivul arbitrului: %s' % (z.get('motiv_decizie') or '-'), '']
        for c in cit:
            ex = r['extras'].get(c) if r['extras'] else (z.get('citire_' + c) if c in VECHI else None)
            L += ['**%s** (%s):' % (c, r['motive'].get(c, '-') if r['motive'] else '-')] + _bloc(ex) + ['']
    return '\n'.join(L) + '\n'
