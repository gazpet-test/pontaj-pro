# Teste pentru wa_jurnal (fara BD, fara WhatsApp): ajutatoarele pure (paritate cu SQL-ul 20270209a pe ACELASI tabel de cazuri ca
# supabase/tests/20270209a_wa_paritate.json — tabelul e copiat aici, iar daca fisierul JSON exista in repo se verifica si egalitatea celor doua),
# validarea DSN-ului, SQL-ul pentru psql (stdin, literali base64, fara valori in argumentele procesului), clasificarea rezultatului, cheia durabila a
# intentiei, protocolul trimiterii (oprire inainte de Enter la orice refuz / eroare; dupa Enter = incert, fara reincercari), CLI-ul (coduri de iesire).
# Executia REALA a SQL-ului generat pentru psql: scripts/pglite/test_wa_jurnal_sql.mjs (PGlite).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import base64, datetime, io, json, os, re, sys, tempfile, unittest, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

UTC = datetime.timezone.utc
PARITATE = {
    "numere": [["+40 (710) 000-001", "40710000001"], ["0710000001", "40710000001"], ["0040710000001", "40710000001"], ["40710000001", "40710000001"],
               ["+40710000001", "40710000001"], ["0 7 1 0 0 0 0 0 0 1", "40710000001"], ["12345", None], ["", None], [None, None], ["abc", None], ["0710000", None],
               ["00", None], ["+1 212 555 0100", "12125550100"], ["491701234567", "491701234567"], ["0000710000001", None], ["1234567890123456", None]],
    "hash": [["Buna,\r\nai primit PV-ul?  \n", "49a8f96657fb9cff3ceca569d19c5c4fdb58683210ae8bffb527d674f3c7c103"],
             ["Buna,\nai primit PV-ul?", "49a8f96657fb9cff3ceca569d19c5c4fdb58683210ae8bffb527d674f3c7c103"],
             ["a\rb", "7e18f737311b2dc3b2f269dd78396b0351f14fb66efa879f768cb23181883c78"],
             ["  spatii la inceput raman", "d1dc16bf342ee98d7830a9c66c4922f91b8dfb171ac584292e52e2775775fb94"],
             ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
             ["diacritice: ăîșțâ ĂÎȘȚÂ", "430ca261874f6d5d307560254556ad7d20a100c4f5bb82cdafa17b9001868b23"],
             ["linie\n\n\n", "bb3b599c68537216d53250f010c4b6249d17de2872cb263dbe4d91106927cf5b"],
             ["tab\t", "7508386a20565f5cbc526eee8b3c9f39edeecd576ee90cb3dbb5ce5ac3fe9566"],
             # spatiile Unicode de la sfarsit RAMAN (doar albul ASCII se scoate, in ambele parti); VT / FF se scot
             ["em" + chr(0x2003), "5c2a32f3c316acdd72c74b428116873a79fcb3b32d0ed73120dc16e940539145"],
             ["nbsp" + chr(0xA0), "9f9d7028ab004dedcb283acefaebe574d74f37e6ec631e5c4eb5c50c5fc31b11"],
             ["vt" + chr(11) + chr(12), "28d46654d81889701f7127d6690f4014f817ab52c44d2310d3cda3be2fd0a566"]],
    "noapte": [["2026-12-06T21:30:00Z", True], ["2026-12-06T19:59:59Z", False], ["2026-12-06T20:00:00Z", True], ["2026-12-07T04:59:59Z", True],
               ["2026-12-07T05:00:00Z", False], ["2026-12-07T12:00:00Z", False], ["2026-07-15T18:59:59Z", False], ["2026-07-15T19:00:00Z", True],
               ["2026-07-16T03:59:59Z", True], ["2026-07-16T04:00:00Z", False], ["2026-03-28T19:30:00Z", False], ["2026-03-28T20:30:00Z", True],
               ["2026-03-29T03:59:00Z", True], ["2026-03-29T04:30:00Z", False], ["2026-10-24T18:30:00Z", False], ["2026-10-24T19:30:00Z", True],
               ["2026-10-25T04:30:00Z", True], ["2026-10-25T05:00:00Z", False], ["2026-10-25T19:30:00Z", False], ["2026-10-25T20:00:00Z", True]],
}
F_JSON = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "supabase", "tests", "20270209a_wa_paritate.json"))
K1 = "b0000000-0000-4000-8000-000000000001"
DSN = "postgresql://wa_colector@host:5432/postgres"


def utc(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))


