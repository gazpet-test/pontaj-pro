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


def stare(acum, cazute_min=(), ok_min=(), sms=(), anuntat=None):
    """verificari la acum - m minute; sms = [(moment, stare)]. Incidentul e calculat aici, independent de cod: deschis la prima verificare cazuta dupa
    ultima reusita (pauzele NU il inchid); anuntat = starea incercarii care l-a anuntat (sau None)."""
    v = [(acum - m * MIN, True) for m in cazute_min] + [(acum - m * MIN, False) for m in ok_min]
    v.sort(key=lambda x: x[0])
    inc = None
    for o, c in v:
        if not c: inc = None
        elif inc is None: inc = {"inceput": iso(o), "anuntat": None}
    if inc is not None and anuntat: inc["anuntat"] = {"cheie": "k0", "stare": anuntat}
    return {"versiune": 2, "verificari": [{"ora": iso(o), "cazut": c, "tinte": [not c] * 3} for o, c in v],
            "sms": [{"cheie": f"k{i}", "ora": iso(o), "cod": "INTERNET_CAZUT", "stare": st, "motiv": "", "incident": None} for i, (o, st) in enumerate(sms)],
            "incident": inc}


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
        s = stare(acum, cazute, sms=[(ZI, "necunoscut")], anuntat="necunoscut")
        self.assertEqual(self.d(s, acum), (False, "necunoscut_nu_se_retrimite"))
        s = stare(acum, PATRU, ok_min=(30,), sms=[(ZI, "necunoscut")])                  # internetul a revenit intre timp: incident nou
        self.assertEqual(self.d(s, acum), (True, "internet_cazut"))

    def test_incident_anuntat_blocheaza_si_peste_pauze(self):
        # P1 r1: o pauza a planificatorului (> 7 min) rupe SERIA, dar nu incidentul; dupa 7 ore seria e iar completa, plafonul de 6 ore a trecut
        acum = ZI + 7 * ORA
        cazute = tuple(range(7 * 60 + 15, 300, -5)) + tuple(range(240, -1, -5))       # gaura de 60 de minute la mijloc, internetul tot cazut
        for st, motiv in (("necunoscut", "necunoscut_nu_se_retrimite"), ("in_curs", "necunoscut_nu_se_retrimite"),
                          ("trimis", "incident_deja_anuntat"), ("simulat", "incident_deja_anuntat")):
            s = stare(acum, cazute, sms=[(ZI, st)], anuntat=st)
            self.assertEqual(self.d(s, acum), (False, motiv), st)
        self.assertEqual(self.d(stare(acum, cazute, sms=[(ZI, "esuat")]), acum), (True, "internet_cazut"))   # esuat sigur: incidentul nu e anuntat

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
        self.assertEqual(self.iesire[0]["motiv"], "incident_deja_anuntat")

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
            self.assertEqual(s["incident"]["anuntat"], {"cheie": s["sms"][-1]["cheie"], "stare": "in_curs"})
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
        s["incident"]["anuntat"] = {"cheie": "k", "stare": "in_curs"}                  # asa scrie codul intentia (o singura scriere atomica)
        with open(self.cale_stare, "w", encoding="utf-8") as f: json.dump(s, f)
        t = TrimitatorFals()
        self.assertEqual(self.ruleaza("--activ", acum=acum, trimitator=t), 0)
        self.assertEqual(self.iesire[0]["motiv"], "necunoscut_nu_se_retrimite")
        self.assertEqual(t.apeluri, [])
        self.assertEqual(self.stare_scrisa()["sms"][0]["stare"], "necunoscut")
        self.assertEqual(self.stare_scrisa()["incident"]["anuntat"], {"cheie": "k", "stare": "necunoscut"})

    # ---- P1 r1: un singur SMS pe incident; incidentul se inchide DOAR cand internetul revine dovedit
    def test_pauza_planificator_dupa_necunoscut_fara_al_doilea_sms(self):
        t = TrimitatorFals(("necunoscut", "x"))
        self.assertEqual(self.serie(t), al.COD_NECUNOSCUT)                            # SMS la ZI, rezultat necunoscut
        t.rezultat = ("trimis", "ok")
        momente = [ZI + 30 * MIN] + [ZI + 60 * MIN + 5 * i * MIN for i in range(0, 12 * 7)]   # pauza de 30 min, apoi la 5 min inca 7 ore, tot cazut
        for m in momente: self.ruleaza("--activ", acum=m, trimitator=t)
        self.assertEqual(len(t.apeluri), 1)
        self.assertEqual(self.iesire[0]["motiv"], "necunoscut_nu_se_retrimite")
        self.assertEqual(self.stare_scrisa()["incident"]["anuntat"]["stare"], "necunoscut")

    def test_trimis_un_sms_pe_incident_apoi_incident_nou_dupa_revenire(self):
        t = TrimitatorFals()
        self.assertEqual(self.serie(t), 0)
        momente = [ZI + 20 * MIN, ZI + 2 * ORA] + [ZI + 2 * ORA + 5 * i * MIN for i in range(1, 12 * 6)]   # pauze, apoi 6 ore la 5 minute, tot cazut
        for m in momente: self.ruleaza("--activ", acum=m, trimitator=t)
        self.assertEqual(len(t.apeluri), 1)
        self.assertEqual(self.iesire[0]["motiv"], "incident_deja_anuntat")
        self.assertEqual(self.ruleaza("--activ", acum=ZI + 8 * ORA + 5 * MIN, cazut=False, trimitator=t), 0)   # internetul revine: incident inchis
        self.assertIsNone(self.stare_scrisa()["incident"])
        self.assertEqual(self.iesire[0]["incident"], "inchis")
        self.serie(t, pana_la=ZI + 8 * ORA + 30 * MIN)                                # incident nou, aceleasi porti
        self.assertEqual(len(t.apeluri), 2)

    def test_curatarea_nu_sterge_incidentul_deschis(self):
        t = TrimitatorFals(("necunoscut", "x"))
        self.serie(t)
        t.rezultat = ("trimis", "ok")
        for h in range(2, 10 * 24, 2): self.ruleaza("--activ", acum=ZI + h * ORA, trimitator=t)   # 10 zile cazut, verificari la 2 ore
        self.serie(t, pana_la=ZI + 10 * 24 * ORA + 30 * MIN)                          # ziua, serie completa, plafoane trecute
        self.assertEqual(len(t.apeluri), 1)
        s = self.stare_scrisa()
        self.assertIsNotNone(s["incident"])
        self.assertEqual(s["incident"]["anuntat"]["stare"], "necunoscut")
        self.assertEqual(s["incident"]["inceput"], iso(ZI - 15 * MIN))
        self.assertEqual([m["cheie"] for m in s["sms"]], [s["incident"]["anuntat"]["cheie"]])   # randul anuntului ramas, desi are 10 zile

    def test_esuat_sigur_nu_anunta_incidentul(self):
        t = TrimitatorFals(("esuat", "ecran_blocat"))
        self.assertEqual(self.serie(t), al.COD_ESUAT)
        self.assertIsNone(self.stare_scrisa()["incident"]["anuntat"])
        t.rezultat = ("trimis", "ok")
        for i in range(1, 12 * 7): self.ruleaza("--activ", acum=ZI + 5 * i * MIN, trimitator=t)
        self.assertEqual(len(t.apeluri), 2)                                           # reincercat dupa plafonul de 6 ore, o singura data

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
        v_cazut = '{"ora": "2026-12-23T10:00:00+02:00", "cazut": true}'
        for rau in ("{", '{"versiune": 1, "verificari": [], "sms": []}', '{"versiune": 3, "verificari": [], "sms": [], "incident": null}',
                    '{"versiune": 2, "verificari": [], "sms": []}',
                    '{"versiune": 2, "verificari": [{"ora": "2026-12-23T10:00:00", "cazut": true}], "sms": [], "incident": null}',
                    '{"versiune": 2, "verificari": [], "sms": [{"cheie": "k", "ora": "2026-12-23T10:00:00+02:00", "cod": "LIBER", "stare": "trimis"}], "incident": null}',
                    # incidentul nepotrivit cu ultima verificare / cu forma gresita
                    '{"versiune": 2, "verificari": [' + v_cazut + '], "sms": [], "incident": null}',
                    '{"versiune": 2, "verificari": [{"ora": "2026-12-23T10:00:00+02:00", "cazut": false}], "sms": [], '
                    '"incident": {"inceput": "2026-12-23T10:00:00+02:00", "anuntat": null}}',
                    '{"versiune": 2, "verificari": [' + v_cazut + '], "sms": [], "incident": {"inceput": "2026-12-23T10:00:00+02:00", '
                    '"anuntat": {"cheie": "k", "stare": "esuat"}}}',
                    '{"versiune": 2, "verificari": [' + v_cazut + '], "sms": [], "incident": {"inceput": "2026-12-23T10:00:00", "anuntat": null}}'):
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
P_MSG = al.P_GM


