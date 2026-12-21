# Probe pentru paznic.py (21.12.2026). Fara trimiteri reale: registru / stare / cutie / jurnal in dosar temporar, ora injectata (--acum),
# procesele dintr-un fisier (--procese-test), WhatsApp --dry-run sau o comanda falsa (wa_comanda in config de test).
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
LINIE = {"inbox": '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" /c/proba/inbox_veghe.sh',
         "whatsapp": '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" /c/proba/wa/poll_fire_v2.sh',
         "inbox_bak": '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" /c/proba/inbox_veghe.sh.bak'}
n_ok = 0


def caz(nume):
    global n_ok
    n_ok += 1; print(f"--- {nume}")


def reset():
    for x in os.listdir(D):
        p = os.path.join(D, x)
        if x == "inbox": shutil.rmtree(p); os.makedirs(p)
        elif x not in ("registru_test.tsv",): os.remove(p)


def ruleaza(acum, procese, dry=True, cfg=None, stare="stare.json"):
    with open(PROC, "w", encoding="utf-8") as f: f.write("\n".join(LINIE[p] for p in procese) + "\n")
    if cfg is not None:
        with open(CFG, "w", encoding="utf-8") as f: json.dump(cfg, f)
    cmd = [PY, "-I", "-X", "utf8", PAZNIC, "--registru", REG, "--stare", os.path.join(D, stare), "--inbox", INB, "--log", os.path.join(D, "paznic.log"),
           "--config", CFG, "--acum", acum, "--procese-test", PROC] + (["--dry-run"] if dry else [])
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, (r.returncode, r.stdout, r.stderr)
    return r.stdout


def cutie(): return sorted(os.listdir(INB))
def jurnal():
    with open(os.path.join(D, "paznic.log"), encoding="utf-8") as f: return f.read()
def nr(text, cheie): return sum(1 for l in text.splitlines() if cheie in l)
def stare():
    with open(os.path.join(D, "stare.json"), encoding="utf-8") as f: return json.load(f)


# 1) intrare lipsa: cutia se scrie O SINGURA data pe incident, dupa 15 min; WhatsApp o data (dry-run), in fereastra
caz("o singura intrare in cutie + un singur WhatsApp pe incident")
reset()
ruleaza("2026-12-21 12:00", ["whatsapp"]); assert cutie() == [] and nr(jurnal(), "WA_DRY_RUN") == 0
ruleaza("2026-12-21 12:10", ["whatsapp"]); assert cutie() == [], "sub 15 minute nu se scrie nimic"
ruleaza("2026-12-21 12:15", ["whatsapp"]); assert len(cutie()) == 1, cutie()
t = open(os.path.join(INB, cutie()[0]), encoding="utf-8").read()
assert t.startswith("# VEGHE_OPRITA: inbox din 12:00\n"), t[:80]
assert cutie()[0] == "2026-12-21_1215_paznic_veghe-oprita-inbox.md", cutie()
assert nr(jurnal(), "WA_DRY_RUN") == 1 and "Supravegherea inbox de pe server e oprită din 12:00. Deschide sesiunea coordonatoare." in jurnal()
for ora in ("12:25", "12:35", "13:45"): ruleaza(f"2026-12-21 {ora}", ["whatsapp"])
assert len(cutie()) == 1 and nr(jurnal(), "WA_DRY_RUN") == 1, "nicio repetare in acelasi incident"
assert "REGISTRU_RAND_INVALID 4" in jurnal()

caz("revenirea inchide incidentul; o oprire noua = incident nou (a doua intrare, al doilea WhatsApp)")
ruleaza("2026-12-21 13:55", ["whatsapp", "inbox"]); assert "REVENIT inbox" in jurnal() and stare()["incidente"] == {}
ruleaza("2026-12-21 14:05", ["whatsapp"]); ruleaza("2026-12-21 14:20", ["whatsapp"])
assert len(cutie()) == 2 and nr(jurnal(), "WA_DRY_RUN") == 2
ruleaza("2026-12-21 14:30", ["whatsapp"]); assert len(cutie()) == 2 and nr(jurnal(), "WA_DRY_RUN") == 2

caz("numele intreg al scriptului: inbox_veghe.sh.bak nu tine loc de inbox_veghe.sh")
reset(); ruleaza("2026-12-21 12:00", ["whatsapp", "inbox_bak"]); assert "inbox=LIPSA(12:00)" in jurnal()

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
# whatsapp (07:00-21:55): lipsa la 22:05 / noaptea nu e incident (pauza programata); la 07:00 incepe incidentul lui
assert "whatsapp=pauza" in jurnal() and not any("whatsapp" in x for x in cutie())

caz("marginea ferestrei: 21:59 trimite, 22:00 nu")
reset(); ruleaza("2026-12-21 21:40", ["whatsapp"]); ruleaza("2026-12-21 21:59", ["whatsapp"]); assert nr(jurnal(), "WA_DRY_RUN") == 1
reset(); ruleaza("2026-12-21 21:45", ["whatsapp"]); ruleaza("2026-12-21 22:00", []); assert nr(jurnal(), "WA_DRY_RUN") == 0 and len(cutie()) == 1

caz("programul unei supravegheri: whatsapp lipsa la 21:55 nu e incident; la 07:20 (din 07:00) da")
reset(); ruleaza("2026-12-21 21:56", ["inbox"]); ruleaza("2026-12-21 22:30", ["inbox"]); assert cutie() == []
ruleaza("2026-12-22 07:00", ["inbox"]); ruleaza("2026-12-22 07:20", ["inbox"])
assert cutie() == ["2026-12-22_0720_paznic_veghe-oprita-whatsapp.md"] and nr(jurnal(), "WA_") == 0, "pentru whatsapp doar cutia, fara WhatsApp"