class FakeBaza:
    """Raspunsuri pe functie: {functie: [raspuns | Exception, ...]}; implicit {ok:true}. Inregistreaza apelurile."""
    def __init__(self, raspunsuri=None, pe_functie=None):
        self.apeluri = []; self.raspunsuri = list(raspunsuri or []); self.pe_functie = {k: list(v) for k, v in (pe_functie or {}).items()}
    def _r(self, functie):
        if self.pe_functie.get(functie): r = self.pe_functie[functie].pop(0)
        elif self.raspunsuri: r = self.raspunsuri.pop(0)
        else: r = {"ok": True}
        if isinstance(r, Exception): raise r
        return r
    def apel(self, functie, argumente):
        self.apeluri.append((functie, argumente)); return self._r(functie)
    def set_json(self, functie):
        self.apeluri.append((functie, "set")); return self._r(functie) if self.pe_functie.get(functie) or self.raspunsuri else []
    def marcari(self):
        return [a[2][0] for f, a in self.apeluri if f == "wa.srv_trimitere_marcheaza"]


class Paritate(unittest.TestCase):
    def test_numere(self):
        for intrare, asteptat in PARITATE["numere"]:
            self.assertEqual(J.norm_numar(intrare), asteptat, intrare)

    def test_hash(self):
        for intrare, asteptat in PARITATE["hash"]:
            self.assertEqual(J.text_hash(intrare), asteptat, repr(intrare))

    def test_noapte(self):
        for intrare, asteptat in PARITATE["noapte"]:
            self.assertEqual(J.e_noapte(utc(intrare)), asteptat, intrare)

    def test_tabelul_din_repo_e_identic(self):
        if not os.path.exists(F_JSON):
            self.skipTest("supabase/tests/20270209a_wa_paritate.json nu e in acest branch (PR-ul BD): tabelul copiat aici e cel verificat")
        with open(F_JSON, encoding="utf-8") as f: j = json.load(f)
        self.assertEqual(j["numere"], PARITATE["numere"])
        self.assertEqual(j["hash"], PARITATE["hash"])
        self.assertEqual([[a, b] for a, b in j["noapte"]], [[a, b] for a, b in PARITATE["noapte"]])

    def test_canonic(self):
        self.assertEqual(J.text_canonic("a\r\nb \t\n"), "a\nb")
        self.assertEqual(J.text_canonic(None), "")
        self.assertEqual(J.text_canonic("  x"), "  x")
        self.assertEqual(J.text_canonic("x" + chr(0x2003)), "x" + chr(0x2003))   # spatiu Unicode: ramane (ca in SQL)


class Timp(unittest.TestCase):
    def test_offset_regula_ue(self):
        self.assertEqual(J.offset_bucuresti(utc("2026-03-29T00:59:59Z")), 2)
        self.assertEqual(J.offset_bucuresti(utc("2026-03-29T01:00:00Z")), 3)
        self.assertEqual(J.offset_bucuresti(utc("2026-10-25T00:59:59Z")), 3)
        self.assertEqual(J.offset_bucuresti(utc("2026-10-25T01:00:00Z")), 2)
        self.assertEqual(J.offset_bucuresti(utc("2027-03-28T01:00:00Z")), 3)   # 2027: 28.03 / 31.10
        self.assertEqual(J.offset_bucuresti(utc("2027-10-31T00:59:59Z")), 3)
        with self.assertRaises(ValueError): J.offset_bucuresti(datetime.datetime(2026, 1, 1))

    def test_ora_din_pre(self):
        m, exp = J.ora_din_pre("[10:05, 06.12.2026] Contact Unu: ")
        self.assertEqual((J.iso(m), exp), ("2026-12-06T08:05:00Z", "Contact Unu"))
        m, exp = J.ora_din_pre("[10:05, 15/07/2026] X: ")
        self.assertEqual(J.iso(m), "2026-07-15T07:05:00Z")
        self.assertEqual(J.ora_din_pre("fara forma"), (None, None))
        self.assertEqual(J.ora_din_pre("[10:05, 31.02.2026] X: "), (None, None))
        self.assertEqual(J.ora_din_pre(None), (None, None))

    def test_ora_duplicata_si_ora_inexistenta(self):
        # 25.10.2026 03:30 local exista de doua ori; se ia prima aparitie (+3 → 00:30Z)
        self.assertEqual(J.iso(J.moment_local_spre_aware(datetime.datetime(2026, 10, 25, 3, 30))), "2026-10-25T00:30:00Z")
        # 29.03.2026 03:00..03:59 local NU exista (sare la 04:00): refuz (None), nu se fabrica alt moment (r1 P2-2)
        for mi in (0, 30, 59):
            self.assertIsNone(J.moment_local_spre_aware(datetime.datetime(2026, 3, 29, 3, mi)))
        self.assertEqual(J.ora_din_pre("[03:30, 29.03.2026] X: "), (None, None))
        # marginile saltului: 02:59 si 04:00 exista
        self.assertEqual(J.iso(J.moment_local_spre_aware(datetime.datetime(2026, 3, 29, 2, 59))), "2026-03-29T00:59:00Z")
        self.assertEqual(J.iso(J.moment_local_spre_aware(datetime.datetime(2026, 3, 29, 4, 0))), "2026-03-29T01:00:00Z")
        # dus-intors: fiecare moment existent iese la aceeasi ora locala
        for m in (datetime.datetime(2026, 10, 25, 3, 30), datetime.datetime(2026, 3, 29, 4, 30), datetime.datetime(2026, 7, 1, 12, 0)):
            self.assertEqual(J.ora_locala(J.moment_local_spre_aware(m)), m)


