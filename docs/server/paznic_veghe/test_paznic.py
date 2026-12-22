# Probe pentru paznic.py (21.12.2026, r2 dupa review Jakarinos r1). Fara trimiteri reale: registru / stare / cutie / jurnal in dosar temporar,
# ora injectata (--acum), procesele dintr-un fisier (--procese-test), WhatsApp --dry-run sau o comanda falsa (wa_comanda in config de test).
# Rulare: python3 -I test_paznic.py   -> la final „TOATE_PROBELE_OK (n)” sau AssertionError.
import json, os, shutil, subprocess, sys, tempfile

AICI = os.path.dirname(os.path.abspath(__file__))
PAZNIC = os.path.join(AICI, "paznic.py")
PY = sys.executable
D = tempfile.mkdtemp(prefix="paznic_proba_")
REG, PROC, INB, CFG = (os.path.join(D, x) for x in ("registru_test.tsv", "procese.txt", "inbox", "config.json"))
os.makedirs(INB)
with open(REG, "w", encoding="utf-8") as f:
    f.write("# registru de proba\n"
            "inbox|/c/proba/inbox_veghe.sh|non-stop|cutia\n"
            "whatsapp|/c/proba/wa/poll_fire_v2.sh|07:00-21:55|whatsapp\n"
            "rand gresit fara bare\n")
B = '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" '
LINIE = {"inbox": B + "/c/proba/inbox_veghe.sh", "whatsapp": B + "/c/proba/wa/poll_fire_v2.sh",
         "inbox_bak": B + "/c/proba/inbox_veghe.sh.bak", "inbox_alt_disc": B + "/d/backup/c/proba/inbox_veghe.sh",
         "inbox_win": B + "C:\\proba\\inbox_veghe.sh", "inbox_ghilimele": "bash -c 'bash /c/proba/inbox_veghe.sh'"}
n_ok = 0


def caz(nume):
    global n_ok
    n_ok += 1; print(f"--- {nume}")


def reset():
    for x in os.listdir(D):
        p = os.path.join(D, x)
        if x == "inbox": shutil.rmtree(p); os.makedirs(p)
        elif x not in ("registru_test.tsv",): os.remove(p)


def ruleaza(acum, procese, dry=True, cfg=None, necitite=0, rc=0, utc=False):
    with open(PROC, "w", encoding="utf-8") as f: f.write("\n".join(LINIE[p] for p in procese) + "\n")
    if cfg is not None:
        with open(CFG, "w", encoding="utf-8") as f: json.dump(cfg, f)
    cmd = [PY, "-I", "-X", "utf8", PAZNIC, "--registru", REG, "--stare", os.path.join(D, "stare.json"), "--inbox", INB, "--log", os.path.join(D, "paznic.log"),
           "--config", CFG, "--acum-utc" if utc else "--acum", acum, "--procese-test", PROC, "--procese-necitite", str(necitite)] + (["--dry-run"] if dry else [])
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == rc, (r.returncode, r.stdout, r.stderr)
    return r.stdout


def cutie(): return sorted(x for x in os.listdir(INB) if x != "preluat")
def jurnal():
    with open(os.path.join(D, "paznic.log"), encoding="utf-8") as f: return f.read()
def nr(text, cheie): return sum(1 for l in text.splitlines() if cheie in l)
def stare():
    with open(os.path.join(D, "stare.json"), encoding="utf-8") as f: return json.load(f)
def scrie_stare(s):
    with open(os.path.join(D, "stare.json"), "w", encoding="utf-8") as f: f.write(s if isinstance(s, str) else json.dumps(s))


