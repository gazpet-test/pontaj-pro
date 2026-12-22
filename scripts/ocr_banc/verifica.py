"""Verificarea unui model INAINTE de citire: numele exact pe Hugging Face, revizia fixata (sha), licenta si amprentele greutatilor.

- Doar GET pe API-ul public Hugging Face (metadate: /api/models/<repo>[/revision/<rev>]?blobs=true). Nicio imagine sau text din
  documente nu pleaca: cererea contine doar numele depozitului.
- Licenta: permisa doar din lista modele.json (apache-2.0, mit, bsd). Necomerciala / „research” = REFUZ. Alta (ex. 'other') =
  refuz pana cand un om citeste licenta si o accepta explicit (--licenta-acceptata '<repo>=<licenta>'), inregistrat in manifest.
- Greutatile locale (dupa descarcare): SHA-256 pe fiecare fisier; acolo unde Hugging Face da amprenta LFS a fisierului cu acelasi
  nume, trebuie sa fie identica (altfel refuz). Manifestul (<iesire>/modele/<model>.json) e cerut de `citeste`, care reverifica
  amprentele inainte de pornire."""
import hashlib
import json
import pathlib
import re
import urllib.error
import urllib.request

from . import cai

API = 'https://huggingface.co/api/models/'
REPO = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$')
REV = re.compile(r'^[0-9a-f]{40}$')
INTERZIS = re.compile(r'(^|[-_. ])nc([-_. ]|$)|non-?commercial|research|academic', re.I)


def info_hf(repo, revizie=None, deschide=urllib.request.urlopen):
    if not REPO.match(repo or ''): raise SystemExit('nume de depozit invalid: %r' % repo)
    if revizie is not None and not REV.match(revizie): raise SystemExit('revizia trebuie sa fie un sha complet (40 hex): %r' % revizie)
    url = API + repo + ('/revision/' + revizie if revizie else '') + '?blobs=true'
    req = urllib.request.Request(url, headers={'User-Agent': 'ocr-banc'})
    try:
        with deschide(req, timeout=30) as r: return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise SystemExit('Hugging Face: %s -> HTTP %d (depozit / revizie inexistenta sau privata?)' % (repo, e.code))


def licenta(info):
    cd = info.get('cardData') or {}
    lic = cd.get('license')
    if isinstance(lic, list): lic = ','.join(map(str, lic))
    if not lic:
        t = [x.split(':', 1)[1] for x in info.get('tags') or [] if isinstance(x, str) and x.startswith('license:')]
        lic = ','.join(t) or None
    return (lic or '').strip().lower() or None, cd.get('license_name'), cd.get('license_link')


def verdict_licenta(lic, nume, permise, acceptate, repo):
    """'permisa' | 'acceptata_om' | 'interzisa' | 'neclara'. Orice semn de uz necomercial castiga (si peste acceptare)."""
    texte = ' '.join(x for x in (lic, nume) if x)
    if texte and INTERZIS.search(texte): return 'interzisa'
    if lic and all(x.strip() in permise for x in lic.split(',')): return 'permisa'
    if acceptate.get(repo) and acceptate[repo].strip().lower() in (lic, (nume or '').lower()): return 'acceptata_om'
    return 'neclara'


def sha_fisier(p, bucata=1 << 24):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(bucata), b''): h.update(b)
    return h.hexdigest()


def fisiere_locale(radacina, tipare):
    r = cai.locala(radacina)
    out = sorted({p for t in tipare for p in r.glob(t) if p.is_file()})
    return r, out


def amprente_hf(infos):
    """{nume_fisier: sha256 LFS} pe toate depozitele modelului, doar pentru numele UNICE (basename), ca sa se poata lega de
    fisierele locale; un nume care apare de doua ori (ex. model.safetensors in doua depozite) nu se leaga - ramane neverificat."""
    pe_nume = {}
    for info in infos:
        for s in info.get('siblings') or []:
            lfs = s.get('lfs') or {}
            if lfs.get('sha256'): pe_nume.setdefault(pathlib.PurePosixPath(s['rfilename']).name, []).append(lfs['sha256'])
    return {k: v[0] for k, v in pe_nume.items() if len(v) == 1}


