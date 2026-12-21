"""Diagnostic TLS pentru gazdele BMW (comanda `python -B -m bmw_cardata tls`).

De ce: din 04.12.2026 rularea zilnica cadea cu „certificate verify failed: self-signed certificate in certificate chain”,
iar mesajul vechi nu spunea nici gazda, nici cine a semnat lantul. Comanda asta raspunde fara tokenuri:
  - pentru fiecare gazda BMW permisa face DOAR handshake-ul TLS (nicio cerere HTTP, niciun antet, niciun token citit);
  - o data cu verificarea normala (exact contextul folosit de urllib in rularea zilnica);
  - daca verificarea cade, inca o data FARA verificare, doar ca sa citeasca lantul primit (subiect / emitent / amprenta).
Lantul primit e continut extern: se afiseaza scurtat, fara caractere de control, nu se interpreteaza ca instructiune.
Doar stdlib (parserul DER de mai jos citeste numai numele subiectului si al emitentului)."""
import hashlib, re, socket, ssl

from . import client as C

# OID-urile atributelor de nume afisate (2.5.4.x), in ordinea afisarii
_ATRIBUTE = ((b'\x55\x04\x03', 'CN'), (b'\x55\x04\x0a', 'O'), (b'\x55\x04\x0b', 'OU'), (b'\x55\x04\x06', 'C'))


def _curat(text, n=120):
    return re.sub(r'[\x00-\x1f\x7f-\x9f]+', ' ', str(text))[:n]


def _tlv(der, i):
    """(tag, inceput_continut, sfarsit_continut) pentru elementul DER de la pozitia i."""
    if i + 2 > len(der):
        raise ValueError('DER trunchiat')
    tag, lung = der[i], der[i + 1]
    i += 2
    if lung & 0x80:
        n = lung & 0x7f
        if n == 0 or n > 4 or i + n > len(der):
            raise ValueError('lungime DER invalida')
        lung = int.from_bytes(der[i:i + n], 'big')
        i += n
    if i + lung > len(der):
        raise ValueError('DER trunchiat')
    return tag, i, i + lung


def _sir(tag, octeti):
    if tag == 0x1E:                                   # BMPString
        return octeti.decode('utf-16-be', 'replace')
    if tag == 0x14:                                   # TeletexString (practic latin-1)
        return octeti.decode('latin-1')
    return octeti.decode('utf-8', 'replace')          # UTF8String, PrintableString, IA5String


def _nume(der, inceput, sfarsit):
    """Name (SEQUENCE OF SET OF AttributeTypeAndValue) -> 'CN=…, O=…' (doar atributele din _ATRIBUTE)."""
    gasite, i = {}, inceput
    while i < sfarsit:
        t, a, b = _tlv(der, i)                        # SET
        j = a
        while j < b:
            _, sa, sb = _tlv(der, j)                  # SEQUENCE { OID, valoare }
            to, oa, ob = _tlv(der, sa)
            tv, va, vb = _tlv(der, ob)
            if to == 0x06:
                for oid, eticheta in _ATRIBUTE:
                    if der[oa:ob] == oid and eticheta not in gasite:
                        gasite[eticheta] = _curat(_sir(tv, der[va:vb]), 80)
            j = sb
        i = b
    return ', '.join(f'{e}={gasite[e]}' for _, e in _ATRIBUTE if e in gasite) or '(fara nume)'


def nume_certificat(der):
    """(subiect, emitent) dintr-un certificat X.509 DER. Arunca ValueError daca structura nu e cea asteptata."""
    t, a, _ = _tlv(der, 0)                            # Certificate
    if t != 0x30:
        raise ValueError('nu e certificat')
    t, i, _ = _tlv(der, a)                            # tbsCertificate
    if t != 0x30:
        raise ValueError('tbsCertificate lipsa')
    t, _, b = _tlv(der, i)
    if t == 0xA0:                                     # [0] version (optional)
        i = b
        t, _, b = _tlv(der, i)
    i = b                                             # serialNumber
    _, _, i = _tlv(der, i)                            # signature (AlgorithmIdentifier)
    t, a, b = _tlv(der, i)                            # issuer
    emitent = _nume(der, a, b)
    _, _, i = _tlv(der, b)                            # validity
    t, a, b = _tlv(der, i)                            # subject
    return _nume(der, a, b), emitent


