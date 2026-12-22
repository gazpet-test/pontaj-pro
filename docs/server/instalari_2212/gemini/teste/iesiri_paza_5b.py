# iesiri_paza_5b.py - iesirile REALE ale functiei stare() din paza gemini_pw.py v4.6.7c (PR #1493, c637bdcb), fara browser, pentru
# testul deciziei A (test_pas5_filedata.ps1 -IesiriPaza <dosar>). Paginile vin din fixture-urile testului pazei din ACELASI commit
# (test_gemini_pw.py: pagina reala D20B, cardul real si campul Filedata din captura 22.12, user-agent pe campurile de fisier ca in
# Chromium); aici se aleg doar scenariile. Ce asteapta validatorul pentru fiecare scenariu e scris de mana in test_pas5_filedata.ps1.
#   python -I -B iesiri_paza_5b.py <test_gemini_pw.py din c637bdcb> <dosar_iesire nou sau gol>
# gemini_pw.py se ia de langa test (..\gemini_pw.py, ca in testul pazei); amandoua trebuie sa fie cele din c637bdcb (SHA-256 6208C95C... /
# 3F6F81EB...); altfel iesire 1, nimic scris. v4.6.7c (22.12): aceleasi 11 scenarii; iesirile sunt identice octet cu octet cu cele din
# ef3d511f (v4.6.7b r2: paza EEAEB570... / test FCB46FBE...) - cu fisier in ciorna paza v4.6.7c nu schimba nimic (zona de drop = semn).
# Scrie <scenariu>.txt (liniile lui stare, ASCII, LF) + manifest.txt (SHA-256 paza / test / fiecare fisier).
# Nu deschide Edge, nu scrie altundeva. Iesire: 0 + "OK iesiri_paza_5b (N scenarii)" / 1 + "EROARE iesiri_paza_5b <motiv>". Fisier ASCII.
import hashlib
import importlib.util
import os
import sys

GEM_HASH_V467C = "6208C95C149DB71A44778F7FB44B1F403DCA25B1ED40655BCA1450F5BA540998"
TEST_HASH_V467C = "3F6F81EB2590D03B03202E3BE789E0BE2913B722DEF68FB207F3F2C3266AF770"   # teste/test_gemini_pw.py din c637bdcb (blob, CRLF)
STIL_INALTIME = ("style", "--uploader-height: 112px;")      # pe zona (input-area-v2) cat e un fisier in ciorna (jurnalul real 5b, 22.12)


