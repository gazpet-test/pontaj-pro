# Paznicul supravegherilor (strat 3, 21.12.2026, acord Razvan). Fara AI, independent de sesiunile Claude: il porneste Task Scheduler
# la 10 minute (install_paznic.ps1, sarcina „Gazpet - Paznic supravegheri”).
# La fiecare rulare:
#   1) citeste registru.tsv (nume|script|program|ce) si verifica, pentru fiecare intrare aflata in programul ei, ca exista un proces bash
#      a carui linie de comanda contine scriptul (Win32_Process: vede si procesele din alta sesiune Windows, spre deosebire de `ps`);
#   2) o supraveghere lipsa de cel putin 15 min (prima vedere tinuta in stare_paznic.json) -> O SINGURA intrare in cutia coordonatoarei
#      (inbox_coordonatoare\<data>_<ora>_paznic_veghe-oprita-<nume>.md, „VEGHE_OPRITA: <nume> din <ora>”) pe incident;
#   3) daca lipseste chiar „inbox” (nimeni nu citeste cutia): UN WhatsApp catre owner pe incident, de pe contul asistentului, doar 07:00-22:00
#      (ora Romaniei), prin wa\manual.sh + wa\wa_send.py (lacatul tab-ului + garzile lor, inclusiv REFUZ_NOAPTE). Destinatarul sta in
#      paznic_config.json (local, nu in repo). Rezultat nesigur (SENT_PENDING / termen / iesire necunoscuta) = NU se retrimite.
#   Jurnal: paznic.log (rotit la 1 MB in paznic.log.1).
# Proba: --registru / --stare / --inbox / --log / --config pe fisiere de test, --acum "AAAA-LL-ZZ HH:MM" (ora injectata), --procese-test <fisier>
#   (o linie de comanda pe rand, in locul listarii reale), --dry-run (WhatsApp-ul doar notat, nimic trimis). Cu --acum nu se trimite nimic real.
import argparse, base64, datetime, json, os, re, subprocess, sys, time

VEGHE = os.path.dirname(os.path.abspath(__file__))
TASKS = os.path.dirname(VEGHE)
WA_DIR = os.path.join(TASKS, "wa")
INBOX = r"C:\Users\Public\paw-data\inbox_coordonatoare"
BASH = r"C:\Program Files\Git\bin\bash.exe"
PYTHON_POSIX = "/c/Program Files/Python313/python.exe"   # interpretorul cu Playwright (cel din poll_fire / wa_send)
PRAG = datetime.timedelta(minutes=15)
WA_DE_LA, WA_PANA = 7, 22            # fereastra WhatsApp: [07:00, 22:00)
WA_MAX_INCERCARI = 6                 # doar pentru esecuri CERTE (nimic trimis); la 10 min = ~1 ora
WA_TERMEN_S = 1800                   # manual.sh asteapta tab-ul pana la 5 min + wa_send are termenul lui intern de 15 min
LOG_MAX = 1_000_000
FARA_FEREASTRA = 0x08000000          # CREATE_NO_WINDOW (sarcina ruleaza cu pythonw, fara consola)
FMT = "%Y-%m-%d %H:%M:%S"

ap = argparse.ArgumentParser()
ap.add_argument("--registru", default=os.path.join(VEGHE, "registru.tsv"))
ap.add_argument("--stare", default=os.path.join(VEGHE, "stare_paznic.json"))
ap.add_argument("--inbox", default=INBOX)
ap.add_argument("--log", default=os.path.join(VEGHE, "paznic.log"))
ap.add_argument("--config", default=os.path.join(VEGHE, "paznic_config.json"))
ap.add_argument("--acum", help="ora injectata (ora Romaniei), AAAA-LL-ZZ HH:MM; doar pentru probe")
ap.add_argument("--procese-test", help="fisier cu linii de comanda (una pe rand) in locul listarii reale; doar pentru probe")
ap.add_argument("--dry-run", action="store_true", help="WhatsApp-ul doar se noteaza, nu se trimite")
ap.add_argument("--arata-procese", action="store_true", help="tipareste procesele bash gasite (diagnostic) si iese")
a = ap.parse_args()


def acum_ro():
    if a.acum: return datetime.datetime.strptime(a.acum, "%Y-%m-%d %H:%M")
    loc = datetime.datetime.now().astimezone(); off = loc.utcoffset().total_seconds() / 3600
    if off in (2, 3): return loc.replace(tzinfo=None, microsecond=0)        # serverul e pe fusul GTB (EET / EEST)
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=2)).replace(tzinfo=None, microsecond=0)  # fus neasteptat: EET