# 1) intrare lipsa: cutia se scrie O SINGURA data pe incident, dupa 15 min; WhatsApp o data (dry-run), in fereastra
caz("o singura intrare in cutie + un singur WhatsApp pe incident")
reset()
ruleaza("2026-12-21 12:00", ["whatsapp"]); assert cutie() == [] and nr(jurnal(), "WA_DRY_RUN") == 0
ruleaza("2026-12-21 12:10", ["whatsapp"]); assert cutie() == [], "sub 15 minute nu se scrie nimic"
ruleaza("2026-12-21 12:15", ["whatsapp"]); assert cutie() == ["2026-12-21_100000Z_paznic_veghe-oprita-inbox.md"], cutie()
t = open(os.path.join(INB, cutie()[0]), encoding="utf-8").read()
assert t.startswith("# VEGHE_OPRITA: inbox din 12:00\n"), t[:80]
assert "nu e dovedita complet" not in t
assert nr(jurnal(), "WA_DRY_RUN") == 1 and "Supravegherea inbox de pe server e oprită din 12:00. Deschide sesiunea coordonatoare." in jurnal()
for ora in ("12:25", "12:35", "13:45"): ruleaza(f"2026-12-21 {ora}", ["whatsapp"])
assert len(cutie()) == 1 and nr(jurnal(), "WA_DRY_RUN") == 1, "nicio repetare in acelasi incident"
assert "REGISTRU_RAND_INVALID 4" in jurnal()

caz("revenirea inchide incidentul; o oprire noua = incident nou (a doua intrare, al doilea WhatsApp)")
ruleaza("2026-12-21 13:55", ["whatsapp", "inbox"]); assert "REVENIT inbox" in jurnal() and stare()["incidente"] == {}
ruleaza("2026-12-21 14:05", ["whatsapp"]); ruleaza("2026-12-21 14:20", ["whatsapp"])
assert len(cutie()) == 2 and nr(jurnal(), "WA_DRY_RUN") == 2
ruleaza("2026-12-21 14:30", ["whatsapp"]); assert len(cutie()) == 2 and nr(jurnal(), "WA_DRY_RUN") == 2

caz("potrivirea caii: intreaga, delimitata la ambele capete; formele / si \\ si intre ghilimele")
for p, ok in (("inbox_bak", False), ("inbox_alt_disc", False), ("inbox_win", True), ("inbox_ghilimele", True), ("inbox", True)):
    reset(); ruleaza("2026-12-21 12:00", ["whatsapp", p])
    assert ("inbox=ok" in jurnal()) == ok and ("inbox=LIPSA(12:00)" in jurnal()) == (not ok), (p, jurnal())

# 2) noaptea: cutia se scrie, WhatsApp-ul NU; la 07:00 pleaca o data, daca e tot oprita
caz("fereastra 07-22: noaptea doar cutia, WhatsApp-ul la 07:00, o singura data")
reset()
ruleaza("2026-12-21 21:50", ["whatsapp"])
ruleaza("2026-12-21 21:59", ["whatsapp"]); assert cutie() == []
ruleaza("2026-12-21 22:05", []); assert len(cutie()) == 1 and nr(jurnal(), "WA_DRY_RUN") == 0 and nr(jurnal(), "WA_AMANAT_NOAPTE") == 1
for ora in ("2026-12-21 23:00", "2026-12-22 03:00", "2026-12-22 06:59"): ruleaza(ora, [])
assert nr(jurnal(), "WA_DRY_RUN") == 0 and nr(jurnal(), "WA_AMANAT_NOAPTE") == 1 and len(cutie()) == 1
ruleaza("2026-12-22 07:00", []); assert nr(jurnal(), "WA_DRY_RUN") == 1 and "e oprită din 21.12 21:50." in jurnal()
ruleaza("2026-12-22 07:10", []); assert nr(jurnal(), "WA_DRY_RUN") == 1 and len(cutie()) == 1
assert "whatsapp=pauza" in jurnal() and not any("whatsapp" in x for x in cutie())

