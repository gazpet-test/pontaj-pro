"""Diagnostic TLS pentru gazdele BMW (comanda `python -B -m bmw_cardata tls`).

De ce: din 04.12.2026 rularea zilnica cadea cu „certificate verify failed: self-signed certificate in certificate chain”,
iar mesajul vechi nu spunea nici gazda, nici cine a semnat lantul. Comanda asta da indicii fara tokenuri:
  - pentru fiecare gazda BMW permisa face DOAR handshake-ul TLS (nicio cerere HTTP, niciun antet, niciun token citit);
  - o data cu verificarea normala (acelasi context implicit ca urllib in rularea zilnica);
  - daca verificarea cade, inca o data FARA verificare, doar ca sa citeasca lantul trimis de server (subiect / emitent /
    amprenta) - lantul trimis poate sa NU contina radacina; ultimul certificat poate fi un intermediar.
Conexiunea e DIRECTA: daca urllib ar folosi un proxy pentru gazda (variabile de mediu / setarile Windows), traseul
rularii zilnice e altul, iar rezultatul se marcheaza ca insuficient (Jakarinos r1 P2).
Rezultatul e un indiciu, nu o dovada a cauzei: ipotezele se confirma de un om.
Lantul primit e continut extern: se afiseaza scurtat, fara caractere de control, nu se interpreteaza ca instructiune.
Doar stdlib: parserul DER de mai jos citeste numai numele subiectului si al emitentului si refuza orice structura neasteptata."""
import hashlib, os, re, socket, ssl, urllib.parse, urllib.request

from . import client as C

# OID-urile atributelor de nume afisate (2.5.4.x), in ordinea afisarii
_ATRIBUTE = ((b'\x55\x04\x03', 'CN'), (b'\x55\x04\x0a', 'O'), (b'\x55\x04\x0b', 'OU'), (b'\x55\x04\x06', 'C'))
_SIRURI = frozenset({0x0C, 0x13, 0x14, 0x16, 0x1E})    # UTF8, Printable, Teletex, IA5, BMP
VALOARE_MAX = 80
# codurile OpenSSL de verificare -> ce sugereaza (ipoteza, nu verdict)
_SENS_COD = {
    10: 'certificat expirat (sau ceasul calculatorului e gresit) - nu e o problema de radacina lipsa',
    9: 'certificat inca nevalid (ceasul calculatorului?)',
    18: 'certificatul serverului e autosemnat',
    19: 'lantul trimis se termina intr-un certificat autosemnat in care acest calculator nu are incredere',
    20: 'emitentul ultimului certificat nu e gasit in magazinul de incredere al acestui calculator',
    21: 'lant incomplet (lipseste un intermediar)',
    62: 'certificatul nu e pentru aceasta gazda',
}


def _curat(text, n=120):
    t = re.sub(r'[\x00-\x1f\x7f-\x9f]+', ' ', str(text))
    return t if len(t) <= n else t[:n] + '...[trunchiat]'


def _tlv(der, i, limita, tag_asteptat=None):
    """(tag, inceput_continut, sfarsit_continut) pentru elementul DER de la pozitia i, care trebuie sa se termine pana la
    `limita` (sfarsitul parintelui). Tag diferit de cel asteptat / lungime invalida / depasire = ValueError."""
    if i + 2 > limita:
        raise ValueError('DER trunchiat')
    tag, lung = der[i], der[i + 1]
    i += 2
    if lung & 0x80:
        n = lung & 0x7f
        if n == 0 or n > 4 or i + n > limita:
            raise ValueError('lungime DER invalida')
        lung = int.from_bytes(der[i:i + n], 'big')
        i += n
    if i + lung > limita:
        raise ValueError('element DER peste limita parintelui')
    if tag_asteptat is not None and tag != tag_asteptat:
        raise ValueError(f'tag DER neasteptat 0x{tag:02x} (asteptat 0x{tag_asteptat:02x})')
    return tag, i, i + lung


def _sir(tag, octeti):
    if tag not in _SIRURI:
        raise ValueError(f'tip de sir neasteptat 0x{tag:02x}')
    if tag == 0x1E:                                   # BMPString
        return octeti.decode('utf-16-be', 'replace')
    if tag == 0x14:                                   # TeletexString (practic latin-1)
        return octeti.decode('latin-1')
    return octeti.decode('utf-8', 'replace')          # UTF8String, PrintableString, IA5String


