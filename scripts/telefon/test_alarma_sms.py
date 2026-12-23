# Teste alarma_sms.py: portile (pure, cu ceas injectat), fluxul ruleaza() cu sonda si trimitator falsi, trimiterea prin adb-ul FALS (adb_fals.py).
# Niciun telefon real, nicio retea reala (sonda e injectata), numere FICTIVE.
#   python -X utf8 -m unittest discover -s scripts/telefon -p "test_*.py" -v
import os, io, sys, json, shlex, tempfile, datetime, unittest, contextlib
from xml.sax.saxutils import quoteattr

AICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AICI)
import alarma_sms as al  # noqa: E402
import telefon_comun as tc  # noqa: E402

ADB_FALS = os.path.join(AICI, "adb_fals.py")
UTC = datetime.timezone.utc
NUMAR = "+40700000001"            # fictiv
ALT_NUMAR = "+40700000002"        # fictiv
TEXT = al.MESAJE["INTERNET_CAZUT"]
ZI = datetime.datetime(2026, 12, 23, 10, 0, tzinfo=UTC)          # 12:00 ora Romaniei (iarna, +2)
MIN = datetime.timedelta(minutes=1)
ORA = datetime.timedelta(hours=1)


def iso(dt):
    return tc.iso_ro(dt)


def stare(acum, cazute_min=(), ok_min=(), sms=()):
    """verificari la acum - m minute; sms = [(moment, stare)]."""
    v = [(acum - m * MIN, True) for m in cazute_min] + [(acum - m * MIN, False) for m in ok_min]
    v.sort(key=lambda x: x[0])
    return {"versiune": 1, "verificari": [{"ora": iso(o), "cazut": c, "tinte": [not c] * 3} for o, c in v],
            "sms": [{"cheie": f"k{i}", "ora": iso(o), "cod": "INTERNET_CAZUT", "stare": st, "motiv": "", "incident": None} for i, (o, st) in enumerate(sms)]}


PATRU = (15, 10, 5, 0)   # patru verificari cazute la 5 minute: prima acum 15 minute


