# Replica Python a normalizatorului de cod de sudură din server (fn_sud_cod_normalizeaza + fn_sud_tronson_nr,
# migrarea 20270114a, cu remedierea numerotată din 20270120a și seriile / BIS / NOU din 20270124a). Aceeași formă de ieșire ca jsonb-ul SQL.
# Paritatea se dovedește pe cazurile din cazuri_cod_sql.json, care sunt ieșirea REALĂ a funcției SQL (verificată cu PGlite de
# scripts/pglite/test_ndt_import_cod_local.mjs, care compară și un set generat SQL / JS / Python) și pe care le folosesc și testele JS.
#
# Detalii păstrate intenționat ca în SQL:
#   * btrim() din Postgres taie DOAR spațiile (nu TAB / rând nou), deci un TAB în față împiedică tăierea
#     prefixului „GAZPET” (codul iese „format”). Extractorul curăță oricum spațiile albe din cod_raw înainte.
#   * \s din regex-urile SQL = spațiile albe ASCII; aici clasa e scrisă explicit (Python ar prinde și NBSP).
#   * Remedierea (spec CTC v1.3, D1): „R” final = prima remediere (remediere = 1); „R<cifră>” final (R2…R9) = a n-a remediere a ACELEIAȘI
#     suduri (cheia fără sufixul de remediere); „R0” / „R1” nu sunt în convenția laboratorului → 'nepotrivit', motiv 'remediere_ambigua'.
#   * v3 (20270124a, decizia proprietarului 01.12.2026), încercat DOAR când formele v1 / v2 nu se potrivesc (codurile de azi ies identic):
#     seriile SA / SW / SR înaintea numărului (T10SA1, T7SSR20 = „S” + SR + 20) intră în sufix ca „#S?” (cheia T10S1#SA ≠ T10S1), cheia canonică
#     se citește înapoi (T10S1#SA), BIS / NOU = sudură nouă care o înlocuiește pe cea tăiată („inlocuieste”); „TD…” = 'prefix_td_neclar',
#     „#” în afara formei canonice = 'serie_ambigua'. Ieșirea are mereu 'serie' și 'inlocuieste' pe 'ok' și 'alt_tronson'.
#   * v3 r3: sufixul rămas terminat în „R” după scoaterea remedierii (T10SA1RR, T10SA1RR2, T10S1RR, T10S1/RR) = 'remediere_ambigua' pe TOATE ramurile
#     (cheia s-ar reciti ca altă remediere); singura abatere de la „v2 neschimbat”. Cheia canonică a oricărui cod acceptat se recitește identic.
#   * v3.1 (20270125a, traversarea de drum „TD<n>”, răspunsul CTC 01.12.2026), încercat DOAR unde v3 refuză (codurile citite de v3 ies identic):
#     „TR10 TD14 SW1” → sufix '#SW@TD14' (seria, apoi traversarea, apoi restul), cheie T10S1#SW@TD14 (≠ T10S1#SW de pe traseu), 'localizare' = 'TD14'
#     (cheia apare DOAR pe codurile cu traversare); „TR10 TD14 S5” → '@TD14'; cheia canonică se citește înapoi; TD fără număr = 'td_fara_numar',
#     TD0 / 4+ cifre / zecimal = 'td_numar', alt cod cu „TD” = 'td_format', „@” în afara formei canonice = 'localizare_ambigua'.
#   * v3.2 (20270132a, sudura SUPLIMENTARĂ „/k”, decizia proprietarului 03.12.2026), încercat DOAR unde v3.1 refuză (codurile citite de v3.1 ies
#     identic): „T10SW65/2”, „SW 65 / 2”, „TR10 TD14 SW65/2” → sufix '#SW/2' / '#SW@TD14/2' (seria, traversarea, apoi „/k”, apoi restul), cheie
#     T10S65#SW/2 (≠ T10S65#SW, ≠ T10S65#SWB); k = 1…99 fără zero în față; seria S: „T10S65/2” → '/2'. Cheia canonică se citește înapoi.
#     BIS / NOU pe „/k” → inlocuieste cheia „/k”; R / R2… rămân remedieri. Refuzuri explicite: k nul / cu zero în față / 3+ cifre / zecimal =
#     'suplimentara_numar'; „/” fără număr = 'suplimentara_fara_numar'; literă lângă „/k” (SW65A/2, SW65/2A) = 'suplimentara_litera';
#     k mai mare decât numărul sudurii („SW65/66” se poate citi și ca „65 și 66”) = 'suplimentara_ambigua'; alt cod cu „/<cifră>” =
#     'suplimentara_format'. Motivele noi înlocuiesc DOAR motivele v3.1 'format' / 'td_format' ale codurilor cu „/”.
#     Runda 3 (granițele de rând): „/k” DOAR pe textul brut ASCII tipăribil cu spații simple; tab / sfârșit de rând / NBSP / non-ASCII + „/<cifră>” =
#     'suplimentara_format' („SW65⏎/2” nu se mai lipește peste rând); fără „/<cifră>” motivul v3.1 (garda _GARDA_K, ca SQL-ul).
import re