ACUM = acum_ro()


def jurnal(text):
    try:
        if os.path.exists(a.log) and os.path.getsize(a.log) > LOG_MAX: os.replace(a.log, a.log + ".1")
        with open(a.log, "a", encoding="utf-8") as f: f.write(f"{ACUM.strftime(FMT)} {text}\n")
    except OSError: pass
    print(text)


def scrie_atomic(cale, text):
    tmp = f"{cale}.tmp{os.getpid()}"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f: f.write(text); f.flush(); os.fsync(f.fileno())
    for i in range(10):                     # Windows: un cititor care tine fisierul deschis blocheaza inlocuirea cateva clipe
        try: os.replace(tmp, cale); return
        except PermissionError:
            if i == 9: raise
            time.sleep(0.5)


# ---------- registrul ----------
PROG = re.compile(r"^(non-stop|([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d)$")


def citeste_registru():
    intrari = []
    with open(a.registru, encoding="utf-8") as f:
        for nr, rand in enumerate(f, 1):
            rand = rand.rstrip("\r\n")
            if not rand.strip() or rand.lstrip().startswith("#"): continue
            p = rand.split("|")
            if len(p) < 4 or not p[0].strip() or not p[1].strip() or not PROG.match(p[2].strip()):
                jurnal(f"REGISTRU_RAND_INVALID {nr}: {rand[:120]}"); continue
            intrari.append({"nume": p[0].strip(), "script": p[1].strip(), "program": p[2].strip(), "ce": "|".join(p[3:]).strip()})
    return intrari


def in_program(prog, t):
    if prog == "non-stop": return True
    x, y = prog.split("-"); m = t.hour * 60 + t.minute
    de_la = int(x[:2]) * 60 + int(x[3:]); pana = int(y[:2]) * 60 + int(y[3:])
    return de_la <= m < pana if de_la < pana else (m >= de_la or m < pana)   # acelasi interval ca verifica.sh ([de_la, pana))


# ---------- procesele ----------
PS_LISTA = r"""[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$ErrorActionPreference = 'Stop'
$p = @(Get-CimInstance Win32_Process -Filter "ProcessId = __PID__ OR Name LIKE 'bash%' OR Name = 'sh.exe'" | ForEach-Object {
  [pscustomobject]@{ pid = [int]$_.ProcessId; nume = [string]$_.Name; cl = [string]$_.CommandLine } })
'PAZNIC_JSON ' + (ConvertTo-Json -InputObject $p -Compress -Depth 3)
"""


def lista_procese():
    """Liniile de comanda ale proceselor bash/sh. Canarul: propriul proces trebuie sa apara cu linia lui de comanda (altfel listarea nu e de
    incredere -> None, nimic nu se declara lipsa)."""
    if a.procese_test:
        with open(a.procese_test, encoding="utf-8") as f: return [l.rstrip("\r\n") for l in f if l.strip()], 0
    cod = base64.b64encode(PS_LISTA.replace("__PID__", str(os.getpid())).encode("utf-16-le")).decode("ascii")
    try:
        r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", cod],
                           capture_output=True, timeout=120, creationflags=FARA_FEREASTRA)
        linie = [l for l in r.stdout.decode("utf-8", "replace").splitlines() if l.startswith("PAZNIC_JSON ")]
        if r.returncode != 0 or len(linie) != 1: return None, f"powershell rc={r.returncode} {r.stderr.decode('utf-8', 'replace')[:200]}"
        lista = json.loads(linie[0][len("PAZNIC_JSON "):])
    except Exception as e:
        return None, f"{type(e).__name__}: {e}"[:300]
    if isinstance(lista, dict): lista = [lista]
    eu = [p for p in lista if p.get("pid") == os.getpid()]
    if len(eu) != 1 or "paznic" not in (eu[0].get("cl") or "").lower(): return None, "canarul (propriul proces) nu se vede cu linia de comanda"
    alte = [p for p in lista if p.get("pid") != os.getpid()]
    return [p.get("cl") or "" for p in alte], sum(1 for p in alte if not p.get("cl"))


def forme_cale(script):
    s = script.replace("\\", "/").lower(); f = {s}
    m = re.match(r"^/([a-z])/(.*)$", s)
    if m: f.add(f"{m[1]}:/{m[2]}")
    m = re.match(r"^([a-z]):/(.*)$", s)
    if m: f.add(f"/{m[1]}/{m[2]}")
    return f