caz("marginea ferestrei: 21:59 trimite, 22:00 nu")
reset(); ruleaza("2026-12-21 21:40", ["whatsapp"]); ruleaza("2026-12-21 21:59", ["whatsapp"]); assert nr(jurnal(), "WA_DRY_RUN") == 1
reset(); ruleaza("2026-12-21 21:45", ["whatsapp"]); ruleaza("2026-12-21 22:00", []); assert nr(jurnal(), "WA_DRY_RUN") == 0 and len(cutie()) == 1

caz("programul unei supravegheri: whatsapp lipsa dupa 21:55 nu e incident; la 07:20 (din 07:00) da, fara WhatsApp")
reset(); ruleaza("2026-12-21 21:56", ["inbox"]); ruleaza("2026-12-21 22:30", ["inbox"]); assert cutie() == []
ruleaza("2026-12-22 07:00", ["inbox"]); ruleaza("2026-12-22 07:20", ["inbox"])
assert cutie() == ["2026-12-22_050000Z_paznic_veghe-oprita-whatsapp.md"] and nr(jurnal(), "WA_") == 0

caz("ora Romaniei dupa regula UE, independenta de fusul serverului (vara / iarna / trecerile din 2026)")
for utc, ro in (("2026-07-01 19:30", "2026-07-01 22:30"), ("2026-12-21 12:00", "2026-12-21 14:00"), ("2026-03-29 00:59", "2026-03-29 02:59"),
                ("2026-03-29 01:00", "2026-03-29 04:00"), ("2026-10-25 00:59", "2026-10-25 03:59"), ("2026-10-25 01:00", "2026-10-25 03:00"),
                ("2027-03-28 01:00", "2027-03-28 04:00")):
    r = subprocess.run([PY, "-I", PAZNIC, "--test-ora-ro", utc, "--stare", os.path.join(D, "x.json")], capture_output=True, text=True)
    assert r.stdout.strip() == ro, (utc, r.stdout, r.stderr)

# 3) procese cu linia de comanda necitibila (alt context): lipsa nu e dovedita -> notificarea asteapta 60 min
caz("lipsa nedovedita (procese necitibile): nimic la 15 min, intrarea la 60 min cu nota")
reset(); ruleaza("2026-12-21 12:00", ["whatsapp"], necitite=2); ruleaza("2026-12-21 12:30", ["whatsapp"], necitite=2)
assert cutie() == [] and nr(jurnal(), "WA_DRY_RUN") == 0 and "nedovedita" in jurnal()
ruleaza("2026-12-21 13:00", ["whatsapp"], necitite=1); assert len(cutie()) == 1 and nr(jurnal(), "WA_DRY_RUN") == 1
assert "nu e dovedita complet" in open(os.path.join(INB, cutie()[0]), encoding="utf-8").read()
caz("o rulare fara procese necitibile dovedeste lipsa -> pragul normal de 15 min")
reset(); ruleaza("2026-12-21 12:00", ["whatsapp"], necitite=2); ruleaza("2026-12-21 12:10", ["whatsapp"], necitite=0)
ruleaza("2026-12-21 12:20", ["whatsapp"], necitite=3); assert len(cutie()) == 1 and nr(jurnal(), "WA_DRY_RUN") == 1