_S = r'[ \t\n\r\f\v]'
_PREFIX = re.compile(r'^(?:GAZPET' + _S + r'+INSTAL|GAZPET)' + _S + r'+')
_SPATII = re.compile(_S + r'+')
_COMPLET = re.compile(r'^T(?:R)?' + _S + r'*-?' + _S + r'*([0-9]{1,3})' + _S + r'*-?' + _S + r'*S' + _S + r'*-?' + _S
                      + r'*([0-9]{1,5})' + _S + r'*((?:/' + _S + r'*)?[A-Z]{1,2}[0-9]?)?$')
_SCURT = re.compile(r'^(?:S' + _S + r'*-?' + _S + r'*)?([0-9]{1,5})' + _S + r'*((?:/' + _S + r'*)?[A-Z]{1,2}[0-9]?)?$')
_TRONSON = re.compile(r'^' + _S + r'*T(?:R)?' + _S + r'*([0-9]{1,3})(?:' + _S + r'|$)')
_REMEDIERE = re.compile(r'^(.*)R([0-9])$')
# v3: restul sufixului = BIS / NOU (+ remediere) sau sufixul v1; grupurile ca în SQL
_REST = r'((?:BIS|NOU)(?:' + _S + r'*R[0-9]?)?|(?:/' + _S + r'*)?[A-Z]{1,2}[0-9]?)?$'
_SEP = _S + r'*-?' + _S + r'*'
_V3_COMPLET = re.compile(r'^T(?:R)?' + _SEP + r'([0-9]{1,3})' + _SEP + r'(?:(?:S' + _SEP + r')?S([AWR])' + _SEP + r'([0-9]{1,5})|S' + _SEP
                         + r'([0-9]{1,5})(?:#S([AWR]))?)' + _S + r'*' + _REST)
_V3_SCURT = re.compile(r'^(?:(?:S' + _SEP + r')?S([AWR])' + _SEP + r'([0-9]{1,5})|(?:S' + _SEP + r')?([0-9]{1,5})(?:#S([AWR]))?)' + _S + r'*' + _REST)
# v3.1: A) localizarea înaintea sudurii (TR10 TD14 SW1; scurt TD14 SW1): 1 tronson (opțional), 2 TD, 3 seria, 4 / 5 numărul, 6 restul;
#       B) cheia canonică citită înapoi (T10S1#SW@TD14; scurt S1#SW@TD14): 1 tronson (opțional), 2 numărul, 3 seria, 4 TD, 5 restul
_TD_INAINTE = re.compile(r'^(?:T(?:R)?' + _SEP + r'([0-9]{1,3})' + _SEP + r')?TD' + _SEP + r'([0-9]+)' + _SEP + r'(?:(?:S' + _SEP + r')?S([AWR])' + _SEP
                         + r'([0-9]{1,5})|S' + _SEP + r'([0-9]{1,5}))' + _S + r'*' + _REST)
_TD_CANONIC = re.compile(r'^(?:T(?:R)?' + _SEP + r'([0-9]{1,3})' + _SEP + r'S' + _SEP + r'|(?:S' + _SEP + r')?)([0-9]{1,5})(?:#S([AWR]))?@TD([0-9]+)'
                         + _S + r'*' + _REST)