# ----------------------------------------------------------------------------------------------------------------------- portile (pure)
class TestDecizie(unittest.TestCase):
    def d(self, s, acum=ZI):
        return al.decide(s, acum)[:2]

    def test_internet_cazut_15_minute(self):
        self.assertEqual(self.d(stare(ZI, PATRU)), (True, "internet_cazut"))

    def test_trei_verificari_dar_doar_10_minute(self):
        self.assertEqual(self.d(stare(ZI, (10, 5, 0))), (False, "sub_15_minute"))

    def test_doua_verificari(self):
        self.assertEqual(self.d(stare(ZI, (5, 0))), (False, "prea_putine_verificari"))

    def test_o_reusita_reseteaza_seria(self):
        self.assertEqual(self.d(stare(ZI, (20, 15, 10, 0), ok_min=(5,))), (False, "prea_putine_verificari"))

    def test_ultima_reusita(self):
        self.assertEqual(self.d(stare(ZI, (20, 15, 10, 5), ok_min=(0,))), (False, "internet_ok"))

    def test_pauza_mare_rupe_seria(self):
        self.assertEqual(self.d(stare(ZI, (40, 35, 30, 25, 15, 10, 5, 0)))[0], True)
        self.assertEqual(self.d(stare(ZI, (40, 35, 30, 25, 10, 5, 0))), (False, "sub_15_minute"))   # 25 -> 10 = 15 min > 7

    def test_noapte_iarna(self):
        for h, m, noapte in ((19, 59, False), (20, 0, True), (23, 0, True), (4, 59, True), (5, 0, False)):   # UTC; RO = +2
            acum = datetime.datetime(2026, 12, 23, h, m, tzinfo=UTC)
            self.assertEqual(self.d(stare(acum, PATRU), acum)[1] == "noapte", noapte, (h, m))

    def test_noapte_vara(self):
        for h, m, noapte in ((18, 59, False), (19, 0, True), (3, 59, True), (4, 0, False)):                  # UTC; RO = +3
            acum = datetime.datetime(2026, 7, 1, h, m, tzinfo=UTC)
            self.assertEqual(self.d(stare(acum, PATRU), acum)[1] == "noapte", noapte, (h, m))

    def test_plafon_6_ore_orice_incercare(self):
        for st in ("trimis", "esuat", "necunoscut", "simulat"):
            s = stare(ZI, PATRU, sms=[(ZI - 6 * ORA + MIN, st)])
            self.assertEqual(self.d(s)[0], False, st)
        self.assertEqual(self.d(stare(ZI, PATRU, sms=[(ZI - 6 * ORA - MIN, "trimis")])), (True, "internet_cazut"))

    def test_plafon_zi_ora_romaniei(self):
        acum = datetime.datetime(2026, 12, 23, 13, 30, tzinfo=UTC)                     # 15:30 RO
        trei = [(datetime.datetime(2026, 12, 23, h, 0, tzinfo=UTC), "trimis") for h in (5, 6, 7)]   # 07:00, 08:00, 09:00 RO
        self.assertEqual(self.d(stare(acum, PATRU, sms=trei), acum), (False, "plafon_zi"))
        self.assertEqual(self.d(stare(acum, PATRU, sms=trei[:2]), acum), (True, "internet_cazut"))
        ieri = [(o - 24 * ORA, st) for o, st in trei]
        self.assertEqual(self.d(stare(acum, PATRU, sms=ieri), acum), (True, "internet_cazut"))
        # 22.12 22:30 UTC = 23.12 00:30 RO: e AZI in Romania (desi e ieri in UTC)
        noaptea = [(datetime.datetime(2026, 12, 22, 22, 30, tzinfo=UTC), "esuat")] + trei[:2]
        self.assertEqual(self.d(stare(acum, PATRU, sms=noaptea), acum), (False, "plafon_zi"))
        # aceeasi ora scrisa cu fusul UTC in stare (forma acceptata de citire): ziua se calculeaza tot in Romania
        s = stare(acum, PATRU, sms=noaptea)
        s["sms"][0]["ora"] = "2026-12-22T22:30:00+00:00"
        self.assertEqual(self.d(s, acum), (False, "plafon_zi"))

    def test_necunoscut_nu_se_retrimite_in_acelasi_incident(self):
        acum = ZI + 7 * ORA
        cazute = tuple(range(7 * 60 + 15, -1, -5))                                      # seria tine de 7 ore si 15 minute
        s = stare(acum, cazute, sms=[(ZI, "necunoscut")])
        self.assertEqual(self.d(s, acum), (False, "necunoscut_nu_se_retrimite"))
        s = stare(acum, PATRU, ok_min=(30,), sms=[(ZI, "necunoscut")])                  # internetul a revenit intre timp: incident nou
        self.assertEqual(self.d(s, acum), (True, "internet_cazut"))

    def test_ceas_dat_inapoi_blocheaza(self):
        self.assertEqual(self.d(stare(ZI, PATRU, sms=[(ZI + 2 * ORA, "trimis")])), (False, "plafon_6_ore"))


# ----------------------------------------------------------------------------------------------------------------------- configurare si rulare
class TrimitatorFals:
    def __init__(self, rezultat=("trimis", "ok"), verifica=None):
        self.apeluri, self.rezultat, self.verifica = [], rezultat, verifica

    def trimite(self, numar, text):
        self.apeluri.append((numar, text))
        if self.verifica: self.verifica()
        if isinstance(self.rezultat, Exception): raise self.rezultat
        return self.rezultat

    def pregateste(self, numar, text):
        self.apeluri.append(("pregateste", numar, text))
        return al.Pregatire(True, "gata", 1, 1, 0), "x"