# 4) rezultatul trimiterii (comanda falsa in locul lui manual.sh / wa_send.py; nimic nu atinge tab-ul)
FALS = lambda cod: {"wa_to": "destinatar de proba", "wa_comanda": [PY, "-I", "-c", f"print('CHAT: proba'); print({cod!r})"]}
caz("esec cert (ABORT_TAB_OCUPAT) = reincercare la rularea urmatoare; SENT_OK = gata")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS("ABORT_TAB_OCUPAT (cod 4)"))
ruleaza("2026-12-21 12:15", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 1 and stare()["incidente"]["inbox"]["wa"]["stare"] == "esec"
ruleaza("2026-12-21 12:25", [], dry=False, cfg=FALS("SENT_OK")); assert nr(jurnal(), "WA_TRIMIT") == 2 and stare()["incidente"]["inbox"]["wa"]["stare"] == "trimis"
ruleaza("2026-12-21 12:35", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 2

caz("rezultat incert (SENT_PENDING, ABORT_SEND_FAILED) = NU se retrimite")
for cod in ("SENT_PENDING (fara bifa dupa 60s - verifica pe telefon)", "ABORT_SEND_FAILED (semn rosu pe mesaj)", "SENT_INCERT_TERMEN (x)"):
    reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS(cod))
    ruleaza("2026-12-21 12:15", [], dry=False); ruleaza("2026-12-21 12:25", [], dry=False)
    assert nr(jurnal(), "WA_TRIMIT") == 1 and stare()["incidente"]["inbox"]["wa"]["stare"] == "incert", cod

caz("iesire necunoscuta (eroare python) = incert, fara retrimitere")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={"wa_to": "x", "wa_comanda": [PY, "-I", "-c", "raise SystemExit('Traceback ceva')"]})
ruleaza("2026-12-21 12:15", [], dry=False); ruleaza("2026-12-21 12:25", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 1

caz("dupa 6 esecuri certe paznicul renunta (fara bucla)")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS("MANUAL_REFUZ: tab-ul inca ocupat dupa 5 min"))
for i in range(9): ruleaza(f"2026-12-21 {13 + i}:00", [], dry=False)
assert nr(jurnal(), "WA_TRIMIT") == 6 and nr(jurnal(), "WA_RENUNTAT") == 1

caz("rulare intrerupta in timpul trimiterii (stare „in_curs”) = incert, fara retrimitere")
reset()
scrie_stare({"versiune": 3, "incidente": {"inbox": {"lipsa_din_utc": "2026-12-21 10:00:00", "dovedit": "2026-12-21 12:00:00", "inbox_scris": "x.md",
                                                    "wa": {"stare": "in_curs", "incercari": 1}}}})
ruleaza("2026-12-21 12:30", [], dry=False, cfg=FALS("SENT_OK"))
assert nr(jurnal(), "WA_TRIMIT") == 0 and stare()["incidente"]["inbox"]["wa"]["stare"] == "incert"

caz("fara wa_to in config: nimic trimis, notat esec")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={}); ruleaza("2026-12-21 12:15", [], dry=False)
assert "WA_ESEC inbox: lipseste wa_to" in jurnal() and nr(jurnal(), "WA_TRIMIT") == 0

caz("cu ora injectata si fara --dry-run / comanda de test nu se trimite nimic real")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={"wa_to": "cineva"}); ruleaza("2026-12-21 12:15", [], dry=False)
assert "WA_REFUZ_ORA_INJECTATA" in jurnal() and nr(jurnal(), "WA_TRIMIT") == 0

# 5) intreruperi si stare pierduta (review r1 P1)
NUME_W = "2026-12-21_100000Z_paznic_veghe-oprita-whatsapp.md"
PREP_W = os.path.join(D, ".pregatit_" + NUME_W)
INC_W = {"lipsa_din_utc": "2026-12-21 10:00:00", "dovedit": "2026-12-21 12:00:00"}
caz("cadere DUPA publicare, inainte de notare: nu se scrie a doua, oriunde ar fi mutata intrarea (cutie / preluat / arhiva / stearsa)")
for unde in ("", "preluat", os.path.join("preluat", "2026-12"), "arhiva", None):
    reset()
    if unde is not None:
        os.makedirs(os.path.join(INB, unde), exist_ok=True); open(os.path.join(INB, unde, NUME_W), "w").write("publicata inainte de cadere\n")
    scrie_stare({"versiune": 3, "incidente": {"whatsapp": dict(INC_W, inbox_pregatit=True)}})     # pasul 2 facut: fisierul pregatit a disparut
    ruleaza("2026-12-21 12:20", ["inbox"]); ruleaza("2026-12-21 12:30", ["inbox"])
    assert "INBOX_EXISTA whatsapp" in jurnal() and "INBOX_SCRIS" not in jurnal(), (unde, jurnal())
    n = sum(len(f) for _r, _d, f in os.walk(INB)); assert n == (0 if unde is None else 1), (unde, n)