_TD_NUMAR_CIUDAT = re.compile(r'TD' + _SEP + r'(?:[0-9]{4}|[0-9]+[.,][0-9])')
_TD_CU_NUMAR = re.compile(r'TD' + _SEP + r'[0-9]')
# v3.2: restul după „/k” = BIS / NOU (+ remediere) sau litere (remedierea R / R2 se scoate mai jos; orice altă literă = refuz explicit)
_REST_K = r'((?:BIS|NOU)(?:' + _S + r'*R[0-9]?)?|[A-Z]{1,3}[0-9]?)?$'
_K = _S + r'*/' + _S + r'*([0-9]+)' + _S + r'*'
# v3.2: A) forma scrisă (T10SW65/2, SW 65/2, TR10 TD14 SW65/2, T10S65/2): 1 tronson (opțional), 2 TD (opțional), 3 seria, 4 / 5 numărul, 6 k, 7 restul;
#       B) cheia canonică citită înapoi (T10S65#SW/2, T10S65#SW@TD14/2, T10S5@TD14/2; scurt S65#SW/2): 1 tronson, 2 numărul, 3 seria, 4 TD, 5 k, 6 restul
_SUP_SCRIS = re.compile(r'^(?:T(?:R)?' + _SEP + r'([0-9]{1,3})' + _SEP + r')?(?:TD' + _SEP + r'([0-9]+)' + _SEP + r')?(?:(?:S' + _SEP + r')?S([AWR])' + _SEP
                        + r'([0-9]{1,5})|S' + _SEP + r'([0-9]{1,5}))' + _K + _REST_K)
_SUP_CANONIC = re.compile(r'^(?:T(?:R)?' + _SEP + r'([0-9]{1,3})' + _SEP + r'S' + _SEP + r'|S' + _SEP + r')([0-9]{1,5})(?:#S([AWR]))?(?:@TD([0-9]+))?' + _K + _REST_K)
_SUP_FARA_NUMAR = re.compile(r'/' + _S + r'*$')
_SUP_NUMAR = re.compile(r'/' + _S + r'*(?:0|[0-9]{3}|[0-9]+[.,][0-9])')
_SUP_LITERA = re.compile(r'S[AWR]?' + _SEP + r'[0-9]+' + _S + r'*[A-Z]+' + _S + r'*/' + _S + r'*[0-9]|/' + _S + r'*[0-9]+' + _S + r'*[A-Z]')
_SUP_CIFRA = re.compile(r'/' + _S + r'*[0-9]')
_K_VALID = re.compile(r'^[1-9][0-9]?$')
# r3 (granițele de rând, Jakarinos P1 / P2): formele „/k” se încearcă DOAR dacă textul BRUT (înaintea curățării) are numai caractere ASCII
# tipăribile și spațiul simplu (U+0020 … U+007E) — clasă explicită, aceeași în SQL / JS (nu \s): orice tab, sfârșit de rând, NBSP, U+2009 sau alt
# caracter non-ASCII = refuz. Textul care nu trece garda și are „/” urmat de o cifră (orice în afară de litere / cifre între ele) =
# 'suplimentara_format'; altfel motivul v3.1 neschimbat.
_GARDA_K = re.compile(r'[ -~]*')
_SLASH_CIFRA_BRUT = re.compile(r'/[^A-Za-z0-9]*[0-9]')


def _motiv_refuz(s, g):
    """Motivul unui cod pe care nici v3, nici v3.1, nici v3.2 nu-l citesc (aceeași ordine ca SQL-ul): TD → „@” → „#” → format;
    v3.2: pe 'format' / 'td_format', un cod cu „/” primește motivul „/k” (fără număr → număr → literă → altă formă), altfel rămâne motivul v3.1;
    r3: rafinarea „/k” DOAR pe textul care trece garda (g)."""
    if 'TD' in s:
        m = 'td_numar' if _TD_NUMAR_CIUDAT.search(s) else 'td_format' if _TD_CU_NUMAR.search(s) else 'td_fara_numar'
    else:
        m = 'localizare_ambigua' if '@' in s else 'serie_ambigua' if '#' in s else 'format'
    if g and m in ('format', 'td_format') and '/' in s:
        if _SUP_FARA_NUMAR.search(s):
            return 'suplimentara_fara_numar'
        if _SUP_NUMAR.search(s):
            return 'suplimentara_numar'
        if _SUP_LITERA.search(s):
            return 'suplimentara_litera'
        if _SUP_CIFRA.search(s):
            return 'suplimentara_format'
    return m