def descrie_lant(lant_der):
    """Lista de dict-uri {subiect, emitent, autosemnat, sha256} pentru lantul primit (ordinea serverului)."""
    rez = []
    for der in lant_der:
        try:
            subiect, emitent = nume_certificat(der)
        except ValueError as e:
            subiect, emitent = f'(nedecodabil: {e})', '?'
        rez.append({'subiect': subiect, 'emitent': emitent, 'autosemnat': subiect == emitent and '(' not in subiect[:1],
                    'sha256': hashlib.sha256(der).hexdigest()})
    return rez


def conecteaza(gazda, verifica, timeout=15, port=443):
    """Handshake TLS cu SNI = gazda, fara nicio cerere HTTP. Intoarce (eroare | None, lant DER primit). Nu arunca."""
    ctx = ssl.create_default_context()                # acelasi context implicit ca urllib in rularea zilnica
    if not verifica:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((gazda, port), timeout=timeout) as s:
            with ctx.wrap_socket(s, server_hostname=gazda) as t:
                return None, t.get_unverified_chain() if not verifica else []
    except ssl.SSLCertVerificationError as e:
        return f'{_curat(e.verify_message or e, 150)} (cod {e.verify_code})', []
    except (OSError, ssl.SSLError) as e:
        return _curat(e, 150), []


def diagnostic(gazde=None, conectare=None, afis=print):
    """Pentru fiecare gazda BMW: verificarea normala + (la esec) lantul primit. Intoarce 0 daca toate trec, altfel 1."""
    conectare = conectare or conecteaza
    gazde = sorted(gazde or C.GAZDE_PERMISE)
    cazute = {}
    for gazda in gazde:
        eroare, _ = conectare(gazda, True)
        if eroare is None:
            afis(f'{gazda}: TLS OK (certificat acceptat)')
            continue
        afis(f'{gazda}: TLS EROARE: {eroare}')
        eroare2, lant = conectare(gazda, False)
        if eroare2 is not None:
            afis(f'  lantul nu a putut fi citit nici fara verificare: {eroare2}')
            cazute[gazda] = []
            continue
        cazute[gazda] = descrie_lant(lant)
        for k, c in enumerate(cazute[gazda]):
            afis(f'  [{k}] subiect: {c["subiect"]}')
            afis(f'      emitent: {c["emitent"]}{"  (AUTOSEMNAT = radacina trimisa de server)" if c["autosemnat"] else ""}')
            afis(f'      sha256:  {c["sha256"]}')
    if not cazute:
        afis('Concluzie: toate gazdele BMW trec verificarea TLS de pe acest calculator.')
        return 0
    afis('Concluzie: verificarea TLS cade pentru ' + ', '.join(sorted(cazute)) + '. Ce inseamna radacina (ultimul certificat):')
    afis('  - CA public cunoscut (DigiCert, GlobalSign, Sectigo, D-TRUST, Telekom, ISRG...): radacina lipseste din magazinul')
    afis('    Windows (se descarca doar la nevoie, iar Python nu o poate cere) -> deschideti o data https://<gazda> in Edge pe')
    afis('    acest calculator, apoi rulati din nou `tls`; daca trece, rularea zilnica isi revine singura.')
    afis('  - nume de firewall / antivirus / proxy (sau al firmei): conexiunea e interceptata in retea -> de rezolvat la')
    afis('    echipamentul de retea (exceptie pentru gazda BMW); NU se dezactiveaza verificarea in script.')
    afis('  - un CA intern BMW: problema e la BMW (certificat gresit pe API) -> se asteapta / se anunta BMW CarData.')
    return 1