caz("cadere INTRE pregatire si publicare: la reluare se publica exact fisierul pregatit, o data")
reset(); open(PREP_W, "w", encoding="utf-8").write("# VEGHE_OPRITA: whatsapp din 12:00\ntext pregatit\n")
scrie_stare({"versiune": 3, "incidente": {"whatsapp": dict(INC_W, inbox_pregatit=True)}})
ruleaza("2026-12-21 12:20", ["inbox"]); ruleaza("2026-12-21 12:30", ["inbox"])
assert cutie() == [NUME_W] and nr(jurnal(), "INBOX_SCRIS whatsapp") == 1 and not os.path.exists(PREP_W)
assert open(os.path.join(INB, NUME_W), encoding="utf-8").read().endswith("text pregatit\n")

caz("cadere IN TIMPUL pregatirii (nedeclarata in stare): fisierul partial se rescrie complet si se publica o data")
reset(); open(PREP_W, "w", encoding="utf-8").write("# VEGHE_OPR")
scrie_stare({"versiune": 3, "incidente": {"whatsapp": dict(INC_W)}})
ruleaza("2026-12-21 12:20", ["inbox"]); ruleaza("2026-12-21 12:30", ["inbox"])
assert cutie() == [NUME_W] and "## Ce NU trebuie atins" in open(os.path.join(INB, NUME_W), encoding="utf-8").read()

caz("schimbarea orei: durata si identitatea in UTC (29.03: 10 min reale nu ajung; 25.10: 20 min reale ajung; aceeasi ora locala de doua ori = doua incidente)")
reset(); ruleaza("2026-03-29 00:50", [], utc=True); ruleaza("2026-03-29 01:00", [], utc=True); assert cutie() == [], cutie()
ruleaza("2026-03-29 01:05", [], utc=True); assert cutie() == ["2026-03-29_005000Z_paznic_veghe-oprita-inbox.md"], cutie()
assert "# VEGHE_OPRITA: inbox din 02:50" in open(os.path.join(INB, cutie()[0]), encoding="utf-8").read()
reset(); ruleaza("2026-10-25 00:50", [], utc=True); ruleaza("2026-10-25 01:10", [], utc=True); assert len(cutie()) == 1, cutie()
reset()
for t, p in (("00:30", []), ("00:45", []), ("00:50", ["inbox"]), ("01:30", []), ("01:45", [])): ruleaza(f"2026-10-25 {t}", p, utc=True)
assert cutie() == ["2026-10-25_003000Z_paznic_veghe-oprita-inbox.md", "2026-10-25_013000Z_paznic_veghe-oprita-inbox.md"], cutie()
assert all("inbox din 03:30" in open(os.path.join(INB, x), encoding="utf-8").read() for x in cutie())

caz("stare corupta dupa SENT_OK: fara al doilea WhatsApp / a doua intrare pentru acelasi incident; revine -> incidentele noi se notifica")
reset(); ruleaza("2026-12-21 12:00", ["whatsapp"], dry=False, cfg=FALS("SENT_OK")); ruleaza("2026-12-21 12:15", ["whatsapp"], dry=False)
assert nr(jurnal(), "WA_TRIMIT") == 1 and len(cutie()) == 1
scrie_stare("{nu e json")
for ora in ("12:25", "12:35", "12:50", "13:30", "15:00"): ruleaza(f"2026-12-21 {ora}", ["whatsapp"], dry=False)
assert "STARE_CORUPTA" in jurnal() and nr(jurnal(), "WA_TRIMIT") == 1 and len(cutie()) == 1 and nr(jurnal(), "NOTIFICARE_SUSPENDATA inbox") == 1
assert any(x.startswith("stare.json.corupt_") for x in os.listdir(D))
ruleaza("2026-12-21 15:10", ["whatsapp", "inbox"]); assert "SUSPENDARE_RIDICATA inbox" in jurnal() and stare()["suspendate"] == []
ruleaza("2026-12-21 15:20", ["whatsapp"], dry=False); ruleaza("2026-12-21 15:35", ["whatsapp"], dry=False)
assert nr(jurnal(), "WA_TRIMIT") == 2 and len(cutie()) == 2