def _btrim(s):
    """btrim(text) din Postgres: doar spațiile."""
    return s.strip(' ')


# v3.3 (20270229a): sudurile NOI de pe T10 — A) T<t>S<nr>/<L>NOU (L fără R), B) T<t>SX<nr>NOU și C) cheia canonică citită înapoi T<t>S<nr>#SXNOU;
# pe textul deja curățat (spațiul simplu), încercate primele, disjuncte de tot ce citea v3.2 (ca SQL-ul)
_V33_A = re.compile(r'^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?S ?-? ?([0-9]{1,5}) ?/ ?([A-QS-Z]) ?NOU$')
_V33_B = re.compile(r'^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SX ?-? ?([0-9]{1,5}) ?NOU|S ?-? ?([0-9]{1,5})#SXNOU)$')


def _v33(s, tronson):
    m = _V33_A.match(s)
    if m:
        t, nr, ser, suf, inl = int(m.group(1)), int(m.group(2)), 'S', '/' + m.group(3) + 'NOU', None
        inl = 'T%dS%d/%s' % (t, nr, m.group(3))
    else:
        m = _V33_B.match(s)
        if not m:
            return None
        t, nr, ser, suf = int(m.group(1)), int(m.group(2) or m.group(3)), 'SX', '#SXNOU'
        inl = 'T%dS%d#SX' % (t, nr)
    if t <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'tronson'}
    if nr <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'numar'}
    if tronson is not None and t != tronson:
        return {'stare': 'nepotrivit', 'motiv': 'alt_tronson', 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': False, 'remediere': 0,
                'serie': ser, 'inlocuieste': inl}
    return {'stare': 'ok', 'motiv': None, 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': False, 'remediere': 0, 'serie': ser,
            'inlocuieste': inl, 'cheie': 'T%dS%d%s' % (t, nr, suf)}


# v3.4 (20270229c): seria „SCP” — A) T<t>SCP<nr> cu remedierea opțională R / R<k> și B) cheia canonică citită înapoi T<t>S<nr>#SCP; pe textul
# deja curățat, încercată după v3.3, disjunctă de tot ce citea v3.3 (forma minimă: litera, „/k”, BIS / NOU, forma scurtă = refuz, ca azi)
_V34 = re.compile(r'^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SCP ?-? ?([0-9]{1,5})( ?R([0-9])?)?|S ?-? ?([0-9]{1,5})#SCP)$')


def _v34(s, tronson):
    m = _V34.match(s)
    if not m:
        return None
    t, nr = int(m.group(1)), int(m.group(2) or m.group(5))
    if t <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'tronson'}
    if nr <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'numar'}
    ref, rem = False, 0
    if m.group(3) is not None:
        if m.group(4) in ('0', '1'):
            return {'stare': 'nepotrivit', 'motiv': 'remediere_ambigua'}
        ref, rem = True, int(m.group(4)) if m.group(4) is not None else 1
    if tronson is not None and t != tronson:
        return {'stare': 'nepotrivit', 'motiv': 'alt_tronson', 'tronson': t, 'nr': nr, 'sufix': '#SCP', 'refacuta': ref, 'remediere': rem,
                'serie': 'SCP', 'inlocuieste': None}
    return {'stare': 'ok', 'motiv': None, 'tronson': t, 'nr': nr, 'sufix': '#SCP', 'refacuta': ref, 'remediere': rem, 'serie': 'SCP',
            'inlocuieste': None, 'cheie': 'T%dS%d#SCP' % (t, nr)}


