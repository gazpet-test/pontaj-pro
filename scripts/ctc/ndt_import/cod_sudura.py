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


def _motiv_refuz(s):
    """Motivul unui cod pe care nici v3, nici v3.1 nu-l citesc (aceeași ordine ca SQL-ul): TD → „@” → „#” → format."""
    if 'TD' in s:
        return 'td_numar' if _TD_NUMAR_CIUDAT.search(s) else 'td_format' if _TD_CU_NUMAR.search(s) else 'td_fara_numar'
    return 'localizare_ambigua' if '@' in s else 'serie_ambigua' if '#' in s else 'format'


def _btrim(s):
    """btrim(text) din Postgres: doar spațiile."""
    return s.strip(' ')


def normalizeaza_cod(raw, tronson):
    """fn_sud_cod_normalizeaza(p_raw, p_tronson) → dict cu aceleași chei ca jsonb-ul SQL."""
    s = _btrim(_SPATII.sub(' ', _PREFIX.sub('', _btrim('' if raw is None else str(raw)).upper(), count=1)))
    if s == '':
        return {'stare': 'nepotrivit', 'motiv': 'gol'}
    ser = 'S'
    loc = None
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
                        v = (a.group(1), a.group(3), a.group(4), a.group(5), None, a.group(6), a.group(2))
                    elif b:
                        v = (b.group(1), None, None, b.group(2), b.group(3), b.group(5), b.group(4))
                    else:
                        return {'stare': 'nepotrivit', 'motiv': _motiv_refuz(s)}
                    # numărul traversării: cel mult 3 cifre scrise, nenul (TD014 = TD14)
                    if len(v[6]) > 3 or int(v[6]) == 0:
                        return {'stare': 'nepotrivit', 'motiv': 'td_numar'}
                    loc = 'TD%d' % int(v[6])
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
    # BIS / NOU = sudură nouă care o înlocuiește pe cea tăiată (aceeași serie, aceeași traversare, același număr); seria ≠ S intră în sufix
    # ca „#S?”, traversarea (v3.1) ca „@TD<n>” — după serie, înaintea restului
    marcaj = ('#' + ser if ser != 'S' else '') + ('@' + loc if loc else '')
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
    „T10 TD14 SW1”, „T10S5@TD14” → „T10 TD14 S5”; seria S fără traversare rămâne „T10S1”."""
    m = re.match(r'^T([0-9]{1,3})S([0-9]{1,5})(?:#(S[AWR]))?(?:@(TD[1-9][0-9]{0,2}))?(.*)$', cod or '')
    if not m or not (m.group(3) or m.group(4)):
        return cod or ''
    return 'T%s %s%s%s%s' % (m.group(1), m.group(4) + ' ' if m.group(4) else '', m.group(3) or 'S', m.group(2), m.group(5))


def tronson_nr(cod):
    """fn_sud_tronson_nr(p_cod): numărul tronsonului din codul lui (T12 / TR12 / TR 1 FOD); None dacă nu se poate citi."""
    m = _TRONSON.match(('' if cod is None else str(cod)).upper())
    return int(m.group(1)) if m else None