def ecran(pachet, *noduri):
    """Ecran plat (alte aplicatii, ecranul de blocare): noduri frate sub un FrameLayout."""
    x = "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=\"0\">"
    for n in ({"class": "android.widget.FrameLayout"},) + noduri:
        a = {"text": "", "resource-id": "", "content-desc": "", "enabled": "true", "bounds": "[0,0][1080,2400]", "package": pachet}
        a.update(n)
        x += "<node " + " ".join(f"{k}={quoteattr(v)}" for k, v in a.items()) + " />"
    return x + "</hierarchy>"


ACASA = ecran("com.android.launcher3", {"text": "Telefon"})
BLOCAT = ecran("com.android.systemui", {"resource-id": "com.android.systemui:id/keyguard_root_view"})


# ---- arborele REAL masurat pe telefon (Google Messages, 1080x2340; r4), cu nume FICTIV
NUME = "Ana Fictiv"
NUMAR_AFISAT = "+40 700 000 001"
SEND = "[912,2046][1059,2193]"
TAP = [985, 2119]
DESC_TRIMITE = "Trimite SMS"
DESC_VOCAL = "Afișează ecranul pentru înregistrarea unui mesaj vocal"
BUTOANE = ("Înapoi", "Apelează", "Video", "Mai mult")


def N(rid="", cls="android.view.View", text="", desc="", bounds="[0,0][1080,2340]", enabled="true", copii=()):
    """Un nod uiautomator cu copiii lui (arbore, nu lista plata)."""
    return ({"resource-id": rid, "class": cls, "text": text, "content-desc": desc, "bounds": bounds, "enabled": enabled}, tuple(copii))