class Dsn(unittest.TestCase):
    def test_forme_acceptate(self):
        for d in (DSN, "postgres://wa_colector@db.exemplu.ro/postgres", "postgresql://wa_colector@127.0.0.1:6543/postgres?sslmode=require&connect_timeout=10",
                  "postgresql://wa_colector@host/postgres?application_name=wa_colector",
                  "postgresql://wa_colector.abcdefghijklmnopqrst@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require"):
            self.assertEqual(J.valideaza_dsn(d), d)

    def test_forme_refuzate_fara_ecou(self):
        rele = ["", None, "host=localhost user=wa_colector password=SECRET", "host=localhost user=wa_colector dbname=postgres",
                "postgresql://wa_colector:SECRET@host/postgres", "postgresql://wa_colector%3ASECRET@host/postgres",
                "postgresql://wa_colector@host/postgres?password=SECRET", "postgresql://wa_colector@host/postgres?pass%77ord=SECRET",
                "postgresql://wa_colector@host/postgres?PASSWORD=SECRET", "postgresql://wa_colector@host/postgres?passfile=SECRET",
                "postgresql://wa_colector@host/postgres?host=SECRET", "postgresql://wa_colector@host/postgres?options=-csearch_path%3DSECRET",
                "postgresql://wa_colector@h1,h2/postgres", "postgresql://host/postgres", "postgresql://wa_colector@host", "mysql://wa_colector@host/postgres",
                "postgresql://wa_colector@host/postgres#SECRET", "postgresql://wa_colector@host/postgres?sslmode=require&sslmode=disable",
                "postgresql://WA colector@host/postgres", "postgresql://wa_colector@host/postgres?sslmode=SECRET%20x",
                # forma pooler-ului: doar wa_colector.<20 litere mici>
                "postgresql://postgres.abcdefghijklmnopqrst@host/postgres", "postgresql://wa_colector.abcdefghijklmnopqrs@host/postgres",
                "postgresql://wa_colector.abcdefghijklmnopqrstu@host/postgres", "postgresql://wa_colector.ABCDEFGHIJKLMNOPQRST@host/postgres",
                "postgresql://wa_colector.abcdefghij0123456789@host/postgres", "postgresql://wa_colector..abcdefghijklmnopqrst@host/postgres",
                "postgresql://wa_colector.abcdefghijklmnopqrst.x@host/postgres", "postgresql://x.wa_colector@host/postgres",
                "postgresql://wa_colectorXabcdefghijklmnopqrst@host/postgres"]
        for d in rele:
            with self.assertRaises(J.EroareBaza, msg=repr(d)) as cm: J.valideaza_dsn(d)
            self.assertNotIn("SECRET", str(cm.exception))
            with self.assertRaises(J.EroareBaza): J.Baza(dsn=d if d is not None else "", driver="psql")