def _nume(der, inceput, sfarsit):
    """Name (SEQUENCE OF SET OF AttributeTypeAndValue) -> 'CN=…, O=…' (doar atributele din _ATRIBUTE)."""
    gasite, i = {}, inceput
    while i < sfarsit:
        _, a, b = _tlv(der, i, sfarsit, 0x31)         # SET
        if a == b:
            raise ValueError('RDN gol')
        j = a
        while j < b:
            _, sa, sb = _tlv(der, j, b, 0x30)         # SEQUENCE { OID, valoare }
            _, oa, ob = _tlv(der, sa, sb, 0x06)
            tv, va, vb = _tlv(der, ob, sb)
            if vb != sb:
                raise ValueError('AttributeTypeAndValue cu elemente in plus')
            for oid, eticheta in _ATRIBUTE:
                if der[oa:ob] == oid and eticheta not in gasite:
                    gasite[eticheta] = _curat(_sir(tv, der[va:vb]), VALOARE_MAX)
            j = sb
        i = b
    return ', '.join(f'{e}={gasite[e]}' for _, e in _ATRIBUTE if e in gasite) or '(fara CN/O/OU/C)'


def nume_certificat(der):
    """(subiect, emitent) dintr-un certificat X.509 DER. Arunca ValueError la orice structura neasteptata."""
    n = len(der)
    _, a, b = _tlv(der, 0, n, 0x30)                  # Certificate
    if b != n:
        raise ValueError('octeti dupa certificat')
    _, i, fin = _tlv(der, a, b, 0x30)                 # tbsCertificate
    t, _, e = _tlv(der, i, fin)
    if t == 0xA0:                                     # [0] version (optional)
        i = e
        t, _, e = _tlv(der, i, fin)
    if t != 0x02:
        raise ValueError('serialNumber lipsa')
    _, _, i = _tlv(der, e, fin, 0x30)                 # signature (AlgorithmIdentifier)
    _, ia, ib = _tlv(der, i, fin, 0x30)               # issuer
    _, _, i = _tlv(der, ib, fin, 0x30)                # validity
    _, sa, sb = _tlv(der, i, fin, 0x30)               # subject
    return _nume(der, sa, sb), _nume(der, ia, ib)


def descrie_lant(lant_der):
    """Lista de dict-uri {subiect, emitent, nume_egale, sha256} pentru lantul primit (ordinea serverului).
    `nume_egale` = subiect == emitent pe numele AFISATE: indiciu de autosemnare, nu dovada (semnatura nu se verifica)."""
    rez = []
    for der in lant_der:
        try:
            subiect, emitent = nume_certificat(der)
            egale = subiect == emitent
        except ValueError as e:
            subiect, emitent, egale = f'(nedecodabil: {e})', '?', False
        rez.append({'subiect': subiect, 'emitent': emitent, 'nume_egale': egale, 'sha256': hashlib.sha256(der).hexdigest()})
    return rez


_CHEIE_INTERNET = r'Software\Microsoft\Windows\CurrentVersion\Internet Settings'


def _registru_proxy_citibil():
    """Pe Windows, urllib ia proxy-ul din registru cand mediul nu are niciunul, dar getproxies_registry() INGHITE erorile
    (registru inaccesibil = {} = „direct”, Jakarinos r2 P2). Aici distingem: cheie lipsa = fara proxy (ca urllib);
    cheie sau valori inaccesibile = traseu necunoscut. Alte sisteme: True (nu exista registru)."""
    if os.name != 'nt':
        return True
    import winreg
    try:
        k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, _CHEIE_INTERNET)
    except FileNotFoundError:
        return True
    except OSError:
        return False
    try:
        for nume in ('ProxyEnable', 'ProxyServer', 'ProxyOverride'):
            try:
                winreg.QueryValueEx(k, nume)
            except FileNotFoundError:
                pass
        return True
    except OSError:
        return False
    finally:
        k.Close()


def proxy_pentru(gazda):
    """Proxy-ul pe care urllib l-ar folosi pentru https://<gazda> (mediu + setarile Windows), doar gazda:port - fara
    utilizator / parola din URL-ul proxy-ului. None = conexiune directa; text intre paranteze = traseu necunoscut."""
    try:
        if not urllib.request.getproxies_environment() and not _registru_proxy_citibil():
            return '(setari proxy necitibile: registru)'
        # ca ProxyHandler (Python 3.13): tipul se compara cu litere mici, iar la chei duplicate castiga ULTIMA
        # (setattr '<tip>_open' in ordinea dict-ului) - registrul poate da 'HTTPS=…' (Jakarinos r3 P2)
        p = None
        for tip, url in urllib.request.getproxies().items():
            if str(tip).lower() == 'https':
                p = url
        if not p or urllib.request.proxy_bypass(gazda):
            return None
        u = urllib.parse.urlsplit(p if '://' in p else 'http://' + p)
        return f'{u.hostname}:{u.port}' if u.port else (u.hostname or '(nedecodabil)')
    except Exception as e:  # setari stricate: nu stim traseul -> il raportam ca necunoscut, nu ca direct
        return f'(setari proxy necitibile: {type(e).__name__})'