# 3) rezultatul trimiterii (comanda falsa in locul lui manual.sh / wa_send.py; nimic nu atinge tab-ul)
FALS = lambda cod: {"wa_to": "destinatar de proba", "wa_comanda": [PY, "-I", "-c", f"import sys; print('CHAT: proba'); print({cod!r})"]}
caz("esec cert (ABORT_TAB_OCUPAT) = reincercare la rularea urmatoare; SENT_OK = gata")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS("ABORT_TAB_OCUPAT (cod 4)"))
ruleaza("2026-12-21 12:15", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 1 and stare()["incidente"]["inbox"]["wa"]["stare"] == "esec"
ruleaza("2026-12-21 12:25", [], dry=False, cfg=FALS("SENT_OK")); assert nr(jurnal(), "WA_TRIMIT") == 2 and stare()["incidente"]["inbox"]["wa"]["stare"] == "trimis"
ruleaza("2026-12-21 12:35", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 2

caz("rezultat incert (SENT_PENDING) = NU se retrimite")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS("SENT_PENDING (fara bifa dupa 60s - verifica pe telefon)"))
ruleaza("2026-12-21 12:15", [], dry=False); ruleaza("2026-12-21 12:25", [], dry=False)
assert nr(jurnal(), "WA_TRIMIT") == 1 and stare()["incidente"]["inbox"]["wa"]["stare"] == "incert"

caz("iesire necunoscuta (eroare python) = incert, fara retrimitere")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={"wa_to": "x", "wa_comanda": [PY, "-I", "-c", "raise SystemExit('Traceback ceva')"]})
ruleaza("2026-12-21 12:15", [], dry=False); ruleaza("2026-12-21 12:25", [], dry=False); assert nr(jurnal(), "WA_TRIMIT") == 1

caz("dupa 6 esecuri certe paznicul renunta (fara bucla)")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg=FALS("MANUAL_REFUZ: tab-ul inca ocupat dupa 5 min"))
for i in range(9): ruleaza(f"2026-12-21 {13 + i}:00", [], dry=False)
assert nr(jurnal(), "WA_TRIMIT") == 6 and nr(jurnal(), "WA_RENUNTAT") == 1

caz("rulare intrerupta in timpul trimiterii (stare „in_curs”) = incert, fara retrimitere")
reset()
with open(os.path.join(D, "stare.json"), "w", encoding="utf-8") as f:
    json.dump({"versiune": 1, "incidente": {"inbox": {"lipsa_din": "2026-12-21 12:00:00", "inbox_scris": "x.md", "wa": {"stare": "in_curs", "incercari": 1}}}}, f)
ruleaza("2026-12-21 12:30", [], dry=False, cfg=FALS("SENT_OK"))
assert nr(jurnal(), "WA_TRIMIT") == 0 and stare()["incidente"]["inbox"]["wa"]["stare"] == "incert"

caz("fara wa_to in config: nimic trimis, notat esec")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={}); ruleaza("2026-12-21 12:15", [], dry=False)
assert "WA_ESEC inbox: lipseste wa_to" in jurnal() and nr(jurnal(), "WA_TRIMIT") == 0

caz("cu ora injectata si fara --dry-run / comanda de test nu se trimite nimic real")
reset(); ruleaza("2026-12-21 12:00", [], dry=False, cfg={"wa_to": "cineva"}); ruleaza("2026-12-21 12:15", [], dry=False)
assert "WA_REFUZ_ORA_INJECTATA" in jurnal() and nr(jurnal(), "WA_TRIMIT") == 0

caz("stare corupta: pastrata deoparte, fara WhatsApp la rularea respectiva")
reset(); open(os.path.join(D, "stare.json"), "w").write("{nu e json")
ruleaza("2026-12-21 12:00", []); assert "STARE_CORUPTA" in jurnal() and any(x.startswith("stare.json.corupt_") for x in os.listdir(D))

caz("lacatul paznicului: o a doua rulare simultana iese fara sa faca nimic")
reset(); open(os.path.join(D, "stare.json.lock"), "w").write("1 x\n")
ruleaza("2026-12-21 12:00", []); assert "ALTA_RULARE_IN_CURS" in jurnal() and "LIPSA_NOUA" not in jurnal()

caz("cutia lipsa (cale gresita): eroare in jurnal, reincercare la rularea urmatoare")
reset(); shutil.rmtree(INB)
ruleaza("2026-12-21 12:00", ["inbox"]); ruleaza("2026-12-21 12:15", ["inbox"]); assert "INBOX_ESEC whatsapp" in jurnal()
os.makedirs(INB); ruleaza("2026-12-21 12:25", ["inbox"]); assert cutie() == ["2026-12-21_1225_paznic_veghe-oprita-whatsapp.md"]

caz("rotirea jurnalului la 1 MB")
reset(); open(os.path.join(D, "paznic.log"), "w").write("x" * 1_000_100)
ruleaza("2026-12-21 12:00", ["inbox", "whatsapp"]); assert os.path.getsize(os.path.join(D, "paznic.log.1")) > 1_000_000 and os.path.getsize(os.path.join(D, "paznic.log")) < 2000

shutil.rmtree(D)
print(f"TOATE_PROBELE_OK ({n_ok})")