def ruleaza(script, linii):
    tipare = [re.compile(re.escape(x) + r"(?=$|[\s'\";&|)])") for x in forme_cale(script)]   # numele intreg, nu prefix (x.sh vs x.sh.bak)
    for cl in linii:
        c = cl.replace("\\", "/").lower()
        if any(t.search(c) for t in tipare): return True
    return False


# ---------- starea ----------
def citeste_stare():
    if not os.path.exists(a.stare): return {"versiune": 1, "incidente": {}}
    try:
        with open(a.stare, encoding="utf-8") as f: s = json.load(f)
        if not isinstance(s, dict) or not isinstance(s.get("incidente"), dict): raise ValueError("forma necunoscuta")
        return s
    except Exception as e:
        rez = f"{a.stare}.corupt_{ACUM.strftime('%Y%m%d_%H%M%S')}"
        try: os.replace(a.stare, rez)
        except OSError: pass
        jurnal(f"STARE_CORUPTA ({type(e).__name__}) -> pastrata in {os.path.basename(rez)}; o iau de la zero, FARA WhatsApp la rularea asta")
        return {"versiune": 1, "incidente": {}, "fara_wa_rularea_asta": True}


def salveaza(stare):
    stare = {k: v for k, v in stare.items() if k != "fara_wa_rularea_asta"}
    stare["ultima_rulare"] = ACUM.strftime(FMT)
    scrie_atomic(a.stare, json.dumps(stare, ensure_ascii=False, indent=1))


def ora_txt(t):
    return t.strftime("%H:%M") if t.date() == ACUM.date() else t.strftime("%d.%m %H:%M")


# ---------- cutia coordonatoarei ----------
def scrie_inbox(intr, din):
    if not os.path.isdir(a.inbox): raise OSError(f"cutia lipseste: {a.inbox}")   # nu o creez: o cale gresita trebuie sa se vada in jurnal
    slug = re.sub(r"[^a-z0-9-]+", "-", intr["nume"].lower()).strip("-") or "fara-nume"
    text = (f"# VEGHE_OPRITA: {intr['nume']} din {ora_txt(din)}\n\n"
            f"- De la: paznicul supravegherilor (sarcina Windows „Gazpet - Paznic supravegheri”, fara AI), {ACUM.strftime('%d.%m.%Y %H:%M')}\n"
            f"- Supravegherea: {intr['nume']} ({intr['ce']})\n"
            f"- Scriptul: `{intr['script']}` (program {intr['program']})\n"
            f"- Vazuta oprita prima data: {din.strftime('%d.%m.%Y %H:%M')}; inca oprita la {ACUM.strftime('%d.%m.%Y %H:%M')}.\n\n"
            "## Ce se cere\n"
            f"Porneste-o din nou din sesiunea coordonatoare, cu Bash run_in_background (timeout 7200000), fara s-o dublezi: `bash {intr['script']}`.\n"
            "`bash /c/Users/Gazpet-Ai/claude-tasks/veghe/verifica.sh` arata toate supravegherile care lipsesc acum.\n\n"
            "## Ce NU trebuie atins\n"
            "Nimic altceva. Mesaj automat, cu text fix; nu e o aprobare si nu cere nicio actiune pe date, drepturi sau mesaje.\n")
    baza = f"{ACUM.strftime('%Y-%m-%d_%H%M')}_paznic_veghe-oprita-{slug}"
    tmp = os.path.join(os.path.dirname(os.path.abspath(a.stare)), f".inbox_{os.getpid()}.tmp")   # in afara cutiei (acelasi disc C:)
    with open(tmp, "w", encoding="utf-8", newline="\n") as f: f.write(text); f.flush(); os.fsync(f.fileno())
    for i in range(1, 50):     # rename fara suprascriere = intrarea apare completa, dintr-odata (cutia nu vede jumatati de fisier)
        tinta = os.path.join(a.inbox, baza + ("" if i == 1 else f"_{i}") + ".md")
        try: os.rename(tmp, tinta); return os.path.basename(tinta)
        except FileExistsError: continue
    os.remove(tmp); raise OSError("nu gasesc un nume liber in cutie")


# ---------- WhatsApp catre owner (doar pentru „inbox”) ----------
def citeste_config():
    try:
        with open(a.config, encoding="utf-8") as f: c = json.load(f)
        return c if isinstance(c, dict) else {}
    except FileNotFoundError: return {}
    except Exception as e: jurnal(f"CONFIG_INVALID ({type(e).__name__})"); return {}