class SqlPsql(unittest.TestCase):
    VALORI_GRELE = ["Buna,\nai 'ghilimele' si \"duble\"", "backslash \\ si \\' si \\\\", ":'a0' :a1 :\"a2\" \\set x 1", "$$ $f$ dolar", "diacritice ăîșțâ " + chr(0x1F600),
                    "", " ", "linie1\r\nlinie2\r", "x" * 40000]

    def _b64_din_sql(self, sql):
        return [base64.b64decode(b).decode("utf-8") for b in re.findall(r"decode\('([A-Za-z0-9+/=]*)', 'base64'\)", sql)]

    def test_sql_static_cu_base64(self):
        sql = J.sql_apel_psql("wa.srv_trimitere_pune", [(K1, "uuid"), ("asistent", "text"), (12, "bigint"), (None, "bigint"), ("Buna,\nai 'ghilimele'", "text")])
        self.assertTrue(sql.startswith("SELECT wa.srv_trimitere_pune(convert_from(decode('")); self.assertIn("NULL::bigint", sql); self.assertTrue(sql.endswith(")::text;\n"))
        self.assertEqual(self._b64_din_sql(sql), [K1, "asistent", "12", "Buna,\nai 'ghilimele'"])
        # in afara literalilor base64 nu exista nicio valoare si niciun caracter pe care psql l-ar interpreta (':' doar in '::', fara '\')
        fara_lit = re.sub(r"'[A-Za-z0-9+/=]*'", "''", sql)
        self.assertNotIn("ghilimele", fara_lit); self.assertNotIn("\\", fara_lit); self.assertIsNone(re.search(r"(?<!:):(?!:)", fara_lit))

    def test_valori_grele_dus_intors(self):
        for v in self.VALORI_GRELE:
            sql = J.sql_apel_psql("public.ecou", [(v, "text")])
            self.assertEqual(self._b64_din_sql(sql), [v])
            fara_lit = re.sub(r"'[A-Za-z0-9+/=]*'", "''", sql)
            self.assertNotIn("\\", fara_lit); self.assertNotIn("$", fara_lit)
        lot = [{"cheie_sursa": f"k{i:06d}", "directie": "primit", "ora_mesaj": "2026-12-06T08:00:00Z", "text": "ă'\\\n" * 5000} for i in range(500)]
        sql = J.sql_apel_psql("wa.srv_mesaje_scrie", [(3, "bigint"), ("owner", "text"), (lot, "jsonb")])
        self.assertEqual(json.loads(self._b64_din_sql(sql)[2]), lot)

    def test_comanda_psql_stdin_fara_valori_in_argumente(self):
        b = J.Baza(dsn=DSN, driver="psql", psql="psql")
        vazut = {}
        def fals_run(cmd, **k):
            vazut["cmd"] = cmd; vazut["k"] = k
            class P: returncode = 0; stdout = '{"ok": true, "id": 5}'; stderr = ""
            return P()
        orig = subprocess.run; subprocess.run = fals_run
        try:
            mare = "y" * 40000 + "'\\"
            r = b.apel("wa.srv_trimitere_pune", [(K1, "uuid"), ("asistent", "text"), (12, "bigint"), (None, "bigint"), (mare, "text")])
        finally: subprocess.run = orig
        self.assertEqual(r, {"ok": True, "id": 5})
        cmd, k = vazut["cmd"], vazut["k"]
        self.assertEqual(cmd[0], "psql"); self.assertIn("-w", cmd); self.assertIn("ON_ERROR_STOP=1", cmd); self.assertNotIn("-c", cmd)
        self.assertEqual(cmd[-2:], ["-f", "-"])
        self.assertLess(sum(len(x) for x in cmd), 300)                       # nicio valoare in linia de comanda (limita Windows 32.767)
        self.assertFalse(any("yyyy" in x or K1 in x for x in cmd))
        self.assertEqual(self._b64_din_sql(k["input"]), [K1, "asistent", "12", mare])   # valorile merg pe stdin, ca base64 (NULL-ul ramane NULL::bigint)
        self.assertEqual(k["env"]["PGCLIENTENCODING"], "UTF8")

    def test_psql_eroare_si_raspuns_invalid(self):
        b = J.Baza(dsn=DSN, driver="psql", psql="psql")
        for cod, out in ((2, ""), (3, ""), (0, "nu e json")):
            def fals_run(cmd, **k):
                class P: returncode = cod; stdout = out; stderr = "psql: error: connection refused"
                return P()
            orig = subprocess.run; subprocess.run = fals_run
            try:
                with self.assertRaises(J.EroareBaza): b.apel("wa.srv_lacate_expirate", [(None, "ts")])
            finally: subprocess.run = orig

    def test_nume_functie_si_tip_invalid(self):
        b = J.Baza(dsn=DSN, driver="psql")
        with self.assertRaises(J.EroareBaza): b.apel("wa.srv_x; DROP TABLE y", [])
        with self.assertRaises(J.EroareBaza): b.set_json("public.altceva(")
        with self.assertRaises(J.EroareBaza): J.sql_apel_psql("wa.srv_x", [("1", "numeric")])