class BazaRulare(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.config = os.path.join(self.dir, "config.json")
        self.cale_stare = os.path.join(self.dir, "stare.json")
        self.scrie_config({"destinatar": NUMAR})

    def tearDown(self):
        self.tmp.cleanup()

    def scrie_config(self, o):
        with open(self.config, "w", encoding="utf-8") as f: f.write(o if isinstance(o, str) else json.dumps(o))

    def ruleaza(self, *extra, acum=ZI, cazut=True, trimitator=None, sonda=None):
        out = io.StringIO()
        sonda = sonda or (lambda g, p: not cazut)
        with contextlib.redirect_stdout(out):
            cod = al.ruleaza(["--config", self.config, "--stare", self.cale_stare] + list(extra), sonda=sonda, acum=acum, trimitator=trimitator)
        self.iesire = [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]
        return cod

    def serie(self, trimitator, activ=True, pana_la=ZI, n=4):
        """n verificari cazute la 5 minute, ultima la `pana_la`; intoarce codul ultimei."""
        cod = None
        for i in range(n - 1, -1, -1):
            cod = self.ruleaza(*(["--activ"] if activ else []), acum=pana_la - 5 * i * MIN, trimitator=trimitator)
        return cod

    def stare_scrisa(self, cale=None):
        with open(cale or self.cale_stare, encoding="utf-8") as f: return json.load(f)


class TestConfig(BazaRulare):
    def test_refuzuri(self):
        rele = ['{"destinatar": "0700000001"}', '{"destinatar": "+40 700 000 001"}', '{"destinatar": ["+40700000001"]}',
                '{"destinatar": "+40700000001", "al_doilea": "+40700000002"}', '{}', '[]', 'nu e json', '{"destinatar": "+40700000001\\n"}',
                '{"destinatar": "+4070000000a"}', '{"destinatar": "+40700000001", "eticheta_ecran": " x"}', '{"destinatar": 40700000001}']
        t = TrimitatorFals()
        for r in rele:
            self.scrie_config(r)
            self.assertEqual(self.ruleaza("--activ", trimitator=t), al.COD_ARGUMENTE, r)
        os.remove(self.config)
        self.assertEqual(self.ruleaza("--activ", trimitator=t), al.COD_ARGUMENTE)
        self.assertEqual(t.apeluri, [])
        self.assertFalse(os.path.exists(self.cale_stare))

    def test_destinatarul_nu_vine_din_argumente(self):
        self.assertEqual(self.ruleaza("--destinatar", ALT_NUMAR, "--activ", trimitator=TrimitatorFals()), al.COD_ARGUMENTE)

    def test_config_valida(self):
        self.scrie_config({"destinatar": NUMAR, "eticheta_ecran": "Birou"})
        self.assertEqual(al.citeste_config(self.config), (NUMAR, "Birou"))

    def test_textul_doar_din_lista_fixa(self):
        t = TrimitatorFals()
        self.serie(t)
        self.assertEqual(t.apeluri, [(NUMAR, TEXT)])
        self.assertTrue(TEXT.isascii())
        self.assertNotIn("AI", TEXT.split())


class TestRulare(BazaRulare):
    def test_fara_activ_doar_spune(self):
        t = TrimitatorFals()
        self.assertEqual(self.serie(t, activ=False), 0)
        self.assertEqual(t.apeluri, [])
        self.assertFalse(os.path.exists(self.cale_stare))
        self.assertTrue(os.path.exists(self.cale_stare + ".proba.json"))
        self.assertTrue(any(o.get("ar_trimite") == "INTERNET_CAZUT" for o in self.iesire))
        self.assertFalse(any(NUMAR in json.dumps(o) for o in self.iesire))   # numarul mascat

    def test_trimite_o_data_apoi_plafon(self):
        t = TrimitatorFals()
        self.assertEqual(self.serie(t), 0)
        self.assertEqual(len(t.apeluri), 1)
        s = self.stare_scrisa()
        self.assertEqual([m["stare"] for m in s["sms"]], ["trimis"])
        for i in range(1, 12): self.ruleaza("--activ", acum=ZI + 5 * i * MIN, trimitator=t)
        self.assertEqual(len(t.apeluri), 1)
        self.assertEqual(self.iesire[0]["motiv"], "plafon_6_ore")

    def test_o_tinta_raspunde_internetul_merge(self):
        t = TrimitatorFals()
        sonda = lambda g, p: g == "9.9.9.9"
        for i in range(5, -1, -1): self.ruleaza("--activ", acum=ZI - 5 * i * MIN, trimitator=t, sonda=sonda)
        self.assertEqual(t.apeluri, [])
        self.assertEqual(self.iesire[0]["motiv"], "internet_ok")

    def test_trei_tinte_independente(self):
        self.assertEqual(len({g for g, _ in al.TINTE}), 3)
        vazute = []
        al.verifica_internet(lambda g, p: vazute.append((g, p)) or False)
        self.assertEqual(vazute, list(al.TINTE))

    def test_intentia_scrisa_inainte_de_trimitere(self):
        def verifica():
            s = self.stare_scrisa()
            self.assertEqual(s["sms"][-1]["stare"], "in_curs")
        t = TrimitatorFals(verifica=verifica)
        self.assertEqual(self.serie(t), 0)
        self.assertEqual(len(t.apeluri), 1)

    def test_necunoscut_nu_se_retrimite(self):
        t = TrimitatorFals(("necunoscut", "x"))
        self.assertEqual(self.serie(t), al.COD_NECUNOSCUT)
        t.rezultat = ("trimis", "ok")
        for i in range(1, 12 * 12): self.ruleaza("--activ", acum=ZI + 5 * i * MIN, trimitator=t)    # 12 ore, tot cazut
        self.assertEqual(len(t.apeluri), 1)

    def test_exceptie_la_trimitere_necunoscut(self):
        t = TrimitatorFals(RuntimeError("x"))
        self.assertEqual(self.serie(t), al.COD_NECUNOSCUT)
        self.assertEqual(self.stare_scrisa()["sms"][-1]["stare"], "necunoscut")

    def test_rulare_intrerupta_in_curs_devine_necunoscut(self):
        acum = ZI + 7 * ORA
        s = stare(acum, tuple(range(7 * 60 + 15, 4, -5)))                             # serie cazuta continua de 7 ore, pana acum 5 minute
        s["sms"].append({"cheie": "k", "ora": iso(ZI), "cod": "INTERNET_CAZUT", "stare": "in_curs", "motiv": "", "incident": None})
        with open(self.cale_stare, "w", encoding="utf-8") as f: json.dump(s, f)
        t = TrimitatorFals()
        self.assertEqual(self.ruleaza("--activ", acum=acum, trimitator=t), 0)
        self.assertEqual(self.iesire[0]["motiv"], "necunoscut_nu_se_retrimite")
        self.assertEqual(t.apeluri, [])
        self.assertEqual(self.stare_scrisa()["sms"][0]["stare"], "necunoscut")

    def test_esuat_sigur_cod_4_si_plafon(self):
        t = TrimitatorFals(("esuat", "ecran_blocat"))
        self.assertEqual(self.serie(t), al.COD_ESUAT)
        self.ruleaza("--activ", acum=ZI + 5 * MIN, trimitator=t)
        self.assertEqual(len(t.apeluri), 1)

    def test_noapte_fara_sms(self):
        t = TrimitatorFals()
        self.assertEqual(self.serie(t, pana_la=datetime.datetime(2026, 12, 23, 21, 0, tzinfo=UTC)), 0)   # 23:00 RO
        self.assertEqual(t.apeluri, [])
        self.assertEqual(self.iesire[0]["motiv"], "noapte")

    def test_stare_corupta(self):
        for rau in ("{", '{"versiune": 2, "verificari": [], "sms": []}', '{"versiune": 1, "verificari": [{"ora": "2026-12-23T10:00:00", "cazut": true}], "sms": []}',
                    '{"versiune": 1, "verificari": [], "sms": [{"cheie": "k", "ora": "2026-12-23T10:00:00+02:00", "cod": "LIBER", "stare": "trimis"}]}'):
            with open(self.cale_stare, "w", encoding="utf-8") as f: f.write(rau)
            t = TrimitatorFals()
            self.assertEqual(self.ruleaza("--activ", trimitator=t), al.COD_STARE, rau)
            self.assertEqual(t.apeluri, [])
            with open(self.cale_stare, encoding="utf-8") as f: self.assertEqual(f.read(), rau)

    def test_o_singura_instanta(self):
        t = TrimitatorFals()
        with tc.Lacat(self.cale_stare + ".lacat"):
            self.assertEqual(self.ruleaza("--activ", trimitator=t), al.COD_OCUPAT)
        self.assertFalse(os.path.exists(self.cale_stare))

    def test_proba_ecran_nu_trimite(self):
        t = TrimitatorFals()
        self.assertEqual(self.ruleaza("--proba-ecran", trimitator=t), 0)
        self.assertEqual(t.apeluri, [])
        self.assertEqual(self.ruleaza("--proba-ecran", "--activ", trimitator=t), 0)
        self.assertEqual(t.apeluri, [("pregateste", NUMAR, TEXT)])
        self.assertFalse(os.path.exists(self.cale_stare))


# ----------------------------------------------------------------------------------------------------------------------- trimiterea prin adb (fals)
P_MSG = "com.google.android.apps.messaging"
BUTON = {"class": "android.widget.ImageView", "content-desc": "Send SMS", "resource-id": f"{P_MSG}:id/send_message_button_icon",
         "enabled": "true", "bounds": "[900,1800][1000,1900]"}


def ecran(pachet, *noduri):
    x = "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=\"0\">"
    for n in ({"class": "android.widget.FrameLayout"},) + noduri:
        a = {"text": "", "resource-id": "", "content-desc": "", "enabled": "true", "bounds": "[0,0][1080,2400]", "package": pachet}
        a.update(n)
        x += "<node " + " ".join(f"{k}={quoteattr(v)}" for k, v in a.items()) + " />"
    return x + "</hierarchy>"


ACASA = ecran("com.android.launcher3", {"text": "Telefon"})
BLOCAT = ecran("com.android.systemui", {"resource-id": "com.android.systemui:id/keyguard_root_view"})


def compunere(titlu="+40 700 000 001", text=TEXT, buton=BUTON, extra=(), bule=0):
    return ecran(P_MSG, {"class": "android.widget.TextView", "text": titlu},
                 *([{"class": "android.widget.TextView", "text": TEXT}] * bule),
                 {"class": "android.widget.EditText", "text": text, "hint": "Text message"}, *([buton] if buton else []), *extra)


def dupa_trimitere(bule=1, extra=()):
    return ecran(P_MSG, {"class": "android.widget.TextView", "text": "+40 700 000 001"},
                 *([{"class": "android.widget.TextView", "text": TEXT}] * bule),
                 {"class": "android.widget.EditText", "text": "", "hint": "Text message"}, BUTON, *extra)


class TestTrimitereAdb(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.spec = os.path.join(self.tmp.name, "telefon.json")
        self.jurnal = os.path.join(self.tmp.name, "jurnal.jsonl")
        self._env = {k: os.environ.get(k) for k in ("ADB_FALS_TELEFON", "ADB_FALS_JURNAL")}
        os.environ["ADB_FALS_TELEFON"] = self.spec
        os.environ["ADB_FALS_JURNAL"] = self.jurnal

    def tearDown(self):
        for k, v in self._env.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v
        self.tmp.cleanup()

    def trimite(self, ecrane, putere="Awake", eticheta=None, stare_tel="device", am_rc=0):
        with open(self.spec, "w", encoding="utf-8") as f:
            json.dump({"stare": stare_tel, "fisiere": [], "putere": putere, "ecrane": ecrane, "am_rc": am_rc}, f)
        t = al.TrimitereAdb(tc.Adb(ADB_FALS, None, 20, verifica=al.verifica_sms), eticheta, dormi=lambda s: None)
        return t.trimite(NUMAR, TEXT)

    def apasari(self):
        with open(self.spec, encoding="utf-8") as f: return json.load(f).get("apasari", [])

    def apeluri(self):
        if not os.path.exists(self.jurnal): return []
        with open(self.jurnal, encoding="utf-8") as f: return [json.loads(l)["argv"] for l in f if l.strip()]

    def am_start(self):
        return [a for a in self.apeluri() if a[0] == "shell" and a[1].startswith("am start")]

    def test_drumul_bun(self):
        self.assertEqual(self.trimite([ACASA, compunere(), dupa_trimitere()]), ("trimis", "predat_aplicatiei_de_mesaje"))
        self.assertEqual(self.apasari(), [[950, 1850]])
        (am,) = self.am_start()
        self.assertEqual(shlex.split(am[1]), ["am", "start", "-a", "android.intent.action.SENDTO", "-d", f"smsto:{NUMAR}", "--es", "sms_body", TEXT])
        for a in self.apeluri():   # asteptare independenta: doar pasii alarmei
            self.assertIn(a[0], ("get-state", "shell", "exec-out"))
            if a[0] == "shell": self.assertIn(shlex.split(a[1])[0], ("dumpsys", "am", "input"))

    def test_bule_vechi_cu_acelasi_text(self):
        self.assertEqual(self.trimite([ACASA, compunere(bule=2), dupa_trimitere(bule=3)])[0], "trimis")
        self.assertEqual(self.trimite([ACASA, compunere(bule=2), dupa_trimitere(bule=2)]), ("necunoscut", "bula_noua_neconfirmata"))

    def test_esuari_sigure_fara_apasare(self):
        cazuri = [
            (dict(ecrane=[ACASA, compunere()], putere="Asleep"), "ecran_stins"),
            (dict(ecrane=[ACASA, compunere()], putere="Dozing"), "ecran_stins"),
            (dict(ecrane=[BLOCAT, compunere()]), "ecran_blocat"),
            (dict(ecrane=[ACASA, BLOCAT]), "ecran_blocat"),
            (dict(ecrane=[ACASA, ecran("android", {"text": "Open with"})]), "aplicatie_neasteptata"),
            (dict(ecrane=[ACASA, ecran("com.whatsapp", {"class": "android.widget.EditText", "text": TEXT})]), "aplicatie_neasteptata"),
            (dict(ecrane=[ACASA, compunere(text=TEXT + " ciorna veche")]), "text_diferit_in_compunere"),
            (dict(ecrane=[ACASA, compunere(titlu="+40 700 000 002")]), "alt_numar_pe_ecran"),
            (dict(ecrane=[ACASA, compunere(titlu="Cineva")]), "destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, compunere(extra=[{"class": "android.widget.TextView", "text": "0700 000 002"}])]), "alt_numar_pe_ecran"),
            (dict(ecrane=[ACASA, compunere(buton=None)]), "buton_trimite_neunic"),
            (dict(ecrane=[ACASA, compunere(extra=[dict(BUTON, bounds="[0,0][10,10]")])]), "buton_trimite_neunic"),
            (dict(ecrane=[ACASA, compunere(buton=dict(BUTON, enabled="false"))]), "buton_trimite_inactiv"),
            (dict(ecrane=[ACASA, compunere(buton=dict(BUTON, bounds="[900,1800][900,1900]"))]), "buton_fara_limite"),
            (dict(ecrane=[ACASA]), "inainte_de_apasare: EcranIlizibil"),
            (dict(ecrane=[ACASA, "<?xml version='1.0'?><!DOCTYPE x [<!ENTITY a 'b'>]><hierarchy><node package=\"x\"/></hierarchy>"]),
             "inainte_de_apasare: EcranIlizibil"),
            (dict(ecrane=[ACASA, compunere()], stare_tel="unauthorized"), "telefon_absent"),
            (dict(ecrane=[ACASA, compunere()], am_rc=1), "intent_esuat"),
        ]
        for kw, motiv in cazuri:
            if os.path.exists(self.jurnal): os.remove(self.jurnal)
            self.assertEqual(self.trimite(**kw), ("esuat", motiv), motiv)
            self.assertEqual(self.apasari(), [], motiv)
            self.assertFalse([a for a in self.apeluri() if a[0] == "shell" and a[1].startswith("input")], motiv)

    def test_blocat_inainte_nu_deschide_nimic(self):
        self.trimite([BLOCAT, compunere()])
        self.assertEqual(self.am_start(), [])
        self.trimite([ACASA, compunere()], putere="Asleep")
        self.assertEqual(self.am_start(), [])

    def test_eticheta_de_contact(self):
        self.assertEqual(self.trimite([ACASA, compunere(titlu="Birou"), dupa_trimitere()], eticheta="Birou")[0], "trimis")
        self.assertEqual(self.trimite([ACASA, compunere(titlu="Birou 2"), dupa_trimitere()], eticheta="Birou"), ("esuat", "destinatar_neconfirmat"))

    def test_dupa_apasare_neclar_necunoscut(self):
        cazuri = [
            ([ACASA, compunere(), compunere()], "textul_a_ramas_in_compunere"),
            ([ACASA, compunere()], "dupa_apasare: EcranIlizibil"),
            ([ACASA, compunere(), dupa_trimitere(extra=[{"class": "android.widget.TextView", "text": "Not sent. Tap to retry."}])], "semn_de_esec_pe_ecran"),
            ([ACASA, compunere(), ACASA], "ecran_schimbat_dupa_apasare"),
            ([ACASA, compunere(), dupa_trimitere(bule=0)], "bula_noua_neconfirmata"),
        ]
        for ecrane, motiv in cazuri:
            self.assertEqual(self.trimite(ecrane), ("necunoscut", motiv), motiv)

    def test_poarta_alarmei(self):
        bune = [["get-state"], ["shell", "dumpsys power"], ["exec-out", "uiautomator dump /dev/tty"], ["shell", "input tap 950 1850"],
                ["shell", f"am start -a android.intent.action.SENDTO -d 'smsto:{NUMAR}' --es sms_body {tc.citeaza_sh(TEXT)}"]]
        rele = [["shell", "rm -rf /sdcard"], ["shell", "pm uninstall com.whatsapp"], ["shell", "input text salut"], ["shell", "input keyevent 66"],
                ["shell", "input tap 1 1; rm x"], ["shell", f"am start -a android.intent.action.SENDTO -d 'smsto:{NUMAR}' --es sms_body 'text liber'"],
                ["shell", f"am start -a android.intent.action.SENDTO -d 'smsto:{NUMAR}' --es sms_body {tc.citeaza_sh(TEXT)}; rm x"],
                ["shell", f"am start -a android.intent.action.VIEW -d 'smsto:{NUMAR}' --es sms_body {tc.citeaza_sh(TEXT)}"],
                ["shell", f"am start -a android.intent.action.SENDTO -d 'smsto:0700000001' --es sms_body {tc.citeaza_sh(TEXT)}"],
                ["shell", "am broadcast -a x"], ["push", "a", "b"], ["pull", "/sdcard/a", "b"], ["shell", "dumpsys power; reboot"], ["reboot"], []]
        for a in bune: al.verifica_sms(a)
        for a in rele:
            with self.assertRaises(tc.AdbRefuzat, msg=repr(a)): al.verifica_sms(a)


class TestCapAlCap(BazaRulare):
    """ruleaza() --activ cu adb-ul fals: configurare -> 4 verificari -> trimitere -> stare."""
    def test_cap_la_cap(self):
        spec = os.path.join(self.dir, "telefon.json")
        with open(spec, "w", encoding="utf-8") as f:
            json.dump({"stare": "device", "fisiere": [], "putere": "Awake", "ecrane": [ACASA, compunere(), dupa_trimitere()]}, f)
        vechi = os.environ.get("ADB_FALS_TELEFON")
        os.environ["ADB_FALS_TELEFON"] = spec
        try:
            al_dormi = al.time.sleep
            al.time.sleep = lambda s: None
            try:
                cod = None
                for i in range(3, -1, -1):
                    cod = self.ruleaza("--activ", "--adb", ADB_FALS, acum=ZI - 5 * i * MIN)
            finally:
                al.time.sleep = al_dormi
        finally:
            if vechi is None: os.environ.pop("ADB_FALS_TELEFON", None)
            else: os.environ["ADB_FALS_TELEFON"] = vechi
        self.assertEqual(cod, 0)
        self.assertEqual([m["stare"] for m in self.stare_scrisa()["sms"]], ["trimis"])
        with open(spec, encoding="utf-8") as f: self.assertEqual(json.load(f)["apasari"], [[950, 1850]])


if __name__ == "__main__":
    unittest.main()