def sha(cale):
    with open(cale, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest().upper()


def eroare(motiv):
    print("EROARE iesiri_paza_5b " + motiv)
    sys.exit(1)


def main(argv):
    if len(argv) != 3:
        eroare("utilizare: iesiri_paza_5b.py <test_gemini_pw.py> <dosar_iesire>")
    test, dosar = os.path.abspath(argv[1]), os.path.abspath(argv[2])
    paza = os.path.join(os.path.dirname(test), "..", "gemini_pw.py")
    if not os.path.isfile(test) or not os.path.isfile(paza):
        eroare("lipseste %s sau ..\\gemini_pw.py langa el" % test)
    if sha(paza) != GEM_HASH_V467C:
        eroare("gemini_pw.py are %s, nu v4.6.7c" % sha(paza))
    if sha(test) != TEST_HASH_V467C:
        eroare("test_gemini_pw.py are %s, nu cel din c637bdcb" % sha(test))
    if os.path.exists(dosar) and os.listdir(dosar):
        eroare("dosarul de iesire nu e gol: " + dosar)
    s = importlib.util.spec_from_file_location("test_gemini_pw_5b", test)
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)                 # incarca si paza (m.gp), din ..\gemini_pw.py, ca testul ei
    if sha(m.gp.__file__) != GEM_HASH_V467C:
        eroare("modulul pazei incarcat nu e v4.6.7c")

    iz = m.idx_d20("input-area-v2", captura=m.D20B)

    def deschidere(atr):
        return "<input-area-v2%s>" % "".join(' %s="%s"' % (k, m._esc(v)) for k, v in atr)

    def pagina(card=None, filedata=True, inaltime=False, extra="", in_zona=""):
        # html_card din testul pazei (extra = in zona de drop, langa editor); inaltime = + style-ul --uploader-height pe zona
        # (input-area-v2), ca in jurnalul real 5b; in_zona = HTML pus direct in input-area-v2, in afara zonei de drop
        kw = {"extra": extra, "filedata": filedata}
        if card is not None:
            kw["card"] = card
        h = m.html_card(**kw)
        vechi = deschidere(m.D20B[0][iz][2])
        nou = deschidere(m.D20B[0][iz][2] + ((STIL_INALTIME,) if inaltime else ())) + in_zona
        if h.count(vechi) != 1:
            eroare("zona input-area-v2 nu apare o data in pagina")
        return h.replace(vechi, nou)

    imitat_span = next(c for n, c, g in m.FORME_IMITATE if n == "card real + span in plus la final")
    # (nume, html, cdp): semn=1 la toate (pe pagina reala locatorul vede semnele cardului; FakePg intoarce acelasi numar pe fiecare
    # din cele 3 numaratori ale lui _semn_locator, deci "locator 3")
    scenarii = (
        ("bun_filedata", pagina(), m.UA_REAL),                                        # 5b real: card real + Filedata
        ("bun_filedata_inaltime", pagina(inaltime=True), m.UA_REAL),                  # + necunoscutul --uploader-height (ca in jurnal)
        ("fara_filedata", pagina(filedata=False), m.UA_REAL),                         # card real fara Filedata -> ciorna_cu_atasamente
        ("card_gol_filedata", pagina(card="<uploader-file-preview></uploader-file-preview>"), m.UA_REAL),   # reproducerea Jakarinos
        ("filedata_plus_necunoscut", pagina(inaltime=True, in_zona="<video></video>"), m.UA_REAL),   # + media:video in zona
        ("filedata_plus_necunoscut_singur", pagina(in_zona="<video></video>"), m.UA_REAL),          # media:video in locul inaltimii
        ("filedata_plus_ua_card", pagina(), m.ua_card(m.in_card("button"))),          # + user-agent in cardul real
        ("filedata_card_imitat", pagina(card=m.FORME_IMITATE[0][1]), m.UA_REAL),     # <uploader-file-preview><input type=file>
        ("ciorna_goala_filedata", pagina(card=""), m.UA_REAL),                        # Filedata fara niciun fisier in ciorna
        # LIMITE (nu se vad in `stare` v4.6.7b r2): iesirea e identica octet cu octet cu a cazului bun
        ("limita_card_modificat", pagina(card=imitat_span), m.UA_REAL),               # card real + un span in chip
        ("limita_element_in_zona_drop", pagina(inaltime=True, extra="<button>x</button>"), m.UA_REAL),   # buton in zona de drop
    )
    os.makedirs(dosar, exist_ok=True)
    manifest = ["gemini_pw.py " + sha(paza), "test_gemini_pw.py " + sha(test)]
    for nume, html, cdp in scenarii:
        linii = m.stare_linii(m.gp, m.FakePg(html, semn=1, cdp_doc=cdp))
        text = "".join(l + "\n" for l in linii)
        try:
            octeti = text.encode("ascii")
        except UnicodeEncodeError:
            eroare("iesirea %s nu e ASCII" % nume)
        f = os.path.join(dosar, nume + ".txt")
        with open(f, "wb") as g:
            g.write(octeti)
        manifest.append("%s.txt %s" % (nume, hashlib.sha256(octeti).hexdigest().upper()))
    with open(os.path.join(dosar, "manifest.txt"), "wb") as g:
        g.write("".join(l + "\n" for l in manifest).encode("ascii"))
    print("OK iesiri_paza_5b (%d scenarii) in %s" % (len(scenarii), dosar))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