class Apeluri(unittest.TestCase):
    def test_cont(self):
        self.assertEqual(J.cont_din_wa_cont("razvan"), "owner"); self.assertEqual(J.cont_din_wa_cont("MILMOI"), "asistent"); self.assertEqual(J.cont_din_wa_cont("miloi"), "asistent")
        with self.assertRaises(ValueError): J.cont_din_wa_cont("altcineva")
        with self.assertRaises(ValueError): J.cont_din_wa_cont(None)

    def test_pune_argumente(self):
        b = FakeBaza([{"ok": True, "id": 7, "stare": "queued", "existent": False, "generatie": 0}])
        r = J.trimitere_pune(b, K1, "asistent", "12", None, "Buna,\r\nai primit?  \n")
        self.assertEqual(r["id"], 7)
        fn, arg = b.apeluri[0]
        self.assertEqual(fn, "wa.srv_trimitere_pune")
        self.assertEqual(arg, [(K1, "uuid"), ("asistent", "text"), (12, "bigint"), (None, "bigint"), ("Buna,\nai primit?", "text")])
        with self.assertRaises(ValueError): J.trimitere_pune(b, "nu-e-uuid", "asistent", 1, None, "x")
        with self.assertRaises(ValueError): J.trimitere_pune(b, K1, "altul", 1, None, "x")

    def test_preia_marcheaza(self):
        b = FakeBaza()
        J.trimitere_preia(b, K1, "exec-1", 120, None)
        self.assertEqual(b.apeluri[-1][1], [(K1, "uuid"), ("exec-1", "text"), (120, "int"), (None, "text"), (None, "ts")])
        J.trimitere_marcheaza(b, K1, 2, "sent", "SENT_OK", "2026-12-07T10:01:00+02:00", "true_x@c.us_ABC")
        self.assertEqual(b.apeluri[-1][1][2:], [("sent", "text"), ("SENT_OK", "text"), ("2026-12-07T10:01:00+02:00", "ts"), ("true_x@c.us_ABC", "text")])
        for s in ("queued", "sending", "gata", None):
            with self.assertRaises(ValueError): J.trimitere_marcheaza(b, K1, 1, s)

    def test_mesaje_scrie_valideaza_lotul(self):
        b = FakeBaza()
        bun = {"cheie_sursa": "false_4071000000@c.us_0001", "directie": "primit", "ora_mesaj": "2026-12-06T08:00:00Z", "text": "x"}
        J.mesaje_scrie(b, 3, "owner", [bun])
        self.assertEqual(b.apeluri[-1][0], "wa.srv_mesaje_scrie"); self.assertEqual(b.apeluri[-1][1][2][1], "jsonb")
        for rau in ([], [dict(bun, cheie_sursa="abc")], [dict(bun, directie="x")], [dict(bun, tip="gif")], [dict(bun, ora_mesaj=None)], [bun] * 501,
                    [dict(bun, text="x" * 20001)], [dict(bun, atasament_ref="d" * 301)]):
            with self.assertRaises(ValueError): J.mesaje_scrie(b, 3, "owner", rau)

    def test_colectare_stare_si_lacate(self):
        b = FakeBaza()
        J.colectare_stare(b, 3, "asistent", "false_4071000000@c.us_0001", True, False, "x" * 400)
        fn, arg = b.apeluri[-1]
        self.assertEqual(fn, "wa.srv_colectare_stare")
        self.assertEqual([t for _, t in arg], ["bigint", "text", "text", "bool", "bool", "text"])
        self.assertEqual(len(arg[5][0]), 300)
        J.lacate_expirate(b)
        self.assertEqual(b.apeluri[-1], ("wa.srv_lacate_expirate", [(None, "ts")]))

    def test_lista_alba_raspuns_invalid(self):
        with self.assertRaises(J.EroareBaza): J.lista_alba(FakeBaza(pe_functie={"wa.srv_lista_alba": [{"ok": False}]}))

    def test_clasificare_rezultat(self):
        self.assertEqual(J.clasifica_rezultat_trimitere("DRY_RUN_OK (nu s-a trimis)", False), "dry_run_ok")
        self.assertEqual(J.clasifica_rezultat_trimitere("DRY_RUN_OKAY", False), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_WRONG_CHAT (x)", False), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("REFUZ_NOAPTE", False), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("SENT_OK", True), "sent")
        self.assertEqual(J.clasifica_rezultat_trimitere("SENT_OKAY", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_SEND_FAILED (semn rosu)", True), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_SEND_FAILED", True), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_SEND_FAILED_UNKNOWN", True), "incert")    # r1 P2-3: token delimitat
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_SEND_FAILEDX (y)", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("SENT_PENDING (fara bifa dupa 60s)", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere(None, True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere(123, True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere(["SENT_OK"], True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("ceva neasteptat", False), "incert")


class CheieIntentie(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="wa_reg_")

    def test_aceeasi_intentie_aceeasi_cheie_si_dupa_restart(self):
        k1 = J.cheie_intentie(self.d, "anunt 2026-12-07 / contact 3")
        self.assertTrue(J.e_uuid(k1))
        self.assertEqual(J.cheie_intentie(self.d, "anunt 2026-12-07 / contact 3"), k1)       # „restart” = apel nou, aceeasi cheie
        self.assertNotEqual(J.cheie_intentie(self.d, "anunt 2026-12-07 / contact 4"), k1)
        self.assertEqual([f for f in os.listdir(self.d) if f.endswith(".tmp")], [])          # niciun fisier temporar ramas

    def test_registru_corupt_nu_regenereaza(self):
        k = J.cheie_intentie(self.d, "x-1")
        f = [os.path.join(self.d, n) for n in os.listdir(self.d)][0]
        with open(f, "w", encoding="utf-8") as h: h.write("{incomplet")
        with self.assertRaises(ValueError): J.cheie_intentie(self.d, "x-1")
        with open(f, "w", encoding="utf-8") as h: json.dump({"id_intentie": "alta", "cheie": k}, h)
        with self.assertRaises(ValueError): J.cheie_intentie(self.d, "x-1")

    def test_cursa_intre_doua_procese(self):
        # alt proces publica fisierul intre verificare si os.link: se intoarce cheia LUI, nu a noastra
        orig = os.link
        def link_cu_cursa(src, dst):
            with open(dst, "w", encoding="utf-8") as h: json.dump({"id_intentie": "c-1", "cheie": K1}, h)
            raise FileExistsError(dst)
        os.link = link_cu_cursa
        try: self.assertEqual(J.cheie_intentie(self.d, "c-1"), K1)
        finally: os.link = orig

    def test_id_invalid(self):
        for rau in ("", "  ", "a\nb", "x" * 301, None):
            with self.assertRaises(ValueError): J.cheie_intentie(self.d, rau)
        with self.assertRaises(ValueError): J.cheie_intentie("", "ok")


class Protocol(unittest.TestCase):
    """trimite_protocol cu BD falsa si browser fals: Enter doar dupa 'expediere' confirmata; dupa Enter nimic nu se reincearca."""
    TEXT = "Buna, ai primit PV-ul?"

    def _preia(self, **extra):
        return dict({"ok": True, "generatie": 1, "text": J.text_canonic(self.TEXT), "text_hash": J.text_hash(self.TEXT), "numar": "40710000001"}, **extra)

    def _ruleaza(self, b, ciorna=lambda p: "DRY_RUN_OK", enter=None, confirmare=lambda: ("SENT_OK", "2026-12-07T08:00:00Z", "true_x@c.us_AB12CD")):
        self.enter = 0
        def apasa():
            self.enter += 1
            if enter: enter()
        return J.trimite_protocol(b, K1, "asistent", 3, None, self.TEXT, "exec-test", ciorna, apasa, confirmare)

    def test_drumul_fericit(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": True, "stare": "dry_run_ok"}, {"ok": True, "stare": "expediere"}, {"ok": True, "stare": "sent"}]})
        r = self._ruleaza(b)
        self.assertEqual(r["rezultat"], "sent"); self.assertEqual(r["marcare"], "SALVATA"); self.assertEqual(self.enter, 1)
        self.assertEqual([f for f, _ in b.apeluri], ["wa.srv_trimitere_pune", "wa.srv_trimitere_preia"] + ["wa.srv_trimitere_marcheaza"] * 3)
        self.assertEqual(b.marcari(), ["dry_run_ok", "expediere", "sent"])
        self.assertEqual(b.apeluri[-1][1][4:], [("2026-12-07T08:00:00Z", "ts"), ("true_x@c.us_AB12CD", "text")])

    def _fara_enter(self, b, pas, **kw):
        r = self._ruleaza(b, **kw)
        self.assertEqual(r["rezultat"], "oprit", r); self.assertEqual(r["pas"], pas); self.assertFalse(r["enter_apasat"]); self.assertEqual(self.enter, 0)
        return r

    def test_pune_refuzata(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_pune": [{"ok": False, "cod": "CONFLICT_CHEIE"}]})
        self._fara_enter(b, "pune"); self.assertEqual(b.marcari(), [])

    def test_pune_eroare_bd(self):
        self._fara_enter(FakeBaza(pe_functie={"wa.srv_trimitere_pune": [J.EroareBaza("timeout")]}), "pune")

    def test_preia_ocupat_sau_noapte(self):
        for cod in ("OCUPAT", "NOAPTE", "TERMINAL", "INCERT_EXPIRAT"):
            b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [{"ok": False, "cod": cod}]})
            self._fara_enter(b, "preia"); self.assertEqual(b.marcari(), [])

    def test_preia_raspuns_fara_generatie(self):
        self._fara_enter(FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia(generatie=None)]}), "preia")

    def test_text_diferit_in_bd(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia(text="alt text", text_hash=J.text_hash("alt text"))]})
        self._fara_enter(b, "preia"); self.assertEqual(b.marcari(), ["failed"])

    def test_ciorna_abort_sau_exceptie(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()]})
        self._fara_enter(b, "ciorna", ciorna=lambda p: "ABORT_WRONG_CHAT"); self.assertEqual(b.marcari(), ["failed"])
        def explodeaza(p): raise RuntimeError("tab inchis")
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()]})
        self._fara_enter(b, "ciorna", ciorna=explodeaza); self.assertEqual(b.marcari(), ["failed"])

    def test_dry_run_ok_refuzat(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": False, "cod": "GENERATIE_VECHE"}]})
        self._fara_enter(b, "dry_run_ok"); self.assertEqual(b.marcari(), ["dry_run_ok"])

    def test_expediere_refuzata_timeout_sau_neconfirmata(self):
        for r_exp in ({"ok": False, "cod": "GENERATIE_VECHE"}, J.EroareBaza("timeout"), {"ok": True}, {"ok": "true", "stare": "expediere"}, None):
            b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": True, "stare": "dry_run_ok"}, r_exp]})
            self._fara_enter(b, "expediere"); self.assertEqual(b.marcari(), ["dry_run_ok", "expediere"])   # nimic dupa: niciun Enter, nicio alta marcare

    def test_exceptie_la_enter_incert_fara_reincercare(self):
        b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": True, "stare": "dry_run_ok"}, {"ok": True, "stare": "expediere"}, {"ok": True, "stare": "incert"}]})
        def rupe(): raise RuntimeError("CDP inchis")
        chemat = []
        r = self._ruleaza(b, enter=rupe, confirmare=lambda: chemat.append(1))
        self.assertEqual((r["rezultat"], r["pas"], r["enter_apasat"]), ("incert", "enter", True)); self.assertEqual(self.enter, 1); self.assertEqual(chemat, [])
        self.assertEqual(b.marcari(), ["dry_run_ok", "expediere", "incert"])

    def test_confirmare_lipsa_invalida_sau_cod_necunoscut(self):
        def nu_vine(): raise TimeoutError("fara bifa")
        cazuri = ((nu_vine, "incert"), (lambda: ("SENT_PENDING", None, None), "incert"), (lambda: ("ABORT_SEND_FAILED_UNKNOWN", None, None), "incert"),
                  (lambda: ("ABORT_SEND_FAILED (semn rosu)", None, None), "failed"),
                  # forma invalida a confirmarii (r2 P2-1): cod numeric, None, obiect, tuplu scurt, ora / cheie de alt tip → incert, marcat, fara exceptie
                  (lambda: (123, None, None), "incert"), (lambda: (None, None, None), "incert"), (lambda: "SENT_OK", "incert"), (lambda: ("SENT_OK", None), "incert"),
                  (lambda: ("SENT_OK", 5, None), "incert"), (lambda: ("SENT_OK", None, ["x"]), "incert"), (lambda: None, "incert"))
        for conf, asteptat in cazuri:
            b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": True, "stare": "dry_run_ok"}, {"ok": True, "stare": "expediere"}, {"ok": True, "stare": asteptat}]})
            r = self._ruleaza(b, confirmare=conf)
            self.assertEqual((r["rezultat"], r["constatat"], r["marcare"]), (asteptat, asteptat, "SALVATA")); self.assertEqual(self.enter, 1); self.assertEqual(b.marcari()[-1], asteptat)
            self.assertEqual(b.apeluri[-1][1][4:], [(None, "ts"), (None, "text")])      # ora / cheia sursei doar la sent

    def test_marcarea_finala_esuata_e_raportata_consecvent(self):
        # pentru FIECARE constatare finala (sent / failed / incert): marcarea esuata (exceptie, refuz, raspuns fara stare / cu alta stare) → rezultat incert,
        # constatarea pastrata separat, marcare NESALVATA, o singura incercare, fara alt Enter (r2 P2-1)
        conf = {"sent": lambda: ("SENT_OK", "2026-12-07T08:00:00Z", "true_x@c.us_AB12CD"), "failed": lambda: ("ABORT_SEND_FAILED", None, None), "incert": lambda: ("SENT_PENDING", None, None)}
        for constatat, fn in conf.items():
            for r_fin in (J.EroareBaza("conexiune"), {"ok": False, "cod": "GENERATIE_VECHE"}, {"ok": True}, {"ok": True, "stare": "expediere"}, None):
                b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()], "wa.srv_trimitere_marcheaza": [{"ok": True, "stare": "dry_run_ok"}, {"ok": True, "stare": "expediere"}, r_fin]})
                r = self._ruleaza(b, confirmare=fn)
                self.assertEqual((r["rezultat"], r["constatat"], r["marcare"]), ("incert", constatat, "NESALVATA"), (constatat, r_fin)); self.assertEqual(self.enter, 1)
                self.assertEqual(b.marcari(), ["dry_run_ok", "expediere", constatat])   # o singura incercare de marcare

    def test_ciorna_cu_cod_necunoscut_e_failed_inainte_de_enter(self):
        for cod in (None, 123, "ceva", "", "DRY_RUN_OKAY"):
            b = FakeBaza(pe_functie={"wa.srv_trimitere_preia": [self._preia()]})
            self._fara_enter(b, "ciorna", ciorna=lambda p, c=cod: c)
            self.assertEqual(b.marcari(), ["failed"])


