# Teste pentru wa_jurnal (fara BD, fara WhatsApp): ajutatoarele pure (paritate cu SQL-ul 20270209a pe ACELASI tabel de cazuri ca
# supabase/tests/20270209a_wa_paritate.json — tabelul e copiat aici, iar daca fisierul JSON exista in repo se verifica si egalitatea celor doua),
# argumentele apelurilor (tipuri, validari), stratul psql (comanda construita, variabilele -v, NULL), clasificarea rezultatului, CLI-ul.
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import datetime, io, json, os, sys, unittest, subprocess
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
             ["tab\t", "7508386a20565f5cbc526eee8b3c9f39edeecd576ee90cb3dbb5ce5ac3fe9566"]],
    "noapte": [["2026-12-06T21:30:00Z", True], ["2026-12-06T19:59:59Z", False], ["2026-12-06T20:00:00Z", True], ["2026-12-07T04:59:59Z", True],
               ["2026-12-07T05:00:00Z", False], ["2026-12-07T12:00:00Z", False], ["2026-07-15T18:59:59Z", False], ["2026-07-15T19:00:00Z", True],
               ["2026-07-16T03:59:59Z", True], ["2026-07-16T04:00:00Z", False], ["2026-03-28T19:30:00Z", False], ["2026-03-28T20:30:00Z", True],
               ["2026-03-29T03:59:00Z", True], ["2026-03-29T04:30:00Z", False], ["2026-10-24T18:30:00Z", False], ["2026-10-24T19:30:00Z", True],
               ["2026-10-25T04:30:00Z", True], ["2026-10-25T05:00:00Z", False], ["2026-10-25T19:30:00Z", False], ["2026-10-25T20:00:00Z", True]],
}
F_JSON = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "supabase", "tests", "20270209a_wa_paritate.json"))


def utc(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))


class FakeBaza:
    """Inregistreaza apelurile si intoarce raspunsuri pregatite (sau {ok:true} implicit)."""
    def __init__(self, raspunsuri=None):
        self.apeluri = []; self.raspunsuri = list(raspunsuri or [])
    def apel(self, functie, argumente):
        self.apeluri.append((functie, argumente))
        return self.raspunsuri.pop(0) if self.raspunsuri else {"ok": True}
    def set_json(self, functie):
        self.apeluri.append((functie, "set"))
        return self.raspunsuri.pop(0) if self.raspunsuri else []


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

    def test_ora_duplicata_la_trecerea_la_iarna(self):
        # 25.10.2026 03:30 local exista de doua ori; se ia prima aparitie (+3 → 00:30Z)
        self.assertEqual(J.iso(J.moment_local_spre_aware(datetime.datetime(2026, 10, 25, 3, 30))), "2026-10-25T00:30:00Z")
        # 29.03.2026 03:30 local nu exista (sare la 04:00); se obtine un moment valid, nu o exceptie
        self.assertIsNotNone(J.moment_local_spre_aware(datetime.datetime(2026, 3, 29, 3, 30)))