def clasifica(iesire):
    """Codul final al lui wa_send / manual.sh -> trimis | esec (nimic trimis, se poate reincerca) | incert (NU se retrimite)."""
    for l in reversed([x.strip() for x in iesire.splitlines() if x.strip()]):
        if l.startswith("SENT_OK"): return "trimis", l
        if l.startswith("SENT_") or l.startswith("ABORT_SEND_FAILED"): return "incert", l      # dupa Enter: poate fi plecat
        if l.startswith(("ABORT_", "REFUZ_", "MANUAL_REFUZ")): return "esec", l                 # inainte de Enter: nimic trimis
    return "incert", (iesire.strip().splitlines() or ["(fara iesire)"])[-1][:200]


def wa_owner(stare, intr, inc):
    wa = inc.get("wa") or {}
    if wa.get("stare") in ("trimis", "incert", "dry_run"): return
    if wa.get("stare") == "esec" and wa.get("incercari", 0) >= WA_MAX_INCERCARI:
        if not wa.get("renuntat"): wa["renuntat"] = ACUM.strftime(FMT); inc["wa"] = wa; salveaza(stare); jurnal(f"WA_RENUNTAT {intr['nume']} dupa {wa['incercari']} esecuri certe ({wa.get('rezultat')})")
        return
    if stare.get("fara_wa_rularea_asta"): jurnal("WA_AMANAT: starea a fost refacuta la rularea asta"); return
    if not (WA_DE_LA <= ACUM.hour < WA_PANA):
        if not inc.get("wa_amanat_noapte"): inc["wa_amanat_noapte"] = ACUM.strftime(FMT); salveaza(stare); jurnal(f"WA_AMANAT_NOAPTE {intr['nume']} (se trimite dupa 07:00 daca e tot oprita)")
        return
    mesaj = f"Supravegherea {intr['nume']} de pe server e oprită din {ora_txt(datetime.datetime.strptime(inc['lipsa_din'], FMT))}. Deschide sesiunea coordonatoare."
    c = citeste_config(); dest = (c.get("wa_to") or "").strip()
    n = wa.get("incercari", 0) + 1
    if a.dry_run:
        inc["wa"] = {"stare": "dry_run", "la": ACUM.strftime(FMT), "incercari": n, "mesaj": mesaj}; salveaza(stare)
        jurnal(f"WA_DRY_RUN catre [{dest or 'destinatar din config'}]: {mesaj}"); return
    if not dest and not c.get("wa_comanda"):
        inc["wa"] = {"stare": "esec", "la": ACUM.strftime(FMT), "incercari": n, "rezultat": "WA_FARA_DESTINATAR (paznic_config.json: wa_to)"}
        salveaza(stare); jurnal(f"WA_ESEC {intr['nume']}: lipseste wa_to in paznic_config.json"); return
    if a.acum and not c.get("wa_comanda"):
        jurnal("WA_REFUZ_ORA_INJECTATA: cu --acum se trimite doar cu --dry-run"); return
    fmes = os.path.join(os.path.dirname(os.path.abspath(a.stare)), "paznic_mesaj_wa.txt")
    with open(fmes, "w", encoding="utf-8", newline="\n") as f: f.write(mesaj + "\n")
    fies = os.path.join(os.path.dirname(os.path.abspath(a.stare)), "paznic_wa_ultim.log")
    # intentia se scrie INAINTE de trimitere: o rulare intrerupta lasa „in_curs”, pe care urmatoarea il trece in „incert” (fara retrimitere)
    inc["wa"] = {"stare": "in_curs", "la": ACUM.strftime(FMT), "incercari": n, "mesaj": mesaj}; salveaza(stare)
    if c.get("wa_comanda"):     # doar probe: comanda falsa in locul trimiterii (lista de argumente; {mesaj} = fisierul cu textul)
        cmd = [x.replace("{mesaj}", fmes) for x in c["wa_comanda"]]
    else:
        cmd = [BASH, os.path.join(WA_DIR, "manual.sh").replace("\\", "/"), PYTHON_POSIX, "-I", "-X", "utf8", "wa_send.py",
               "--to", dest, "--msg-file", fmes.replace("\\", "/")]
    env = dict(os.environ, WA_CONT=(c.get("wa_cont") or "milmoi"))
    jurnal(f"WA_TRIMIT {intr['nume']} (incercarea {n}, cont {env['WA_CONT']})")
    with open(fies, "w", encoding="utf-8") as fo:
        p = subprocess.Popen(cmd, stdout=fo, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env, cwd=WA_DIR if os.path.isdir(WA_DIR) else None,
                             creationflags=FARA_FEREASTRA)
        try: p.wait(timeout=WA_TERMEN_S); termen = False
        except subprocess.TimeoutExpired: termen = True        # NU il omor: wa_send isi are termenul si lacatul lui; rezultatul ramane incert
    with open(fies, encoding="utf-8", errors="replace") as f: iesire = f.read()
    st, rez = ("incert", f"TERMEN_PAZNIC {WA_TERMEN_S}s (procesul continua singur)") if termen else clasifica(iesire)
    inc["wa"].update({"stare": st, "rezultat": rez, "terminat": ACUM.strftime(FMT)}); salveaza(stare)
    jurnal(f"WA_{st.upper()} {intr['nume']}: {rez}")