def normalizeaza_cod(raw, tronson):
    """fn_sud_cod_normalizeaza(p_raw, p_tronson) → dict cu aceleași chei ca jsonb-ul SQL."""
    s = _btrim(_SPATII.sub(' ', _PREFIX.sub('', _btrim('' if raw is None else str(raw)).upper(), count=1)))
    if s == '':
        return {'stare': 'nepotrivit', 'motiv': 'gol'}
    v33 = _v33(s, tronson)
    if v33 is not None:
        return v33
    v34 = _v34(s, tronson)
    if v34 is not None:
        return v34
    ser = 'S'
    loc = None
    k = None
    m = _COMPLET.match(s)
    if m:
        t, nr, suf = int(m.group(1)), int(m.group(2)), m.group(3) or ''
    else:
        m = _SCURT.match(s)
        if m:
            if tronson is None:
                return {'stare': 'nepotrivit', 'motiv': 'fara_tronson'}
            t, nr, suf = tronson, int(m.group(1)), m.group(2) or ''
        else:
            m = _V3_COMPLET.match(s)
            if m:
                t, g = int(m.group(1)), m.groups()[1:]
            else:
                m = _V3_SCURT.match(s)
                if m:
                    if tronson is None:
                        return {'stare': 'nepotrivit', 'motiv': 'fara_tronson'}
                    t, g = tronson, m.groups()
                else:
                    # v3.1: aduse la tabloul (tronson?, seria înainte, nr, nr, seria după „#”, rest, TD), ca SQL-ul
                    a = _TD_INAINTE.match(s)
                    b = None if a else _TD_CANONIC.match(s)
                    if a:
                        v = (a.group(1), a.group(3), a.group(4), a.group(5), None, a.group(6), a.group(2), None)
                    elif b:
                        v = (b.group(1), None, None, b.group(2), b.group(3), b.group(5), b.group(4), None)
                    else:
                        # v3.2: sudura suplimentară „/k”, încercată DOAR aici (unde v3.1 refuza); același tablou + 8 = k.
                        # r3: DOAR pe textul BRUT dintr-un rând cu spații simple (garda _GARDA_K, ca SQL-ul)
                        brut = '' if raw is None else str(raw)
                        g = _GARDA_K.fullmatch(brut) is not None
                        a = _SUP_SCRIS.match(s) if g else None
                        b = None if a or not g else _SUP_CANONIC.match(s)
                        if a:
                            v = (a.group(1), a.group(3), a.group(4), a.group(5), None, a.group(7), a.group(2), a.group(6))
                        elif b:
                            v = (b.group(1), None, None, b.group(2), b.group(3), b.group(6), b.group(4), b.group(5))
                        elif not g and _SLASH_CIFRA_BRUT.search(brut):
                            return {'stare': 'nepotrivit', 'motiv': 'suplimentara_format'}
                        else:
                            return {'stare': 'nepotrivit', 'motiv': _motiv_refuz(s, g)}
                        # k: 1…99, fără zero în față (/0, /07, /100 = refuz, nu se ghicește)
                        if not _K_VALID.match(v[7]):
                            return {'stare': 'nepotrivit', 'motiv': 'suplimentara_numar'}
                        k = int(v[7])
                    # numărul traversării: cel mult 3 cifre scrise, nenul (TD014 = TD14); v3.2: traversarea e opțională
                    if v[6] is not None and (len(v[6]) > 3 or int(v[6]) == 0):
                        return {'stare': 'nepotrivit', 'motiv': 'td_numar'}
                    loc = 'TD%d' % int(v[6]) if v[6] is not None else None
                    if v[0] is not None:
                        t = int(v[0])
                    elif tronson is None:
                        return {'stare': 'nepotrivit', 'motiv': 'fara_tronson'}
                    else:
                        t = tronson
                    g = v[1:6]
            # g = (litera seriei înainte, nr, nr, litera după „#”, restul)
            ser = 'S' + (g[0] or g[3] or '')
            nr = int(g[1] if g[1] is not None else g[2])
            suf = g[4] or ''
    if t <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'tronson'}
    if nr <= 0:
        return {'stare': 'nepotrivit', 'motiv': 'numar'}
    # v3.2: „a/b” cu b mai mare decât numărul sudurii se citește și ca „suduri a și b” (SW65/66) → nu se ghicește
    if k is not None and k > nr:
        return {'stare': 'nepotrivit', 'motiv': 'suplimentara_ambigua'}
    suf = re.sub(_S, '', suf)
    ref = False
    rem = 0
    m = _REMEDIERE.match(suf)
    if m:
        # remediere NUMEROTATĂ: R2..R9 = a n-a remediere a aceleiași suduri; R0 / R1 nu sunt în convenție (prima remediere e „R”) → ambiguu, refuz
        if m.group(2) in ('0', '1'):
            return {'stare': 'nepotrivit', 'motiv': 'remediere_ambigua'}
        rem = int(m.group(2))
        ref = True
        suf = re.sub(r'/$', '', m.group(1))
    elif suf[-1:] == 'R':
        rem = 1
        ref = True
        suf = re.sub(r'/$', '', suf[:-1])
    # v3: după scoaterea remedierii sufixul NU poate rămâne terminat în „R” (RR, RR2, /RR): cheia s-ar reciti ca altă remediere → instabilă, refuz
    if suf[-1:] == 'R':
        return {'stare': 'nepotrivit', 'motiv': 'remediere_ambigua'}
    # v3.2: după „/k” rămân doar BIS / NOU (literă + „/k” = refuz explicit: SW65/2A nu se ghicește)
    if k is not None and suf not in ('', 'BIS', 'NOU'):
        return {'stare': 'nepotrivit', 'motiv': 'suplimentara_litera'}
    # BIS / NOU = sudură nouă care o înlocuiește pe cea tăiată (aceeași serie, aceeași traversare, același număr); seria ≠ S intră în sufix
    # ca „#S?”, traversarea (v3.1) ca „@TD<n>”, sudura suplimentară (v3.2) ca „/k” — în ordinea asta, înaintea restului
    marcaj = ('#' + ser if ser != 'S' else '') + ('@' + loc if loc else '') + ('/%d' % k if k is not None else '')
    inl = None
    if suf in ('BIS', 'NOU'):
        inl = 'T%dS%d%s' % (t, nr, marcaj)
    suf = marcaj + suf
    # 'localizare' apare DOAR pe codurile cu traversare (pe tot ce citea v3, ieșirea rămâne exact cea a lui v3)
    extra = {'localizare': loc} if loc else {}
    if tronson is not None and t != tronson:
        return dict({'stare': 'nepotrivit', 'motiv': 'alt_tronson', 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': ref, 'remediere': rem,
                     'serie': ser, 'inlocuieste': inl}, **extra)
    return dict({'stare': 'ok', 'motiv': None, 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': ref, 'remediere': rem,
                 'serie': ser, 'inlocuieste': inl, 'cheie': 'T%dS%d%s' % (t, nr, suf)}, **extra)


