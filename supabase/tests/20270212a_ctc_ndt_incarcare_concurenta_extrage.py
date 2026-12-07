# Extractorul probei de concurență 20270212a (supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.sh): scrie în <dir>
#   baza.sql      — scheletele (fără CREATE ROLE: rolurile le face scriptul), 20260924, fn_ctc_autorizatii_drept VERBATIM din 20261222b, 20270111a de
#                   după $pre$ (marcajul runnerului pus aici), fn_ctc_drept VERBATIM din 20270122a, 20270212a de după $pre$ (marcajul pus aici)
#   fixturi.sql   — fixturile din specificația JSON
#   scenarii.txt  — numele scenariilor, în ordine; sc/<nume>/… — fișierele fiecărui scenariu (vezi scriptul)
# Folosit și de proba PGlite (secțiunea 6) ca să încarce EXACT aceeași bază. Fără dependențe în afara bibliotecii standard.
# Rulare: python3 supabase/tests/20270212a_ctc_ndt_incarcare_concurenta_extrage.py <radacina_repo> <dir_iesire>
import json, os, sys

rad, d = sys.argv[1], sys.argv[2]
citeste = lambda rel: open(os.path.join(rad, rel), encoding='utf-8').read().replace('\r', '')

def una(t, sub, nume):
    if t.count(sub) != 1:
        sys.exit('%s: textul cautat apare de %d ori (astepta 1): %s' % (nume, t.count(sub), sub[:80]))
    return t.index(sub)

def dupa_pre(t, nume):
    i = una(t, '\nEND $pre$;\n', nume) + len('\nEND $pre$;\n')
    rest = t[i:]
    for interzis in ('DO $pre$', "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in rest:
            sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
    return rest

def functie_verbatim(t, semnatura, ultima, nume):
    i = una(t, 'CREATE FUNCTION public.' + semnatura, nume)
    j = t.index(ultima, i) + len(ultima)
    return t[i:j]

schelete = []
for rel in ('supabase/tests/20261222b_ctc_autorizatii_schelet.sql', 'supabase/tests/20270111a_ctc_autorizatii_ndt_schelet.sql',
            'supabase/tests/20270212a_ctc_ndt_incarcare_schelet.sql'):
    schelete.append('\n'.join(l for l in citeste(rel).split('\n') if not l.startswith('CREATE ROLE ')))
m0924 = citeste('supabase/migrations/20260924_ofertare_parteneri_documente.sql')
m22b = citeste('supabase/migrations/20261222b_ctc_autorizatii_citire.sql')
m11 = citeste('supabase/migrations/20270111a_ctc_autorizatii_ndt.sql')
m122 = citeste('supabase/migrations/20270122a_ctc_carte_schelet.sql')
m212 = citeste('supabase/migrations/20270212a_ctc_ndt_incarcare.sql')
drept22b = functie_verbatim(m22b, 'fn_ctc_autorizatii_drept()', 'REVOKE ALL ON FUNCTION public.fn_ctc_autorizatii_drept() FROM PUBLIC, anon, authenticated, service_role;', '20261222b')
drept122 = functie_verbatim(m122, 'fn_ctc_drept(p_scriere boolean)', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_drept(boolean) TO authenticated;', '20270122a')
marcaj = lambda nume: "SELECT set_config('gazpet.livrare_migrare', '%s:' || txid_current(), true);\n" % nume
baza = ('BEGIN;\n' + '\n'.join(schelete) + '\nCOMMIT;\n'
        + 'BEGIN;\n' + m0924 + '\nCOMMIT;\n'
        + 'BEGIN;\n' + drept22b + '\nCOMMIT;\n'
        + 'BEGIN;\n' + marcaj('20270111a_ctc_autorizatii_ndt') + dupa_pre(m11, '20270111a') + '\nCOMMIT;\n'
        + 'BEGIN;\n' + drept122 + '\nCOMMIT;\n'
        + 'BEGIN;\n' + marcaj('20270212a_ctc_ndt_incarcare') + dupa_pre(m212, '20270212a') + '\nCOMMIT;\n')
os.makedirs(d, exist_ok=True)
open(os.path.join(d, 'baza.sql'), 'w', encoding='utf-8', newline='\n').write(baza)

import re, secrets, time

def cheie7(decalaj_s=0):
    # UUID v7 (ecran r2: BD acceptă o cheie NOUĂ doar 10 minute de la momentul din cheie); decalaj_s = cu câte secunde e mai veche
    b = bytearray(secrets.token_bytes(16))
    t = int(time.time() * 1000) - decalaj_s * 1000
    for i in range(5, -1, -1):
        b[i] = t % 256
        t //= 256
    b[6] = 0x70 | (b[6] & 0x0f)
    b[8] = 0x80 | (b[8] & 0x3f)
    h = b.hex()
    return '%s-%s-%s-%s-%s' % (h[:8], h[8:12], h[12:16], h[16:20], h[20:])

text_spec = citeste('supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.json')
chei = {}
for simbol in sorted(set(re.findall(r'\{K[0-9A-Z]+(?:_M[0-9]+)?\}', text_spec))):
    m = re.match(r'\{K[0-9A-Z]+(?:_M([0-9]+))?\}', simbol)
    chei[simbol] = cheie7(int(m.group(1)) if m.group(1) else 0)
    text_spec = text_spec.replace(simbol, chei[simbol])
spec = json.loads(text_spec)
conturi = spec['conturi']
open(os.path.join(d, 'fixturi.sql'), 'w', encoding='utf-8', newline='\n').write(';\n'.join(spec['fixturi']) + ';\n')

def prolog(cont):
    uid = conturi[cont]
    return ("SET LOCAL ROLE authenticated;\nSELECT set_config('request.jwt.claim.sub', '%s', true);\n"
            "SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);\n" % (uid, uid))

nume = []
for sc in spec['scenarii']:
    n = sc['nume']
    if not n.replace('_', '').isalnum() or n in nume:
        sys.exit('nume de scenariu invalid / repetat: ' + n)
    nume.append(n)
    s = os.path.join(d, 'sc', n)
    os.makedirs(s, exist_ok=True)
    scrie = lambda f, t: open(os.path.join(s, f), 'w', encoding='utf-8', newline='\n').write(t)
    scrie('ce', sc['ce'] + '\n')
    scrie('pregatire_pg.sql', ''.join(x + ';\n' for x in sc.get('pregatire_pg', [])))
    scrie('pregatire_adm.sql', (prolog('ADM') + ''.join(x + ';\n' for x in sc['pregatire_adm'])) if sc.get('pregatire_adm') else '')
    if sc.get('a'):
        scrie('a_prolog.sql', prolog(sc['a']['cont']))
        scrie('a.sql', sc['a']['sql'] + ';\n')
    scrie('b_prolog.sql', prolog(sc['b']['cont']))
    scrie('b.sql', '\\echo REZ_START\n' + sc['b']['sql'] + ';\n')
    scrie('asteptat_sqlstate', sc['asteptat_b']['sqlstate'])
    scrie('asteptat_rez', sc['asteptat_b'].get('rez', ''))
    for q, v in sc['verificari']:
        if '\t' in q or '\n' in q:
            sys.exit(n + ': interogarea de verificare are TAB / LF')
    scrie('verificari.tsv', ''.join('%s\t%s\n' % (q, v) for q, v in sc['verificari']))
open(os.path.join(d, 'scenarii.txt'), 'w', encoding='utf-8', newline='\n').write(''.join(x + '\n' for x in nume))
print('     extras: baza %d caractere, %d scenarii' % (len(baza), len(nume)))