def arbore(pachet, rad, prefix=""):
    def scrie(n):
        atr, copii = n
        a = {"index": "0", "package": pachet, "clickable": "false"}
        a.update(atr)
        if a["resource-id"]: a["resource-id"] = prefix + a["resource-id"]
        s = "<node " + " ".join(f"{k}={quoteattr(v)}" for k, v in a.items())
        return s + (">" + "".join(scrie(c) for c in copii) + "</node>" if copii else " />")
    return "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=\"0\">" + scrie(rad) + "</hierarchy>"


def gm(nume=NUME, text=TEXT, buton_desc=DESC_TRIMITE, bule=0, butoane=BUTOANE, nume_noduri=None, titlu_extra=(), antet_extra=(), lista_extra=(),
       jos_extra=(), buton=True, buton_copii=(), fara_ecran=False, fara_antet=False, antet_afara=False, rid_titlu="top_app_bar_title_row",
       monograma_desc="", bara_desc="", in_lista=(), pachet=P_MSG, prefix=""):
    """ConversationScreenUi > [message_list > mesaje, top_app_bar > (Inapoi, title_row > (monograma, NUME), Apeleaza, Video, Mai mult),
    compose_message_text, Compose:Draft:Send]. Parametrii strica pe rand cate o bucata."""
    bara = [N(cls="android.widget.Button", desc=butoane[0], bounds="[13,123][139,249]")] if butoane else []
    bara.append(N(rid_titlu, bounds="[159,122][447,248]", copii=[
        N("monogram_test_tag", desc=monograma_desc, bounds="[159,133][264,238]", copii=[N("GlideMonogram", bounds="[159,133][264,238]")]),
        *(nume_noduri if nume_noduri is not None else [N(cls="android.widget.TextView", text=nume, bounds="[296,154][447,217]")]),
        *titlu_extra]))
    for i, d in enumerate(butoane[1:]):
        bara.append(N(cls="android.widget.Button", desc=d, bounds=f"[{700 + 125 * i},123][{820 + 125 * i},249]"))
    bara = N("" if fara_antet else "top_app_bar", desc=bara_desc, bounds="[0,0][1080,269]", copii=[*bara, *antet_extra])
    lista = N("message_list", bounds="[0,101][1080,2340]", copii=[
        N("message_text", cls="android.widget.TextView", text="Mesajele sunt criptate", bounds="[100,300][980,360]"),
        *[N("message_text", cls="android.widget.TextView", text=TEXT, bounds=f"[100,{400 + 100 * i}][980,{480 + 100 * i}]") for i in range(bule)],
        *lista_extra])
    jos = [N("compose_message_text", cls="android.widget.EditText", text=text, bounds="[150,2060][900,2180]")]
    if buton: jos.append(N("Compose:Draft:Send", cls="android.widget.Button", desc=buton_desc, bounds=SEND, copii=buton_copii))
    mutate = [n for i, n in enumerate(jos) if ("compunere", "buton")[i] in in_lista]           # compunerea / butonul mutate in lista de mesaje
    jos = [n for n in jos if not any(n is m for m in mutate)]
    lista = (lista[0], lista[1] + tuple(mutate))
    in_ecran = [lista, *([] if antet_afara else [bara]), *jos, *jos_extra]
    ecr = N("" if fara_ecran else "ConversationScreenUi", copii=in_ecran)
    return arbore(pachet, N(cls="android.widget.FrameLayout", copii=[ecr, *([bara] if antet_afara else [])]), prefix)