class Cli(unittest.TestCase):
    def test_cheie_noua_si_intentie(self):
        out = io.StringIO()
        self.assertEqual(J.main(["cheie-noua"], out=out), 0)
        self.assertTrue(J.e_uuid(json.loads(out.getvalue())["cheie"]))
        d = tempfile.mkdtemp(prefix="wa_reg_")
        o1, o2 = io.StringIO(), io.StringIO()
        self.assertEqual(J.main(["cheie-intentie", "--registru", d, "--intentie", "i-1"], out=o1), 0)
        self.assertEqual(J.main(["cheie-intentie", "--registru", d, "--intentie", "i-1"], out=o2), 0)
        self.assertEqual(json.loads(o1.getvalue())["cheie"], json.loads(o2.getvalue())["cheie"])
        self.assertEqual(J.main(["cheie-intentie", "--registru", d, "--intentie", ""], out=io.StringIO()), 2)

    def test_coduri_de_iesire(self):
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f: f.write("Buna\n"); cale = f.name
        try:
            b = FakeBaza([{"ok": True, "id": 1, "stare": "queued", "existent": False, "generatie": 0}, {"ok": True, "stare": "expediere"},
                          {"ok": False, "cod": "GENERATIE_VECHE"}, {"stare": "fara ok"}])
            out = io.StringIO()
            self.assertEqual(J.main(["pune", "--cheie", K1, "--cont", "asistent", "--contact", "3", "--text-file", cale], baza_factory=lambda: b, out=out), 0)
            self.assertEqual(json.loads(out.getvalue())["id"], 1)
            self.assertEqual(J.main(["marcheaza", "--cheie", K1, "--generatie", "1", "--stare", "expediere"], baza_factory=lambda: b, out=io.StringIO()), 0)
            out = io.StringIO()
            self.assertEqual(J.main(["marcheaza", "--cheie", K1, "--generatie", "1", "--stare", "expediere"], baza_factory=lambda: b, out=out), 1)   # refuz = 1
            self.assertEqual(json.loads(out.getvalue())["cod"], "GENERATIE_VECHE")
            self.assertEqual(J.main(["marcheaza", "--cheie", K1, "--generatie", "1", "--stare", "sent"], baza_factory=lambda: b, out=io.StringIO()), 3)       # fara „ok” = 3
            self.assertEqual(J.main(["marcheaza", "--cheie", K1, "--generatie", "1", "--stare", "gata"], baza_factory=lambda: b, out=io.StringIO()), 2)
            self.assertEqual(J.main(["pune", "--cheie", "nu-e-uuid", "--cont", "asistent", "--contact", "3", "--text-file", cale], baza_factory=lambda: b, out=io.StringIO()), 2)
        finally: os.unlink(cale)

    def test_bd_cazuta(self):
        class BazaRea:
            def apel(self, *a): raise J.EroareBaza("conexiune")
            def set_json(self, *a): raise J.EroareBaza("conexiune")
        out = io.StringIO()
        self.assertEqual(J.main(["lista-alba"], baza_factory=BazaRea, out=out), 3)
        self.assertEqual(json.loads(out.getvalue())["cod"], "BD")


if __name__ == "__main__":
    unittest.main()