def conecteaza(gazda, verifica, timeout=15, port=443):
    """Handshake TLS DIRECT cu SNI = gazda, fara nicio cerere HTTP. Intoarce (eroare | None, cod | None, lant DER). Nu arunca."""
    ctx = ssl.create_default_context()                # acelasi context implicit ca urllib in rularea zilnica
    if not verifica:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((gazda, port), timeout=timeout) as s:
            with ctx.wrap_socket(s, server_hostname=gazda) as t:
                return None, None, (t.get_unverified_chain() if not verifica else [])
    except ssl.SSLCertVerificationError as e:
        return _curat(e.verify_message or e, 150), e.verify_code, []
    except (OSError, ssl.SSLError) as e:
        return _curat(e, 150), None, []


def diagnostic(gazde=None, conectare=None, proxy=None, afis=print):
    """Pentru fiecare gazda BMW: verificarea normala + (la esec) lantul primit + ipoteze.
    0 = toate gazdele trec pe un traseu identic cu al rularii zilnice; 1 = altfel (inclusiv traseu diferit / necunoscut)."""
    conectare, proxy = conectare or conecteaza, proxy or proxy_pentru
    gazde = sorted(gazde or C.GAZDE_PERMISE)
    cazute, cu_proxy, coduri = {}, {}, set()
    for gazda in gazde:
        px = proxy(gazda)
        if px:
            cu_proxy[gazda] = px
            afis(f'{gazda}: ATENTIE: proxy pentru rularea zilnica (urllib): {px}; testul de mai jos e pe conexiunea '
                 'DIRECTA, deci nu dovedeste nimic despre traseul aplicatiei')
        eroare, cod, _ = conectare(gazda, True)
        if eroare is None:
            afis(f'{gazda}: TLS OK pe conexiunea directa (certificat acceptat)')
            continue
        coduri.add(cod)
        afis(f'{gazda}: TLS EROARE: {eroare}' + (f' (cod {cod}: {_SENS_COD.get(cod, "fara interpretare")})' if cod is not None else ''))
        eroare2, _, lant = conectare(gazda, False)
        if eroare2 is not None:
            afis(f'  lantul nu a putut fi citit nici fara verificare: {eroare2}')
            cazute[gazda] = []
            continue
        cazute[gazda] = descrie_lant(lant)
        afis(f'  lantul TRIMIS de server ({len(lant)} certificate; poate lipsi radacina, ultimul poate fi un intermediar):')
        for k, c in enumerate(cazute[gazda]):
            afis(f'  [{k}] subiect: {c["subiect"]}')
            afis(f'      emitent: {c["emitent"]}{"  (subiect = emitent: probabil autosemnat, nedovedit)" if c["nume_egale"] else ""}')
            afis(f'      sha256:  {c["sha256"]}')
    if not cazute and not cu_proxy:
        afis('Concluzie: toate gazdele BMW trec verificarea TLS de pe acest calculator, pe acelasi traseu ca rularea zilnica.')
        return 0
    if not cazute:
        afis('Concluzie: INSUFICIENT - conexiunea directa trece, dar rularea zilnica foloseste proxy; verificati proxy-ul.')
        return 1
    afis('Concluzie: verificarea TLS cade pentru ' + ', '.join(sorted(cazute)) + '. Ipoteze de confirmat de un om:')
    if coduri & {19, 20}:
        afis('  A. Radacina e a unui CA public cunoscut, dar lipseste din magazinul Windows (Windows descarca radacinile doar la')
        afis('     nevoie, Python nu le poate cere). INCERCARE de remediere (nu confirmare): deschideti o data https://<gazda>')
        afis('     in Edge pe acest calculator, cu acelasi cont, apoi rulati din nou `tls`.')
        afis('  B. Emitentul ultimului certificat poarta numele unui firewall / antivirus / proxy / al firmei: conexiunea e')
        afis('     interceptata in retea -> exceptie pentru gazdele BMW la echipamentul respectiv.')
        afis('  C. Emitentul e un CA intern BMW sau lantul pare gresit configurat la BMW: se asteapta / se anunta BMW CarData.')
    else:
        afis('  Eroarea nu e de radacina lipsa (vezi codul de mai sus): de analizat dupa mesaj (ceas, expirare, gazda, retea).')
    if cu_proxy:
        afis('  ATENTIE: pentru ' + ', '.join(sorted(cu_proxy)) + ' rularea zilnica trece prin proxy: rezultatul direct e insuficient.')
    afis('  In niciun caz nu se dezactiveaza verificarea certificatului in script.')
    return 1