class Apeluri(unittest.TestCase):
    def test_cont(self):
        self.assertEqual(J.cont_din_wa_cont("razvan"), "owner"); self.assertEqual(J.cont_din_wa_cont("MILMOI"), "asistent"); self.assertEqual(J.cont_din_wa_cont("miloi"), "asistent")
        with self.assertRaises(ValueError): J.cont_din_wa_cont("altcineva")
        with self.assertRaises(ValueError): J.cont_din_wa_cont(None)

    def test_pune_argumente(self):
        b = FakeBaza([{"ok": True, "id": 7, "stare": "queued", "existent": False, "generatie": 0}])
        r = J.trimitere_pune(b, "b0000000-0000-4000-8000-000000000001", "asistent", "12", None, "Buna,\r\nai primit?  \n")
        self.assertEqual(r["id"], 7)
        fn, arg = b.apeluri[0]
        self.assertEqual(fn, "wa.srv_trimitere_pune")
        self.assertEqual(arg, [("b0000000-0000-4000-8000-000000000001", "uuid"), ("asistent", "text"), (12, "bigint"), (None, "bigint"), ("Buna,\nai primit?", "text")])
        with self.assertRaises(ValueError): J.trimitere_pune(b, "nu-e-uuid", "asistent", 1, None, "x")
        with self.assertRaises(ValueError): J.trimitere_pune(b, "b0000000-0000-4000-8000-000000000001", "altul", 1, None, "x")

    def test_preia_marcheaza(self):
        b = FakeBaza()
        J.trimitere_preia(b, "b0000000-0000-4000-8000-000000000001", "exec-1", 120, None)
        self.assertEqual(b.apeluri[-1][1], [("b0000000-0000-4000-8000-000000000001", "uuid"), ("exec-1", "text"), (120, "int"), (None, "text"), (None, "ts")])
        J.trimitere_marcheaza(b, "b0000000-0000-4000-8000-000000000001", 2, "sent", "SENT_OK", "2026-12-07T10:01:00+02:00", "true_x@c.us_ABC")
        self.assertEqual(b.apeluri[-1][1][2:], [("sent", "text"), ("SENT_OK", "text"), ("2026-12-07T10:01:00+02:00", "ts"), ("true_x@c.us_ABC", "text")])
        for s in ("queued", "sending", "gata", None):
            with self.assertRaises(ValueError): J.trimitere_marcheaza(b, "b0000000-0000-4000-8000-000000000001", 1, s)
        J.trimitere_marcheaza(b, "b0000000-0000-4000-8000-000000000001", 1, "expediere")
        self.assertEqual(b.apeluri[-1][1][2], ("expediere", "text"))

    def test_mesaje_scrie_valideaza_lotul(self):
        b = FakeBaza()
        bun = {"cheie_sursa": "false_4071000000@c.us_0001", "directie": "primit", "ora_mesaj": "2026-12-06T08:00:00Z", "text": "x"}
        J.mesaje_scrie(b, 3, "owner", [bun])
        self.assertEqual(b.apeluri[-1][0], "wa.srv_mesaje_scrie"); self.assertEqual(b.apeluri[-1][1][2][1], "jsonb")
        for rau in ([], [dict(bun, cheie_sursa="abc")], [dict(bun, directie="x")], [dict(bun, tip="gif")], [dict(bun, ora_mesaj=None)], [bun] * 501):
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

    def test_fir(self):
        b = FakeBaza()
        J.fir_deschide(b, 3, "asistent", "Tema", acord_text="a", intrebare="i?")
        self.assertEqual(b.apeluri[-1][1][2], ("Tema", "text"))
        J.fir_actualizeaza(b, 9, 2, {"stare": "inchis"})
        self.assertEqual(b.apeluri[-1][1], [(9, "bigint"), (2, "int"), ({"stare": "inchis"}, "jsonb")])
        with self.assertRaises(ValueError): J.fir_actualizeaza(b, 9, 2, {})

    def test_clasificare_rezultat(self):
        self.assertEqual(J.clasifica_rezultat_trimitere("DRY_RUN_OK (nu s-a trimis)", False), "dry_run_ok")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_WRONG_CHAT (x)", False), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("REFUZ_NOAPTE", False), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("SENT_OK", True), "sent")
        self.assertEqual(J.clasifica_rezultat_trimitere("ABORT_SEND_FAILED (semn rosu)", True), "failed")
        self.assertEqual(J.clasifica_rezultat_trimitere("SENT_PENDING (fara bifa dupa 60s)", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("", True), "incert")
        self.assertEqual(J.clasifica_rezultat_trimitere("ceva neasteptat", False), "incert")


class StratulPsql(unittest.TestCase):
    def test_dsn(self):
        with self.assertRaises(J.EroareBaza): J.Baza(dsn="", driver="psql")
        with self.assertRaises(J.EroareBaza): J.Baza(dsn="postgresql://wa_colector:parola@host/db", driver="psql")
        b = J.Baza(dsn="postgresql://wa_colector@host:5432/postgres", driver="psql", psql="psql")
        self.assertEqual(b.driver, "psql")

    def test_comanda_psql(self):
        b = J.Baza(dsn="postgresql://wa_colector@host:5432/postgres", driver="psql", psql="psql")
        vazut = {}
        def fals_run(cmd, **k):
            vazut["cmd"] = cmd
            class P: returncode = 0; stdout = '{"ok": true, "id": 5}'; stderr = ""
            return P()
        orig = subprocess.run
        subprocess.run = fals_run
        try:
            r = b.apel("wa.srv_trimitere_pune", [("b0000000-0000-4000-8000-000000000001", "uuid"), ("asistent", "text"), (12, "bigint"), (None, "bigint"), ("Buna,\nai 'ghilimele'", "text")])
        finally:
            subprocess.run = orig
        self.assertEqual(r, {"ok": True, "id": 5})
        cmd = vazut["cmd"]
        self.assertEqual(cmd[0], "psql"); self.assertIn("-w", cmd); self.assertIn("ON_ERROR_STOP=1", cmd)
        sql = cmd[-1]
        self.assertEqual(sql, "SELECT wa.srv_trimitere_pune(:'a0'::uuid, :'a1'::text, :'a2'::bigint, NULL::bigint, :'a4'::text)::text")
        self.assertIn("a4=Buna,\nai 'ghilimele'", cmd)   # textul merge prin variabila psql (:'a4' il citeaza), nu prin interpolare in SQL
        self.assertNotIn("a3", " ".join(x for x in cmd if x.startswith("a3=")))

    def test_psql_eroare(self):
        b = J.Baza(dsn="postgresql://wa_colector@host:5432/postgres", driver="psql", psql="psql")
        def fals_run(cmd, **k):
            class P: returncode = 1; stdout = ""; stderr = "psql: error: connection refused"
            return P()
        orig = subprocess.run; subprocess.run = fals_run
        try:
            with self.assertRaises(J.EroareBaza): b.apel("wa.srv_lacate_expirate", [(None, "ts")])
        finally: subprocess.run = orig

    def test_nume_functie_invalid(self):
        b = J.Baza(dsn="postgresql://wa_colector@host:5432/postgres", driver="psql")
        with self.assertRaises(J.EroareBaza): b.apel("wa.srv_x; DROP TABLE y", [])
        with self.assertRaises(J.EroareBaza): b.set_json("public.altceva(")


class Cli(unittest.TestCase):
    def test_cheie_noua(self):
        out = io.StringIO()
        self.assertEqual(J.main(["cheie-noua"], out=out), 0)
        self.assertTrue(J.e_uuid(json.loads(out.getvalue())["cheie"]))

    def test_pune_si_marcheaza(self):
        import tempfile
        b = FakeBaza([{"ok": True, "id": 1, "stare": "queued", "existent": False, "generatie": 0}, {"ok": True, "stare": "expediere"}])
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f: f.write("Buna\n"); cale = f.name
        try:
            out = io.StringIO()
            self.assertEqual(J.main(["pune", "--cheie", "b0000000-0000-4000-8000-000000000001", "--cont", "asistent", "--contact", "3", "--text-file", cale], baza_factory=lambda: b, out=out), 0)
            self.assertEqual(json.loads(out.getvalue())["id"], 1)
            out = io.StringIO()
            self.assertEqual(J.main(["marcheaza", "--cheie", "b0000000-0000-4000-8000-000000000001", "--generatie", "1", "--stare", "expediere"], baza_factory=lambda: b, out=out), 0)
            self.assertEqual(J.main(["marcheaza", "--cheie", "b0000000-0000-4000-8000-000000000001", "--generatie", "1", "--stare", "gata"], baza_factory=lambda: b, out=io.StringIO()), 2)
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