caz("JSON valid dar strambat (incident null / fara lipsa_din / stare wa necunoscuta) = corupt, fara cadere si fara notificari duble")
for strambat in ({"incidente": {"inbox": None}}, {"incidente": {"inbox": {"x": 1}}}, {"incidente": {"inbox": {"lipsa_din_utc": "2026-12-21 10:00:00", "wa": {"stare": "ceva"}}}}, {"incidente": {"inbox": {"lipsa_din": "2026-12-21 12:00:00"}}},
                 {"incidente": [], "x": 1}, [1, 2]):
    reset(); scrie_stare(strambat)
    ruleaza("2026-12-21 12:00", ["whatsapp"]); ruleaza("2026-12-21 12:30", ["whatsapp"])
    assert "STARE_CORUPTA" in jurnal() and cutie() == [] and nr(jurnal(), "WA_DRY_RUN") == 0, strambat

caz("stare stearsa dupa rulari anterioare = istoric pierdut (suspendare); prima rulare (fara jurnal) = pornire curata")
reset(); ruleaza("2026-12-21 12:00", ["whatsapp", "inbox"]); os.remove(os.path.join(D, "stare.json"))
ruleaza("2026-12-21 12:10", ["whatsapp"]); ruleaza("2026-12-21 12:40", ["whatsapp"])
assert "STARE_LIPSA" in jurnal() and cutie() == [] and "SUSPENDARE_RIDICATA whatsapp" in jurnal()
assert stare()["suspendate"] == ["inbox"], stare()

caz("lacatul paznicului: tinut de alt proces viu -> a doua rulare iese fara sa faca nimic; procesul mort -> lacatul e liber")
reset()
tinator = subprocess.Popen([PY, "-I", "-c", "import msvcrt, os, sys, time\nfd = os.open(sys.argv[1], os.O_RDWR | os.O_CREAT)\n"
                            "msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)\nprint('TIN', flush=True)\ntime.sleep(60)", os.path.join(D, "stare.json.lock")],
                           stdout=subprocess.PIPE, text=True)
assert tinator.stdout.readline().strip() == "TIN"
ruleaza("2026-12-21 12:00", []); assert "ALTA_RULARE_IN_CURS" in jurnal() and "LIPSA_NOUA" not in jurnal()
tinator.kill(); tinator.wait()
ruleaza("2026-12-21 12:10", []); assert "LIPSA_NOUA inbox" in jurnal()
assert os.path.exists(os.path.join(D, "stare.json.lock")), "fisierul de lacat nu se sterge"

caz("cutia lipsa (cale gresita): eroare in jurnal, reincercare la rularea urmatoare")
reset(); shutil.rmtree(INB)
ruleaza("2026-12-21 12:00", ["inbox"]); ruleaza("2026-12-21 12:15", ["inbox"]); assert "INBOX_ESEC whatsapp" in jurnal()
os.makedirs(INB); ruleaza("2026-12-21 12:25", ["inbox"]); assert cutie() == [NUME_W]

caz("rotirea jurnalului la 1 MB")
reset(); open(os.path.join(D, "paznic.log"), "w").write("x" * 1_000_100)
ruleaza("2026-12-21 12:00", ["inbox", "whatsapp"]); assert os.path.getsize(os.path.join(D, "paznic.log.1")) > 1_000_000 and os.path.getsize(os.path.join(D, "paznic.log")) < 2000

shutil.rmtree(D)
print(f"TOATE_PROBELE_OK ({n_ok})")