def afisare_cod(cod):
    """Forma pentru om a cheii (doar afișare, niciodată cheie): „T10S1#SA” → „T10 SA1”, „T10S1#SAA” → „T10 SA1A”; v3.1: „T10S1#SW@TD14” →
    „T10 TD14 SW1”, „T10S5@TD14” → „T10 TD14 S5”; v3.2: „T10S65#SW/2” → „T10 SW65/2”, „T10S65#SW@TD14/2” → „T10 TD14 SW65/2”;
    seria S fără traversare rămâne „T10S1” / „T10S65/2”; v3.3: „T10S1#SXNOU” → „T10 SX1NOU”."""
    m = re.match(r'^T([0-9]{1,3})S([0-9]{1,5})(?:#(S(?:[AWRX]|CP)))?(?:@(TD[1-9][0-9]{0,2}))?(.*)$', cod or '')
    if not m or not (m.group(3) or m.group(4)):
        return cod or ''
    return 'T%s %s%s%s%s' % (m.group(1), m.group(4) + ' ' if m.group(4) else '', m.group(3) or 'S', m.group(2), m.group(5))


def tronson_nr(cod):
    """fn_sud_tronson_nr(p_cod): numărul tronsonului din codul lui (T12 / TR12 / TR 1 FOD); None dacă nu se poate citi."""
    m = _TRONSON.match(('' if cod is None else str(cod)).upper())
    return int(m.group(1)) if m else None
