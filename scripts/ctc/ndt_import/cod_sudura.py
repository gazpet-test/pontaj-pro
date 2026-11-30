# Replica Python a normalizatorului de cod de sudură din server (fn_sud_cod_normalizeaza + fn_sud_tronson_nr,
# migrarea 20270114a, cu remedierea numerotată din 20270120a). Aceeași formă de ieșire ca jsonb-ul SQL. Paritatea se dovedește pe
# cazurile din cazuri_cod_sql.json, care sunt ieșirea REALĂ a funcției SQL (verificată cu PGlite de
# scripts/pglite/test_ndt_import_cod_local.mjs) și pe care le folosesc și testele JS.
#
# Detalii păstrate intenționat ca în SQL:
#   * btrim() din Postgres taie DOAR spațiile (nu TAB / rând nou), deci un TAB în față împiedică tăierea
#     prefixului „GAZPET” (codul iese „format”). Extractorul curăță oricum spațiile albe din cod_raw înainte.
#   * \s din regex-urile SQL = spațiile albe ASCII; aici clasa e scrisă explicit (Python ar prinde și NBSP).
#   * Remedierea (spec CTC v1.3, D1): „R” final = prima remediere (remediere = 1); „R<cifră>” final (R2…R9) = a n-a remediere a ACELEIAȘI
#     suduri (cheia fără sufixul de remediere); „R0” / „R1” nu sunt în convenția laboratorului → 'nepotrivit', motiv 'remediere_ambigua'.
import re

_S = r'[ \t\n\r\f\v]'
_PREFIX = re.compile(r'^(?:GAZPET' + _S + r'+INSTAL|GAZPET)' + _S + r'+')
_SPATII = re.compile(_S + r'+')
_COMPLET = re.compile(r'^T(?:R)?' + _S + r'*-?' + _S + r'*([0-9]{1,3})' + _S + r'*-?' + _S + r'*S' + _S + r'*-?' + _S
                      + r'*([0-9]{1,5})' + _S + r'*((?:/' + _S + r'*)?[A-Z]{1,2}[0-9]?)?$')
_SCURT = re.compile(r'^(?:S' + _S + r'*-?' + _S + r'*)?([0-9]{1,5})' + _S + r'*((?:/' + _S + r'*)?[A-Z]{1,2}[0-9]?)?$')
_TRONSON = re.compile(r'^' + _S + r'*T(?:R)?' + _S + r'*([0-9]{1,3})(?:' + _S + r'|$)')
_REMEDIERE = re.compile(r'^(.*)R([0-9])$')


def _btrim(s):
    """btrim(text) din Postgres: doar spațiile."""
    return s.strip(' ')


def normalizeaza_cod(raw, tronson):
    """fn_sud_cod_normalizeaza(p_raw, p_tronson) → dict cu aceleași chei ca jsonb-ul SQL."""
    s = _btrim(_SPATII.sub(' ', _PREFIX.sub('', _btrim('' if raw is None else str(raw)).upper(), count=1)))
    if s == '':
        return {'stare': 'nepotrivit', 'motiv': 'gol'}
    m = _COMPLET.match(s)
    if m:
        t, nr, suf = int(m.group(1)), int(m.group(2)), m.group(3) or ''
    else:
        m = _SCURT.match(s)
        if not m:
            return {'stare': 'nepotrivit', 'motiv': 'format'}
        if tronson is None:
            return {'stare': 'nepotrivit', 'motiv': 'fara_tronson'}
        t, nr, suf = tronson, int(m.group(1)), m.group(2) or ''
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
    if tronson is not None and t != tronson:
        return {'stare': 'nepotrivit', 'motiv': 'alt_tronson', 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': ref, 'remediere': rem}
    return {'stare': 'ok', 'motiv': None, 'tronson': t, 'nr': nr, 'sufix': suf, 'refacuta': ref, 'remediere': rem,
            'cheie': 'T%dS%d%s' % (t, nr, suf)}


def tronson_nr(cod):
    """fn_sud_tronson_nr(p_cod): numărul tronsonului din codul lui (T12 / TR12 / TR 1 FOD); None dacă nu se poate citi."""
    m = _TRONSON.match(('' if cod is None else str(cod)).upper())
    return int(m.group(1)) if m else None