def verifica(cheie, cfg_all, *, revizie=None, doar_licenta=False, acceptate=None, deschide=urllib.request.urlopen):
    cfg = cfg_all['modele'][cheie]; acceptate = acceptate or {}; permise = set(cfg_all['licente_permise'])
    rev = revizie or cfg.get('revizie')
    depozite = [(cfg['repo'], rev)] + [(r, None) for r in cfg.get('repo_suplimentare', [])]
    man = {'model': cheie, 'repo': cfg['repo'], 'depozite': {}, 'refuz': []}; infos = []
    for repo, rv in depozite:
        info = info_hf(repo, rv, deschide); infos.append(info)
        lic, nume, link = licenta(info); v = verdict_licenta(lic, nume, permise, acceptate, repo)
        st = info.get('safetensors') or {}
        man['depozite'][repo] = {'id': info.get('id'), 'sha': info.get('sha'), 'lastModified': info.get('lastModified'),
                                 'licenta': lic, 'licenta_nume': nume, 'licenta_link': link, 'verdict_licenta': v,
                                 'acceptata_de_om': acceptate.get(repo), 'parametri': st.get('total'),
                                 'pipeline_tag': info.get('pipeline_tag'), 'library_name': info.get('library_name'),
                                 'gated': info.get('gated'), 'fisiere_hf': len(info.get('siblings') or [])}
        if info.get('id') != repo: man['refuz'].append('%s: Hugging Face raspunde cu alt id (%s) - corecteaza numele in modele.json' % (repo, info.get('id')))
        if v in ('interzisa', 'neclara'): man['refuz'].append('%s: licenta %s (%s)' % (repo, v, lic or nume or 'lipsa'))
        if info.get('gated'): man['refuz'].append('%s: depozit cu acces conditionat (gated) - nu-l folosim fara decizie' % repo)
        if repo == cfg['repo']: man['revizie_sha'] = info.get('sha')
    if doar_licenta: return man
    hf = amprente_hf(infos)
    rad, fis = fisiere_locale(cai.locala(cfg_all['dosar_modele']) / cfg['dosar'], cfg.get('greutati', ['*.safetensors']))
    if not fis: man['refuz'].append('nu exista greutati locale in %s (%s)' % (rad, cfg.get('greutati'))); return man
    loc = {}; nepotrivite = []; neverificate = []
    for p in fis:
        rel = p.relative_to(rad).as_posix(); h = sha_fisier(p); loc[rel] = h
        if p.name in hf:
            if hf[p.name] != h: nepotrivite.append(rel)
        else: neverificate.append(rel)
    man.update(dosar=str(rad), fisiere_sha256=loc, nepotrivite_hf=nepotrivite, neverificate_hf=neverificate,
               greutati_sha256=hashlib.sha256(json.dumps(loc, sort_keys=True).encode()).hexdigest(),
               octeti=sum(p.stat().st_size for p in fis))
    if nepotrivite: man['refuz'].append('greutati locale diferite de revizia %s: %s' % (man.get('revizie_sha'), nepotrivite))
    if cfg['adaptor'] == 'vllm' and not (rad / 'config.json').is_file(): man['refuz'].append('lipseste config.json in %s' % rad)
    if cfg['adaptor'] == 'paddle':
        # Paddle descarca singur si modele auxiliare (layout, deformare, stampile): fiecare dosar de model trebuie legat de un
        # depozit a carui licenta a fost verificata mai sus (dosare_paddle in modele.json); dosar nelegat = licenta necunoscuta = refuz
        baza = rad / 'official_models' if (rad / 'official_models').is_dir() else rad
        legate = cfg.get('dosare_paddle') or {}; verificate = {r for r, _ in depozite}
        man['dosare_paddle'] = sorted(p.name for p in baza.iterdir() if p.is_dir())
        for n in man['dosare_paddle']:
            if n not in legate: man['refuz'].append('dosarul Paddle %s nu e legat de un depozit verificat (dosare_paddle)' % n)
            elif legate[n] not in verificate: man['refuz'].append('dosarul Paddle %s -> %s, depozit neverificat (adauga-l la repo_suplimentare)' % (n, legate[n]))
    return man


def reverifica(manifest, cfg_all, cheie):
    """La pornirea citirii: aceleasi fisiere, aceleasi amprente (nimeni n-a inlocuit greutatile dupa verificare)."""
    cfg = cfg_all['modele'][cheie]
    if manifest.get('refuz'): raise SystemExit('manifestul are refuzuri: %s' % manifest['refuz'])
    rad, fis = fisiere_locale(cai.locala(cfg_all['dosar_modele']) / cfg['dosar'], cfg.get('greutati', ['*.safetensors']))
    loc = {p.relative_to(rad).as_posix(): sha_fisier(p) for p in fis}
    if loc != manifest.get('fisiere_sha256'): raise SystemExit('greutatile din %s s-au schimbat de la verificare - refuz' % rad)
    return True