# ---------- rularea ----------
def main():
    stare = citeste_stare()
    for nume, inc in stare["incidente"].items():      # o rulare anterioara oprita in timpul trimiterii: NU se retrimite
        if (inc.get("wa") or {}).get("stare") == "in_curs":
            inc["wa"].update({"stare": "incert", "rezultat": "rulare anterioara intrerupta in timpul trimiterii"})
            jurnal(f"WA_INCERT {nume}: rularea anterioara s-a oprit in timpul trimiterii (nu retrimit; verifica pe telefon)")
    intrari = citeste_registru()
    linii, info = lista_procese()
    if a.arata_procese:
        print(f"necitite: {info}") if linii is not None else print(f"LISTARE_ESUATA: {info}")
        for l in linii or []: print(l[:300])
        return 0
    if linii is None:
        jurnal(f"LISTARE_ESUATA: {info} (nu declar nimic lipsa la rularea asta)"); salveaza(stare); return 2
    rez, vazute = [], set()
    for intr in intrari:
        nume = intr["nume"]; vazute.add(nume); inc = stare["incidente"].get(nume)
        if not in_program(intr["program"], ACUM):
            if inc: jurnal(f"IN_AFARA_PROGRAMULUI {nume}: incidentul din {inc['lipsa_din']} se inchide"); del stare["incidente"][nume]
            rez.append(f"{nume}=pauza"); continue
        if ruleaza(intr["script"], linii):
            if inc: jurnal(f"REVENIT {nume} (lipsea din {inc['lipsa_din']})"); del stare["incidente"][nume]
            rez.append(f"{nume}=ok"); continue
        if not inc:
            inc = stare["incidente"][nume] = {"lipsa_din": ACUM.strftime(FMT)}
            jurnal(f"LIPSA_NOUA {nume} ({intr['script']})")
        salveaza(stare)
        din = datetime.datetime.strptime(inc["lipsa_din"], FMT)
        rez.append(f"{nume}=LIPSA({ora_txt(din)})")
        if ACUM - din < PRAG: continue
        if not inc.get("inbox_scris"):
            try:
                inc["inbox_scris"] = scrie_inbox(intr, din); salveaza(stare); jurnal(f"INBOX_SCRIS {nume}: {inc['inbox_scris']}")
            except Exception as e:
                jurnal(f"INBOX_ESEC {nume}: {type(e).__name__}: {e}"[:300])
        if nume == "inbox": wa_owner(stare, intr, inc)
    for nume in [n for n in stare["incidente"] if n not in vazute]:    # scos din registru = nu mai e urmarit
        jurnal(f"SCOS_DIN_REGISTRU {nume}: incidentul se inchide"); del stare["incidente"][nume]
    salveaza(stare)
    jurnal("RULARE " + " ".join(rez) + (f" (procese fara linie de comanda: {info})" if info else ""))
    return 0


LACAT = os.path.abspath(a.stare) + ".lock"


def ia_lacat():
    """O singura rulare odata (sarcina are si IgnoreNew). Lacat ramas de la o rulare moarta: se ia dupa 60 de minute."""
    for _ in range(2):
        try:
            fd = os.open(LACAT, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, f"{os.getpid()} {ACUM.strftime(FMT)}\n".encode()); os.close(fd); return True
        except FileExistsError:
            try: varsta = time.time() - os.path.getmtime(LACAT)
            except OSError: continue
            if varsta < 3600 or a.acum: return False      # in probe (ora injectata) nu se sparge nimic
            try: os.remove(LACAT); jurnal(f"LACAT_VECHI sters ({int(varsta)} s)")
            except OSError: return False
    return False


if __name__ == "__main__":
    if not ia_lacat(): jurnal("ALTA_RULARE_IN_CURS (lacatul paznicului e luat); ies"); sys.exit(0)
    try: sys.exit(main())
    finally:
        try: os.remove(LACAT)
        except OSError: pass