def dupa(bule=1, **kw):
    """Dupa apasare: caseta goala (aplicatia arata „Mesaj text”), butonul devine cel de mesaj vocal, o bula noua."""
    return gm(text="Mesaj text", buton_desc=DESC_VOCAL, bule=bule, **kw)


def txt(text="", desc="", bounds="[500,140][700,220]", rid="", cls="android.widget.TextView"):
    return N(rid, cls=cls, text=text, desc=desc, bounds=bounds)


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

    def trimite(self, ecrane, putere="Awake", eticheta=NUME, stare_tel="device", am_rc=0):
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

    def bun(self, ecrane, **kw):
        if os.path.exists(self.jurnal): os.remove(self.jurnal)
        self.assertEqual(self.trimite(ecrane, **kw), ("trimis", "predat_aplicatiei_de_mesaje"))
        self.assertEqual(self.apasari()[-1], TAP)

    def test_drumul_bun_arborele_real(self):
        self.bun([ACASA, gm(), gm(), dupa()])
        self.assertEqual(len([a for a in self.apeluri() if a[0] == "exec-out"]), 4)   # inainte, compunere, REVERIFICARE, dupa apasare
        self.assertEqual(self.apasari(), [TAP])
        (am,) = self.am_start()
        self.assertEqual(shlex.split(am[1]), ["am", "start", "-a", "android.intent.action.SENDTO", "-d", f"smsto:{NUMAR}", "--es", "sms_body", TEXT])
        for a in self.apeluri():   # asteptare independenta: doar pasii alarmei
            self.assertIn(a[0], ("get-state", "shell", "exec-out"))
            if a[0] == "shell": self.assertIn(shlex.split(a[1])[0], ("dumpsys", "am", "input"))

    def test_variante_acceptate(self):
        N0 = dict(nume=NUMAR_AFISAT)
        self.bun([ACASA, gm(**N0), gm(**N0), dupa(**N0)], eticheta=None)                 # necontact: numarul normalizat
        self.bun([ACASA, gm(**N0), gm(**N0), dupa(**N0)])                                # eticheta data, aplicatia arata totusi numarul
        P = dict(prefix=P_MSG + ":id/")
        self.bun([ACASA, gm(**P), gm(**P), dupa(**P)])                                   # id-uri cu prefixul pachetului
        D = dict(butoane=("Inapoi", "APELEAZA", "Video", "Mai  mult"), nume="ANA  fictiv")
        self.bun([ACASA, gm(**D), gm(**D), dupa(**D)])                                   # diacritice / majuscule / spatii: dupa normalizare
        S = dict(nume="Ștefan Țăran")                                                    # virgula dedesubt pe ecran, sedila in configurare
        self.bun([ACASA, gm(**S), gm(**S), dupa(**S)], eticheta="Ştefan Ţăran")
        F = dict(butoane=())
        self.bun([ACASA, gm(**F), gm(**F), dupa(**F)])                                   # butoanele antetului nu sunt obligatorii
        self.bun([ACASA, gm(bule=2), gm(bule=2), dupa(bule=3)])                          # bule vechi cu acelasi text

    def test_normalizare(self):
        self.assertEqual(al.norm_txt("  Afişează   ECRANUL "), "afiseaza ecranul")
        self.assertEqual(al.norm_txt("Înapoi"), al.norm_txt("Inapoi"))
        self.assertEqual(al.norm_txt("Ș ș Ş ş Ț ț Ţ ţ Ă â Î"), "s s s s t t t t a a i")

    def esueaza(self, cazuri):
        for kw, motiv in cazuri:
            if os.path.exists(self.jurnal): os.remove(self.jurnal)
            self.assertEqual(self.trimite(**kw), ("esuat", motiv), motiv)
            self.assertEqual(self.apasari(), [], motiv)
            self.assertFalse([a for a in self.apeluri() if a[0] == "shell" and a[1].startswith("input")], motiv)

    def test_esuari_generale(self):
        self.esueaza([
            (dict(ecrane=[ACASA, gm()], putere="Asleep"), "ecran_stins"),
            (dict(ecrane=[ACASA, gm()], putere="Dozing"), "ecran_stins"),
            (dict(ecrane=[BLOCAT, gm()]), "ecran_blocat"),
            (dict(ecrane=[ACASA, BLOCAT]), "ecran_blocat"),
            (dict(ecrane=[ACASA, ecran("android", {"text": "Open with"})]), "aplicatie_neasteptata"),
            (dict(ecrane=[ACASA, gm(pachet="com.samsung.android.messaging")]), "aplicatie_neasteptata"),   # structura nemasurata
            (dict(ecrane=[ACASA, ecran("com.whatsapp", {"class": "android.widget.EditText", "text": TEXT})]), "aplicatie_neasteptata"),
            (dict(ecrane=[ACASA]), "inainte_de_apasare: EcranIlizibil"),
            (dict(ecrane=[ACASA, "<?xml version='1.0'?><!DOCTYPE x [<!ENTITY a 'b'>]><hierarchy><node package=\"x\"/></hierarchy>"]),
             "inainte_de_apasare: EcranIlizibil"),
            (dict(ecrane=[ACASA, gm()], stare_tel="unauthorized"), "telefon_absent"),
            (dict(ecrane=[ACASA, gm()], am_rc=1), "intent_esuat"),
            (dict(ecrane=[ACASA, gm(lista_extra=[txt("0700 000 002", bounds="[100,600][900,660]")])]), "alt_numar_pe_ecran"),
            (dict(ecrane=[ACASA, gm(nume="+40 700 000 002")], eticheta=None), "alt_numar_pe_ecran"),
        ])

    def test_esuari_antet(self):
        self.esueaza([
            # containerele
            (dict(ecrane=[ACASA, gm(fara_ecran=True)]), "ecran_neconversatie"),                          # lipsa ConversationScreenUi
            (dict(ecrane=[ACASA, gm(fara_antet=True)]), "antet_lipsa"),                                  # lipsa top_app_bar
            (dict(ecrane=[ACASA, gm(antet_afara=True)]), "antet_lipsa"),                                 # top_app_bar in afara ConversationScreenUi
            (dict(ecrane=[ACASA, gm(rid_titlu="")]), "antet_nod_necunoscut"),                            # fara top_app_bar_title_row
            # numele din titlu
            (dict(ecrane=[ACASA, gm(nume="Ion Fictiv")]), "destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, gm()], eticheta=None), "destinatar_neconfirmat"),                       # nume fara eticheta in configurare
            (dict(ecrane=[ACASA, gm(nume="Ana Fictiv 2")]), "destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, gm(nume="Ana Fictiv, Ion Fictiv")]), "mai_multi_destinatari"),          # titlu cu al doilea destinatar
            (dict(ecrane=[ACASA, gm(nume="Ana Fictiv și Ion Fictiv")]), "mai_multi_destinatari"),
            (dict(ecrane=[ACASA, gm(nume="+40 700 000 001, +40 700 000 001")], eticheta=None), "mai_multi_destinatari"),
            (dict(ecrane=[ACASA, gm(nume_noduri=[txt(NUME, bounds="[296,154][447,217]"), txt("Ion Fictiv", bounds="[296,217][447,247]")])]),
             "mai_multi_destinatari"),                                                                    # doua nume in titlu
            (dict(ecrane=[ACASA, gm(nume_noduri=[txt(NUME, bounds="[296,154][447,217]"), txt(NUME, bounds="[296,217][447,247]")])]),
             "mai_multi_destinatari"),                                                                    # acelasi nume de doua ori
            (dict(ecrane=[ACASA, gm(nume_noduri=[])]), "destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, gm(nume_noduri=[txt(NUME, bounds="[296,1500][447,1560]")])]), "antet_in_afara_zonei"),
            (dict(ecrane=[ACASA, gm(nume_noduri=[txt(NUME, bounds="")])]), "antet_in_afara_zonei"),
            # orice text / descriere / id in plus in top_app_bar
            (dict(ecrane=[ACASA, gm(antet_extra=[txt("si inca 1")])]), "antet_nod_necunoscut"),
            (dict(ecrane=[ACASA, gm(antet_extra=[txt(NUME)])]), "antet_nod_necunoscut"),                 # al doilea nume, in antet dar in afara titlului
            (dict(ecrane=[ACASA, gm(titlu_extra=[txt("Ion Fictiv", rid="conversation_subtitle")])]), "antet_nod_necunoscut"),
            (dict(ecrane=[ACASA, gm(antet_extra=[N("subtitle", bounds="[500,140][700,220]")])]), "antet_nod_necunoscut"),   # id necunoscut, fara text
            (dict(ecrane=[ACASA, gm(antet_extra=[txt(desc="Adaugă persoane", cls="android.widget.Button")])]), "antet_nod_necunoscut"),
            (dict(ecrane=[ACASA, gm(antet_extra=[txt(desc="Video", cls="android.widget.Button")])]), "antet_nod_necunoscut"),   # buton dublat
            (dict(ecrane=[ACASA, gm(butoane=BUTOANE[:3], titlu_extra=[txt(desc="Mai mult", cls="android.widget.Button")])]),
             "antet_nod_necunoscut"),                                                                     # buton (din lista) in randul de titlu
            (dict(ecrane=[ACASA, gm(nume_noduri=[], antet_extra=[txt(NUME)])]), "antet_nod_necunoscut"),   # numele bun, dar in afara randului de titlu
            (dict(ecrane=[ACASA, gm(monograma_desc="Ion Fictiv")]), "antet_nod_necunoscut"),
            (dict(ecrane=[ACASA, gm(bara_desc=NUME + ", Ion Fictiv")]), "antet_nod_necunoscut"),           # descrierea containerului numeste doi oameni
            (dict(ecrane=[ACASA, gm(butoane=("Înapoi", "Apelează", "Mai mult"))]), "antet_nod_necunoscut"),   # lipseste un buton (Video)
            (dict(ecrane=[ACASA, gm(nume_noduri=[N(cls="android.widget.TextView", text=NUME, desc="Ion Fictiv", bounds="[296,154][447,217]")])]),
             "antet_nod_necunoscut"),                                                                     # descrierea numelui arata alt om
            (dict(ecrane=[ACASA, gm(nume_noduri=[txt(NUME, rid="conversation_title", bounds="[296,154][447,217]")])]), "antet_nod_necunoscut"),
            # pozitia nu ajunge: text in afara top_app_bar dar peste el (nu in lista de mesaje)
            (dict(ecrane=[ACASA, gm(jos_extra=[txt("Ion Fictiv", bounds="[500,140][700,220]")])]), "antet_nod_necunoscut"),
            # campuri de destinatari oriunde: chip, „Catre”, ecranul „conversatie noua”, grup
            (dict(ecrane=[ACASA, gm(jos_extra=[txt("Ion Fictiv", rid="recipient_chip", bounds="[0,1900][500,1950]")])]), "camp_destinatari"),
            (dict(ecrane=[ACASA, gm(jos_extra=[N("contact_chip_2", bounds="[0,1900][500,1950]")])]), "camp_destinatari"),
            (dict(ecrane=[ACASA, gm(jos_extra=[txt(desc="Către:", bounds="[0,1900][500,1950]", cls="android.widget.EditText")])]), "camp_destinatari"),
            (dict(ecrane=[ACASA, gm(jos_extra=[txt("Conversație nouă", bounds="[0,1900][500,1950]")])]), "camp_destinatari"),
            (dict(ecrane=[ACASA, arbore(P_MSG, N(cls="android.widget.FrameLayout", copii=[N("NewConversationScreen", copii=[
                txt("Conversație nouă", bounds="[159,122][600,248]"), txt(desc="Către", bounds="[0,300][1080,400]", cls="android.widget.EditText"),
                N("compose_message_text", cls="android.widget.EditText", text=TEXT, bounds="[150,2060][900,2180]"),
                N("Compose:Draft:Send", cls="android.widget.Button", desc=DESC_TRIMITE, bounds=SEND)])]))]), "ecran_neconversatie"),
            (dict(ecrane=[ACASA, gm(jos_extra=[N("group_avatar", bounds="[0,1900][100,1950]")])]), "conversatie_de_grup"),
            (dict(ecrane=[ACASA, gm(antet_extra=[txt("3", rid="participant_count")])]), "conversatie_de_grup"),
            # lista de mesaje nu dovedeste nimic
            (dict(ecrane=[ACASA, gm(nume="Ion Fictiv", lista_extra=[txt(NUMAR_AFISAT, bounds="[100,600][900,660]")])], eticheta=None),
             "destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, gm(nume="Ion Fictiv", lista_extra=[txt(NUME, bounds="[100,600][900,660]")])]), "destinatar_neconfirmat"),
        ])

    def test_esuari_compunere_si_buton(self):
        self.esueaza([
            (dict(ecrane=[ACASA, gm(text=TEXT + " ciorna veche")]), "text_diferit_in_compunere"),
            (dict(ecrane=[ACASA, gm(text="Mesaj text")]), "text_diferit_in_compunere"),
            (dict(ecrane=[ACASA, gm(text="")]), "text_diferit_in_compunere"),
            (dict(ecrane=[ACASA, gm(jos_extra=[N("compose_message_text", text=TEXT, bounds="[150,1900][900,2000]")])]),
             "compunere_neunica"),
            (dict(ecrane=[ACASA, gm(jos_extra=[N(cls="android.widget.EditText", bounds="[0,1900][500,1950]")])]), "alt_camp_de_text"),
            (dict(ecrane=[ACASA, gm(buton_desc=DESC_VOCAL)]), "buton_mesaj_vocal"),                      # buton vocal
            (dict(ecrane=[ACASA, gm(buton_desc="Record voice message")]), "buton_mesaj_vocal"),
            (dict(ecrane=[ACASA, gm(buton_desc="", buton_copii=[N(cls="android.widget.ImageView", desc="Afişează ecranul pentru înregistrarea unui mesaj vocal",
                                                                    bounds=SEND)])]), "buton_mesaj_vocal"),   # descrierea pe copil, cu sedila
            (dict(ecrane=[ACASA, gm(in_lista=("compunere",))]), "compunere_in_afara_zonei"),              # containerul conteaza, nu pozitia
            (dict(ecrane=[ACASA, gm(in_lista=("buton",))]), "buton_in_afara_zonei"),
            (dict(ecrane=[ACASA, gm(buton=False)]), "buton_trimite_neunic"),
            (dict(ecrane=[ACASA, gm(jos_extra=[N("Compose:Draft:Send", cls="android.widget.Button", desc=DESC_TRIMITE, bounds="[0,2046][100,2193]")])]),
             "buton_trimite_neunic"),
            (dict(ecrane=[ACASA, gm(antet_extra=[N("Compose:Draft:Send", cls="android.widget.Button", bounds="[900,123][1000,249]")], buton=False)]),
             "antet_nod_necunoscut"),                                                                     # „trimite” mutat in antet
            # reverificarea integrala imediat inainte de apasare
            (dict(ecrane=[ACASA, gm()]), "inainte_de_apasare: EcranIlizibil"),
            (dict(ecrane=[ACASA, gm(), gm(nume="Ion Fictiv")]), "reverificare: destinatar_neconfirmat"),
            (dict(ecrane=[ACASA, gm(), gm(antet_extra=[txt("Ion Fictiv")])]), "reverificare: antet_nod_necunoscut"),
            (dict(ecrane=[ACASA, gm(), gm(buton_desc=DESC_VOCAL)]), "reverificare: buton_mesaj_vocal"),
            (dict(ecrane=[ACASA, gm(), gm(text=TEXT + " x")]), "reverificare: text_diferit_in_compunere"),
            (dict(ecrane=[ACASA, gm(), ACASA]), "reverificare: aplicatie_neasteptata"),
            (dict(ecrane=[ACASA, gm(), BLOCAT]), "reverificare: ecran_blocat"),
            (dict(ecrane=[ACASA, gm(), gm(bule=1)]), "ecran_schimbat_inainte_de_apasare"),
            (dict(ecrane=[ACASA, gm(nume=NUMAR_AFISAT), gm()]), "ecran_schimbat_inainte_de_apasare"),        # alt antet (numar -> nume)
        ])

    def test_blocat_inainte_nu_deschide_nimic(self):
        self.trimite([BLOCAT, gm()])
        self.assertEqual(self.am_start(), [])
        self.trimite([ACASA, gm()], putere="Asleep")
        self.assertEqual(self.am_start(), [])

    def test_dupa_apasare_neclar_necunoscut(self):
        C = gm()
        cazuri = [
            ([ACASA, C, C, C], "textul_a_ramas_in_compunere"),
            ([ACASA, C, C], "dupa_apasare: EcranIlizibil"),
            ([ACASA, C, C, dupa(lista_extra=[txt("Netrimis. Atingeți pentru a reîncerca.", bounds="[100,900][900,960]")])], "semn_de_esec_pe_ecran"),
            ([ACASA, C, C, ACASA], "ecran_schimbat_dupa_apasare"),
            ([ACASA, C, C, dupa(bule=0)], "bula_noua_neconfirmata"),
            ([ACASA, C, C, dupa(nume="Ion Fictiv")], "antet_schimbat_dupa_apasare"),
            ([ACASA, C, C, dupa(antet_extra=[txt("Ion Fictiv")])], "antet_schimbat_dupa_apasare"),
            ([ACASA, C, C, dupa(fara_antet=True)], "antet_schimbat_dupa_apasare"),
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
            json.dump({"stare": "device", "fisiere": [], "putere": "Awake", "ecrane": [ACASA, gm(), gm(), dupa()]}, f)
        self.scrie_config({"destinatar": NUMAR, "eticheta_ecran": NUME})              # numele contactului din antet, ca pe telefonul real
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
        with open(spec, encoding="utf-8") as f: self.assertEqual(json.load(f)["apasari"], [TAP])


if __name__ == "__main__":
    unittest.main()
