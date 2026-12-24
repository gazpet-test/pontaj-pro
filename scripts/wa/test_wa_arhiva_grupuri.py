# Teste pentru arhiva grupurilor WhatsApp (scripts/wa/wa_arhiva_grupuri.py), fara WhatsApp: numele fisierelor (aceleasi ca la arhiva veche, luate din
# fisierele ei reale), lista grupurilor, identitatea grupului din stocare, citirea inapoi pana la marcaj (problema 1), lacatul tab-ului cu reincercare
# (problema 2), deduplicarea pe id + ziua Romaniei (problema 3), zilele ratate recuperate din marcaj (problema 4), starea atomica / stricata, raportul.
# Randurile trec prin clasificarea REALA a colectorului (C.planifica), cu fixture-urile sintetice din test_wa_colector / test_wa_grupuri.
#   python -X utf8 -m unittest scripts/wa/test_wa_arhiva_grupuri.py
import contextlib, datetime, io, json, os, shutil, subprocess, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_arhiva_grupuri as A
import wa_colector as C
from test_wa_colector import rand, criptare, cheie, EU
from test_wa_grupuri import TG, JID, ig, stocare

UTC = datetime.timezone.utc
JID2 = "120363000000000002@g.us"


def utc(*a):
    return datetime.datetime(*a, tzinfo=UTC)


def msg(k, zi, hhmm, autor="Ion Pop", out=False, text=None, **extra):
    """Un mesaj de grup incarcat, cu data-pre-plain-text „[HH:MM, ZZ.LL.AAAA] Autor: ” (ora Romaniei) — forma reala, continut inventat."""
    baza = {"pre": f"[{hhmm}, {zi}] {EU if out else autor}: ", "eticheta": "" if out else f"{autor}:", "ora_meta": hhmm,
            "parti": [text if text is not None else f"mesaj {k}"]}
    baza.update(extra)
    return rand(k, out=out, **baza)


def zi_txt(d):
    return d.strftime("%d.%m.%Y")


def istoric(*zile_ore, start=1):
    """Mesaje consecutive: zile_ore = [(date, 'HH:MM'), ...] -> randuri cu cheile start, start+1, ..."""
    return [msg(start + i, zi_txt(z), h) for i, (z, h) in enumerate(zile_ore)]


D = datetime.date
TACUT = lambda s: None


class CititorFals:
    """Cititorul fals al arhivei: conversatia = `randuri` (cronologic; cu anuntul de criptare in fata daca `cu_inceput`); mesaje(n) intoarce ultimele n
    randuri (fereastra de la capat, ca cititorul real dupa _la_capat) intr-un instantaneu de grup confirmat."""

    def __init__(self, randuri, cu_inceput=True, sto=None, titlu=TG, verificat=True, ocupat=0, esec_deschidere=None, strain=False, incomplet=None):
        self.randuri = ([criptare()] if cu_inceput else []) + list(randuri)
        self.sto = sto if sto is not None else stocare(); self.titlu = titlu; self.verificat = verificat; self.ocupat = ocupat
        self.esec_deschidere = esec_deschidere; self.strain = strain; self.incomplet = incomplet     # incomplet = motivul (ex. LIMITA_DERULARE)
        self.n_cerute, self.deschise, self.intrari, self.iesiri, self.terminari = [], [], 0, 0, 0
        self.grup_verificat = False

    def __enter__(self):
        if self.ocupat:
            self.ocupat -= 1; raise RuntimeError("TAB_OCUPAT (wa_tab_asistent.lock)")
        self.intrari += 1; return self

    def __exit__(self, *a):
        self.iesiri += 1

    def stocare(self):
        return self.sto

    def deschide_grup(self, cont, nume, jid):
        if self.esec_deschidere: raise self.esec_deschidere
        self.deschise.append((cont, nume, jid)); self.grup_verificat = self.verificat; return self.titlu

    def mesaje(self, n):
        self.n_cerute.append(n)
        fer = self.randuri[-n:]
        return {"instantanee": [ig(fer, titlu="Alt grup" if self.strain else self.titlu)], "incomplet": bool(self.incomplet), "motiv": self.incomplet}

    def termina(self):
        self.terminari += 1


class Baza(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="wa_arh_")
        self.iesire, self.stare = os.path.join(self.d, "iesire"), os.path.join(self.d, "stare")
        os.makedirs(self.iesire); os.makedirs(self.stare)

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def fisier(self, z, titlu=TG):
        p = os.path.join(self.iesire, A.nume_fisier(z, titlu))
        return open(p, encoding="utf-8").read() if os.path.exists(p) else None

    def stare_grup(self, titlu=TG):
        return json.load(open(os.path.join(self.stare, A.slug(titlu) + ".json"), encoding="utf-8"))

    def arhiveaza(self, c, acum, titlu=TG, de_la=None):
        r = A.arhiveaza_grup(c, titlu, self.stare, self.iesire, acum, de_la, log=TACUT)
        c.termina(); return r

    def ruleaza_main(self, c, ceas, titluri=(TG,), extra=(), dormi=None, mediu=None):
        lista = os.path.join(self.d, "grupuri.txt")
        open(lista, "w", encoding="utf-8").write("\n".join(titluri) + "\n")
        argv = ["--grupuri", lista, "--iesire", self.iesire, "--stare", self.stare] + list(extra)
        out = io.StringIO()
        env = {"WA_LACAT_TAB_DIR": os.path.join(self.d, "lacat"), "WA_CDP_ASISTENT": "9334"}
        env.update(mediu or {})
        with mock.patch.dict(os.environ, env), contextlib.redirect_stdout(out):
            cod = A.main(argv, ceas=ceas, dormi=dormi or (lambda s: None), fabrica_cititor=lambda: c)
        return cod, [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]


# ----------------------------------------------------------------------------------------------------------------------- numele fisierelor si lista
class NumeSiLista(unittest.TestCase):
    def test_nume_ca_arhiva_veche(self):
        # sursa independenta: numele REALE scrise de arhiva veche (echo | tr -c 'A-Za-z0-9' '_') in paw-data\wa_observatii, 06.12.2026
        reale = {"Gazpet - Probleme commune": "2026-12-06_Gazpet___Probleme_commune_.txt",
                 "Ofertare Gazpet": "2026-12-06_Ofertare_Gazpet_.txt",
                 "Gazpet - Paza": "2026-12-06_Gazpet___Paza_.txt",
                 "Gazpet -Raportare LOT2 Jupa-Prunisor": "2026-12-06_Gazpet__Raportare_LOT2_Jupa_Prunisor_.txt",
                 "Gazpet-Alimentari utilaje Jupa LOT2": "2026-12-06_Gazpet_Alimentari_utilaje_Jupa_LOT2_.txt",
                 "Gazpet - Raportare LOT1-Lot4  Jupa-Prunisor": "2026-12-06_Gazpet___Raportare_LOT1_Lot4__Jupa_Prunisor_.txt"}
        for titlu, nume in reale.items():
            self.assertEqual(A.nume_fisier(D(2026, 12, 6), titlu), nume, titlu)
        self.assertEqual(A.slug("Pază"), "Paz___")                                    # „ă” = doi octeti UTF-8 -> doua „_” (tr lucreaza pe octeti)

    def test_lista(self):
        t = A.BOM + "# comentariu\r\nGazpet - Paza\r\n\r\n  Ofertare Gazpet  \r\nGazpet - Raportare LOT1-Lot4  Jupa-Prunisor\n"
        self.assertEqual(A.titluri_din_lista(t), ["Gazpet - Paza", "Ofertare Gazpet", "Gazpet - Raportare LOT1-Lot4  Jupa-Prunisor"])
        for rau in ("A B\nA  B\n", "A-B\nA B\n", "A\x07B\n"):
            with self.subTest(rau=rau), self.assertRaises(ValueError): A.titluri_din_lista(rau)
        self.assertEqual(A.titluri_din_lista(""), [])


# ----------------------------------------------------------------------------------------------------------------------- identitatea (problema 1: alt grup citit)
class Identitate(unittest.TestCase):
    def test_unic_si_numele_exact(self):
        self.assertEqual(A.rezolva_grup(stocare(), TG), (JID, TG, None))
        self.assertEqual(A.rezolva_grup(stocare(), "Grup de proba - Lot1"), (JID, TG, None))      # lista cu un spatiu, WhatsApp cu doua: numele EXACT
        self.assertEqual(A.rezolva_grup(stocare(), chr(0x200E) + TG), (JID, TG, None))

    def test_nbsp_in_stocare_si_aceeasi_regula_ca_colectorul(self):
        """24.12.2026: numele din stocare cu NBSP (sau lista cu doua spatii) = acelasi titlu; numele intors e cel din stocare (cautat apoi in bara laterala).
        comprima = C.titlu_comparabil (o singura regula cu deschiderea grupului din colector)."""
        nb = chr(0xA0)
        tgn = TG.replace("  ", nb * 2)
        s = stocare(chat=[{"id": JID, "name": tgn}], gm=[{"id": JID, "subject": tgn}])
        for t in (TG, TG.replace("  ", " "), tgn):
            with self.subTest(t=t): self.assertEqual(A.rezolva_grup(s, t), (JID, tgn, None))
        doua = stocare(chat=[{"id": JID, "name": TG}, {"id": JID2, "name": tgn}], gm=[{"id": JID, "subject": TG}, {"id": JID2, "subject": tgn}])
        self.assertIn("2 conversatii", A.rezolva_grup(doua, TG)[2])                                  # difera doar prin spatii = ambiguu
        # jak #1503 r1 P2-3: ACELASI grup cu doua forme in surse diferite (chat.name cu doua spatii, gm.subject cu doua NBSP) = o singura identitate,
        # forma aleasa determinist (cele mai putine spatii ne-ASCII), oricare ar fi ordinea surselor si forma din lista
        tab = TG.replace("  ", "\t ")
        for chat_n, gm_s, ales in ((TG, tgn, TG), (tgn, TG, TG), (tab, tgn, tab), (tgn, tab, tab)):
            amest = stocare(chat=[{"id": JID, "name": chat_n}], gm=[{"id": JID, "subject": gm_s}])
            for t in (TG, TG.replace("  ", " "), tgn):
                with self.subTest(chat=chat_n, gm=gm_s, t=t): self.assertEqual(A.rezolva_grup(amest, t), (JID, ales, None))
        # doua grupuri, fiecare cu forme amestecate = tot ambiguu
        doua_am = stocare(chat=[{"id": JID, "name": TG}, {"id": JID2, "name": TG.replace("  ", " ")}], gm=[{"id": JID, "subject": tgn}, {"id": JID2, "subject": tgn}])
        self.assertIn("2 conversatii", A.rezolva_grup(doua_am, TG)[2])
        for x in ("A" + nb * 2 + "B", chr(0x202A) + " A  B " + chr(0x202C), "A" + chr(0x200B) + "B", None, 5):
            with self.subTest(x=x): self.assertEqual(A.comprima(x), C.titlu_comparabil(x))
        self.assertEqual(A.comprima("A" + nb * 2 + "B"), "A B")
        # lista: doua titluri care difera doar prin NBSP / spatii = se suprapun
        with self.assertRaises(ValueError): A.titluri_din_lista("A B\nA" + nb + "B\n")

    def test_refuzuri(self):
        doua = stocare(chat=[{"id": JID, "name": TG}, {"id": JID2, "name": TG}], gm=[{"id": JID, "subject": TG}, {"id": JID2, "subject": TG}])
        self.assertEqual(A.rezolva_grup(doua, TG)[0], None); self.assertIn("2 conversatii", A.rezolva_grup(doua, TG)[2])
        self.assertEqual(A.rezolva_grup(stocare(), "Alt grup")[2], "titlul nu apare in stocare")
        persoana = stocare(chat=[{"id": "40710000001@c.us", "name": None}], gm=[], contact=[{"id": "40710000001@c.us", "name": TG, "phoneNumber": "40710000001@c.us"}])
        self.assertEqual(A.rezolva_grup(persoana, TG)[2], "conversatia cu acest titlu nu e un grup")
        self.assertIn("ilizibila", A.rezolva_grup({"chat": "x"}, TG)[2])
        self.assertEqual(A.rezolva_grup(stocare(), "  ")[2], "titlu gol")


# ----------------------------------------------------------------------------------------------------------------------- ziua, marcajul, imbinarea (problema 3)
class ZiSiImbinare(unittest.TestCase):
    def test_ziua_romaniei_peste_miezul_noptii(self):
        self.assertEqual(A.zi_ro(utc(2026, 12, 21, 22, 30)), D(2026, 12, 22))        # iarna: 00:30 pe 22.12
        self.assertEqual(A.zi_ro(utc(2026, 12, 21, 21, 59)), D(2026, 12, 21))
        self.assertEqual(A.zi_ro(utc(2026, 7, 1, 21, 30)), D(2026, 7, 2))            # vara: +3
        self.assertEqual(A.inceput_zi(D(2026, 12, 22)), utc(2026, 12, 21, 22, 0))
        self.assertEqual(A.inceput_zi(D(2026, 7, 2)), utc(2026, 7, 1, 21, 0))

    def lot(self, *m):
        return [{"cheie_sursa": cheie(k), "ora_mesaj": J.iso(t), "directie": "primit", "tip": "text", "text": f"m{k}", "autor_nume": "Ion"} for k, t in m]

    def test_dedup_pe_id_si_fereastra_pe_zi(self):
        s = A.stare_noua(TG, D(2026, 12, 21))
        noi, zile = A.imbina(s, self.lot((1, utc(2026, 12, 20, 21, 0)), (2, utc(2026, 12, 20, 22, 30)), (3, utc(2026, 12, 21, 9, 0))))
        self.assertEqual((noi, zile), (2, {D(2026, 12, 21)}))                          # 1 = 20.12 23:00 RO (inainte de acoperire); 2 = 21.12 00:30 RO
        self.assertNotIn(cheie(1), s["mesaje"])
        s["mesaje"][cheie(3)]["text"] = "pastrat"
        noi, _ = A.imbina(s, self.lot((2, utc(2026, 12, 20, 22, 30)), (3, utc(2026, 12, 21, 9, 0)), (4, utc(2026, 12, 21, 9, 0))))
        self.assertEqual(noi, 1)                                                        # 2 si 3 exista: nu se dubleaza, nu se rescriu
        self.assertEqual(s["mesaje"][cheie(3)]["text"], "pastrat")
        self.assertEqual([s["mesaje"][cheie(k)]["seq"] for k in (2, 3, 4)], [1, 2, 3])

    def test_doua_mesaje_identice_raman_doua(self):
        # ora + autor + text NU e identitate: doua „Nu!” ale aceluiasi om in acelasi minut sunt doua mesaje (id-uri diferite)
        s = A.stare_noua(TG, D(2026, 12, 21))
        l = self.lot((5, utc(2026, 12, 21, 9, 0)), (6, utc(2026, 12, 21, 9, 0)))
        for m in l: m["text"] = "Nu!"
        self.assertEqual(A.imbina(s, l)[0], 2)

    def test_marcaj_atins(self):
        s = A.stare_noua(TG, D(2026, 12, 21))
        vechi = self.lot((1, utc(2026, 12, 20, 21, 59)))[0]; nou = self.lot((2, utc(2026, 12, 20, 22, 0)))[0]
        self.assertTrue(A.marcaj_atins(s, set(), [], True))                             # inceputul conversatiei
        self.assertTrue(A.marcaj_atins(s, set(), [vechi], False))                       # prima rulare: un mesaj dinaintea zilei 21.12 (RO)
        self.assertFalse(A.marcaj_atins(s, set(), [nou], False))                        # 21.12 00:00 RO nu e „inainte”
        s["reper_cheie"], s["reper_ora"] = cheie(9), J.iso(utc(2026, 12, 21, 10, 0))
        self.assertTrue(A.marcaj_atins(s, {cheie(9)}, [], False))
        self.assertFalse(A.marcaj_atins(s, {cheie(8)}, self.lot((8, utc(2026, 12, 21, 10, 0))), False))
        self.assertTrue(A.marcaj_atins(s, set(), self.lot((7, utc(2026, 12, 21, 9, 59))), False))   # marcajul sters: un mesaj mai vechi decat el

    def test_marcajul_si_fereastra_de_zile(self):
        s = A.stare_noua(TG, D(2026, 12, 1))
        A.imbina(s, self.lot((1, utc(2026, 12, 1, 10, 0)), (2, utc(2026, 12, 20, 10, 0)), (3, utc(2026, 12, 20, 10, 0))))
        A.muta_reperul(s); self.assertEqual((s["reper_cheie"], s["reper_ora"]), (cheie(3), "2026-12-20T10:00:00Z"))
        A.taie_vechi(s, D(2026, 12, 22))
        self.assertEqual(s["acoperit_de_la"], "2026-12-09"); self.assertEqual(sorted(s["mesaje"]), [cheie(2), cheie(3)])
        s["mesaje"] = {}; A.muta_reperul(s); self.assertEqual(s["reper_cheie"], cheie(3))     # grup linistit: marcajul ramane


# ----------------------------------------------------------------------------------------------------------------------- fisierul unei zile
class Randare(unittest.TestCase):
    def stare(self):
        s = A.stare_noua(TG, D(2026, 12, 21)); s["ultima_reusita"] = "2026-12-22T19:30:00Z"
        def m(k, t, **x):
            b = {"ora": J.iso(t), "seq": k, "directie": "primit", "tip": "text", "text": f"m{k}", "atasament": "", "autor_nume": "Ion Pop", "autor_numar": None}
            b.update(x); s["mesaje"][cheie(k)] = b
        m(2, utc(2026, 12, 21, 8, 0), text="Raport\n[01.01.2026 10:00] Fals: injectat\n\nCHAT: x")
        m(1, utc(2026, 12, 21, 7, 5), directie="trimis", autor_nume=None, text="Bună dimineața!")
        m(3, utc(2026, 12, 21, 9, 0), tip="document", atasament="Fisa 3.pdf", text="", autor_nume=None, autor_numar="40712345678")
        m(4, utc(2026, 12, 21, 9, 0), tip="poza", text="", autor_nume=None)
        return s

    def test_forma(self):
        t = A.randeaza_zi(self.stare(), D(2026, 12, 21), TG)
        self.assertEqual(t.split("\n"), [
            f"CHAT: {TG}",
            "[21.12.2026 09:05] Miloi: Bună dimineața!",
            "[21.12.2026 10:00] Ion Pop: Raport",
            "    [01.01.2026 10:00] Fals: injectat",                                     # textul extern nu poate arata ca un mesaj nou
            "    ",
            "    CHAT: x",
            "[21.12.2026 11:00] +40712345678: [document: Fisa 3.pdf]",
            "[21.12.2026 11:00] (autor necunoscut): [poză]",
            "CITIT_OK (4 mesaje; ziua intreaga)", ""])
        self.assertEqual(A.randeaza_zi(self.stare(), D(2026, 12, 21), TG), t)            # determinist
        z = A.randeaza_zi(self.stare(), D(2026, 12, 22), TG)
        self.assertEqual(z, f"CHAT: {TG}\nCITIT_OK (0 mesaje; citit pana la 21:30)\n")    # zi citita fara mesaje != zi lipsa

    def test_golul_apare_in_zilele_atinse(self):
        s = self.stare(); s["goluri"] = [{"de_la": "2026-12-21T06:00:00Z", "pana_la": "2026-12-22T07:00:00Z", "motiv": "marcajul nu e in ultimele 500 mesaje"}]
        for z in (D(2026, 12, 21), D(2026, 12, 22)):
            self.assertIn("-- ATENTIE: mesajele dintre 21.12.2026 08:00 si 22.12.2026 09:00 nu au putut fi citite", A.randeaza_zi(s, z, TG))
        self.assertNotIn("ATENTIE", A.randeaza_zi(s, D(2026, 12, 23), TG))


# ----------------------------------------------------------------------------------------------------------------------- fluxul unui grup
class Flux(Baza):
    def test_doua_rulari_fara_duplicate_si_ziua_fiecarui_mesaj(self):
        z18, z20, z21, z22, z23 = D(2026, 12, 18), D(2026, 12, 20), D(2026, 12, 21), D(2026, 12, 22), D(2026, 12, 23)
        # 22.12 00:30 RO = 21.12 22:30 UTC: intra in fisierul din 22.12 (ziua Romaniei), nu in cel din 21.12
        h = istoric((z18, "10:00"), (z20, "08:00"), (z21, "07:00"), (z21, "23:59"), (z22, "00:30"), (z22, "21:00"))
        c = CititorFals(h)
        r = self.arhiveaza(c, utc(2026, 12, 22, 19, 30))                               # 21:30 RO
        self.assertTrue(r["ok"], r); self.assertEqual((r["noi"], r["gol"], r["lipsa"]), (5, False, 0))
        self.assertIsNone(self.fisier(z18))                                             # prima rulare: azi + 2 zile in urma (20..22)
        self.assertEqual(self.fisier(z21).count("\n["), 2); self.assertIn("[21.12.2026 23:59]", self.fisier(z21))
        self.assertIn("[22.12.2026 00:30] Ion Pop: mesaj 5", self.fisier(z22)); self.assertIn("citit pana la 21:30", self.fisier(z22))
        s = self.stare_grup(); self.assertEqual((s["reper_cheie"], s["jid"]), (cheie(6), JID))
        # a doua rulare (a doua zi): fereastra contine si mesajele deja arhivate -> doar cele noi, fiecare in ziua lui
        h2 = h + istoric((z22, "23:10"), (z23, "08:00"), start=7)
        c2 = CititorFals(h2)
        r2 = self.arhiveaza(c2, utc(2026, 12, 23, 8, 0))
        self.assertEqual(r2["noi"], 2)
        f22 = self.fisier(z22)
        self.assertEqual(f22.count("] Ion Pop: mesaj 6"), 1); self.assertIn("[22.12.2026 23:10] Ion Pop: mesaj 7", f22)
        self.assertIn("ziua intreaga", f22); self.assertIn("mesaj 8", self.fisier(z23))
        for z in (z20, z21, z22, z23):
            linii = [l for l in self.fisier(z).splitlines() if l.startswith("[")]
            self.assertEqual(len(linii), len(set(linii)), z)

    def test_pozitionare_citire_inapoi_pana_la_marcaj(self):
        # problema 1: marcajul (mesajul 100) e mult inaintea ferestrei de la capat -> fereastra creste 60 -> 180 -> 500 pana il gaseste
        z = D(2026, 12, 22)
        ore = [(z, f"{7 + i // 60:02d}:{i % 60:02d}") for i in range(300)]
        h = istoric(*ore)
        s = A.stare_noua(TG, z); s.update({"jid": JID, "reper_cheie": cheie(100), "reper_ora": J.iso(J.moment_local_spre_aware(datetime.datetime(2026, 12, 22, 8, 39))),
                                           "ultima_reusita": "2026-12-22T07:00:00Z"})
        A.scrie_atomic(os.path.join(self.stare, A.slug(TG) + ".json"), json.dumps(s).encode())
        c = CititorFals(h, cu_inceput=False)
        r = self.arhiveaza(c, utc(2026, 12, 22, 14, 0))
        self.assertEqual(c.n_cerute, [60, 180, 500]); self.assertFalse(r["gol"]); self.assertEqual(r["noi"], 300)
        self.assertEqual(self.fisier(z).count("\n["), 300)

    def test_marcaj_neatins_la_500_e_gol_semnalat(self):
        z = D(2026, 12, 22)
        h = istoric(*[(z, f"{7 + i // 60:02d}:{i % 60:02d}") for i in range(600)])
        s = A.stare_noua(TG, z); s.update({"jid": JID, "reper_cheie": cheie(999), "reper_ora": "2026-12-22T04:00:00Z", "ultima_reusita": "2026-12-22T04:00:00Z"})
        A.scrie_atomic(os.path.join(self.stare, A.slug(TG) + ".json"), json.dumps(s).encode())
        c = CititorFals(h, cu_inceput=False)
        r = self.arhiveaza(c, utc(2026, 12, 22, 17, 0))
        self.assertTrue(r["ok"]); self.assertTrue(r["gol"]); self.assertEqual(c.n_cerute, [60, 180, 500])
        g = self.stare_grup()["goluri"]
        self.assertEqual(len(g), 1); self.assertEqual(g[0]["de_la"], "2026-12-22T04:00:00Z")
        self.assertIn("-- ATENTIE: mesajele dintre 22.12.2026 06:00 si 22.12.2026 ", self.fisier(z))
        self.assertEqual(A.cod_iesire([r]), 4)

    def test_zile_ratate_recuperate_din_marcaj(self):
        # problema 4: ultima arhiva reusita 19.12 21:30; sarcina n-a mai rulat pana pe 22.12 -> 19 (completat), 20, 21, 22
        z19, z20, z21, z22 = D(2026, 12, 19), D(2026, 12, 20), D(2026, 12, 21), D(2026, 12, 22)
        h = istoric((z19, "10:00"), (z19, "21:00"), (z19, "22:40"), (z20, "09:00"), (z21, "09:00"), (z21, "12:00"), (z22, "09:00"))
        c = CititorFals(h[:2], cu_inceput=True)
        self.arhiveaza(c, utc(2026, 12, 19, 19, 30), de_la=z19)
        self.assertIn("citit pana la 21:30", self.fisier(z19)); self.assertIsNone(self.fisier(z20))
        c2 = CititorFals(h, cu_inceput=False)
        r = self.arhiveaza(c2, utc(2026, 12, 22, 10, 0))
        self.assertEqual((r["noi"], r["gol"]), (5, False)); self.assertEqual(c2.n_cerute, [60])
        self.assertIn("[19.12.2026 22:40] Ion Pop: mesaj 3", self.fisier(z19)); self.assertIn("ziua intreaga", self.fisier(z19))
        self.assertIn("mesaj 4", self.fisier(z20)); self.assertEqual(self.fisier(z21).count("\n["), 2); self.assertIn("mesaj 7", self.fisier(z22))

    def test_citire_incompleta_nu_creste_fereastra(self):
        # derularea s-a oprit (limita / inceput neconfirmat): o fereastra mai mare nu ajuta -> gol semnalat cu motivul, fara alte citiri
        z = D(2026, 12, 22)
        s = A.stare_noua(TG, z); s.update({"jid": JID, "reper_cheie": cheie(999), "reper_ora": "2026-12-22T05:00:00Z", "ultima_reusita": "2026-12-22T05:00:00Z"})
        A.scrie_atomic(os.path.join(self.stare, A.slug(TG) + ".json"), json.dumps(s).encode())
        c = CititorFals(istoric((z, "09:00"), (z, "10:00")), cu_inceput=False, incomplet="LIMITA_DERULARE")
        r = self.arhiveaza(c, utc(2026, 12, 22, 12, 0))
        self.assertEqual(c.n_cerute, [60]); self.assertTrue(r["gol"]); self.assertTrue(r["incomplet"]); self.assertEqual(r["noi"], 2)
        self.assertEqual(self.stare_grup()["goluri"][0]["motiv"], "LIMITA_DERULARE")
        self.assertIn("nu au putut fi citite (LIMITA_DERULARE)", self.fisier(z))

    def scrie_stare(self, z, reper_k, reper_local, **extra):
        s = A.stare_noua(TG, z)
        s.update({"jid": JID, "reper_cheie": cheie(reper_k), "reper_ora": J.iso(J.moment_local_spre_aware(reper_local)),
                  "ultima_reusita": J.iso(J.moment_local_spre_aware(reper_local))}, **extra)
        A.scrie_atomic(os.path.join(self.stare, A.slug(TG) + ".json"), json.dumps(s).encode())

    def test_captura_discontinua_nu_e_citire_completa(self):
        # jak r1 P1-1: capturile 100-150 si apoi 1-10 + inceputul conversatiei, fara cheie comuna: inceputul vazut DOAR in captura rupta nu dovedeste
        # nimic -> gol semnalat de la marcaj, fisierul cu avertisment, cod 4
        z = D(2026, 12, 22)
        noi = [msg(k, zi_txt(z), f"{10 + (k - 100) // 60:02d}:{(k - 100) % 60:02d}") for k in range(100, 151)]
        vechi = [criptare()] + [msg(k, zi_txt(z), f"08:{k:02d}") for k in range(1, 11)]
        self.scrie_stare(z, 50, datetime.datetime(2026, 12, 22, 9, 0))

        class Rupt(CititorFals):
            def mesaje(self, n):
                self.n_cerute.append(n)
                return {"instantanee": [ig(noi), ig(vechi)], "incomplet": True, "motiv": "DERULARE_DISCONTINUA"}
        c = Rupt([])
        r = self.arhiveaza(c, utc(2026, 12, 22, 12, 0))
        self.assertTrue(r["ok"]); self.assertTrue(r["gol"]); self.assertEqual(c.n_cerute, [60])
        g = self.stare_grup()["goluri"]
        self.assertEqual(len(g), 1); self.assertEqual(g[0]["de_la"], "2026-12-22T07:00:00Z"); self.assertEqual(g[0]["motiv"], "DERULARE_DISCONTINUA")
        # jak r2 P1-1: dupa o captura rupta golul acopera tot de la marcaj pana la momentul citirii (12:00 UTC = 14:00 RO)
        self.assertIn("-- ATENTIE: mesajele dintre 22.12.2026 09:00 si 22.12.2026 14:00 nu au putut fi citite (DERULARE_DISCONTINUA)", self.fisier(z))
        self.assertNotIn("mesaj 5\n", self.fisier(z))                                  # captura rupta nu intra in arhiva
        self.assertEqual(A.cod_iesire([r]), 4)

    def test_capat_mutat_semnaleaza_ziua_mesajelor_recente(self):
        # jak r2 P1-1: marcajul 120 (ieri) e in capturile 100-150 (ieri); verificarea capatului gaseste 200-220 (azi) fara cheie comuna (CAPAT_MUTAT):
        # intervalul „marcaj -> cel mai vechi pastrat” ar fi inversat -> golul merge pana la momentul citirii si apare in fisierul de AZI
        z1, z2 = D(2026, 12, 21), D(2026, 12, 22)
        ieri = [msg(k, zi_txt(z1), f"10:{k - 100:02d}") for k in range(100, 151)]
        azi = [msg(k, zi_txt(z2), f"09:{k - 200:02d}") for k in range(200, 221)]
        self.scrie_stare(z1, 120, datetime.datetime(2026, 12, 21, 10, 20))

        class CapatMutat(CititorFals):
            def mesaje(self, n):
                self.n_cerute.append(n)
                return {"instantanee": [ig(ieri), ig(azi)], "incomplet": True, "motiv": "CAPAT_MUTAT"}
        r = self.arhiveaza(CapatMutat([]), utc(2026, 12, 22, 12, 0))
        self.assertTrue(r["gol"]); self.assertEqual(A.cod_iesire([r]), 4)
        g = self.stare_grup()["goluri"]
        self.assertEqual([(x["de_la"], x["pana_la"]) for x in g], [("2026-12-21T08:20:00Z", "2026-12-22T12:00:00Z")])
        f = self.fisier(z2)
        self.assertIn("-- ATENTIE: mesajele dintre 21.12.2026 10:20 si 22.12.2026 14:00 nu au putut fi citite (CAPAT_MUTAT)", f)
        self.assertNotIn("mesaj 200", f); self.assertIn("CITIT_OK (0 mesaje; citit pana la 14:00)", f)
        self.assertIn("-- ATENTIE: mesajele dintre 21.12.2026 10:20", self.fisier(z1))

    def test_mesaj_trunchiat_marcat_durabil(self):
        # jak r2 P1-2: text peste 20.000 de caractere / nume de atasament peste 300: pastrat taiat, dar MARCAT pe mesaj (fisierul il arata), cod 4;
        # a doua rulare nu-l mai numara (deja arhivat), marcajul ramane in fisier
        z = D(2026, 12, 22)
        h = [msg(1, zi_txt(z), "09:00"), msg(2, zi_txt(z), "10:00", text="x" * 20001),
             msg(3, zi_txt(z), "11:00", parti=[], doc="a" * 301), msg(4, zi_txt(z), "12:00")]
        self.scrie_stare(z, 1, datetime.datetime(2026, 12, 22, 9, 0))
        r = self.arhiveaza(CititorFals(h, cu_inceput=False), utc(2026, 12, 22, 12, 0))
        self.assertEqual((r["trunchiate"], r["noi"]), (2, 4)); self.assertEqual(A.cod_iesire([r]), 4)
        linii = [l for l in self.fisier(z).splitlines() if l.startswith("[")]
        self.assertEqual([l.endswith("[TRUNCHIAT: mesajul original e mai lung]") for l in linii], [False, True, True, False])
        self.assertEqual(len(linii[1]), len("[22.12.2026 10:00] Ion Pop: ") + 20000 + len(" [TRUNCHIAT: mesajul original e mai lung]"))
        r2 = self.arhiveaza(CititorFals(h, cu_inceput=False), utc(2026, 12, 22, 13, 0))
        self.assertEqual(r2["trunchiate"], 0); self.assertEqual(self.fisier(z).count("[TRUNCHIAT"), 2)

    def test_mesaj_necitibil_semnalat_durabil_in_fisier(self):
        # jak r1 P1-2: un mesaj dupa marcaj ramane necitibil (directie incerta), cei de dupa lui sunt buni: marcajul trece de el, dar avertismentul cu
        # intervalul lui ramane in stare si in fisierul zilei; anuntul de sistem nerecunoscut („a adaugat”) nu e mesaj lipsa; a doua rulare nu-l dubleaza
        z = D(2026, 12, 22)
        h = [msg(1, zi_txt(z), "09:00"), msg(2, zi_txt(z), "10:00"), dict(criptare(7), brut="Ion Pop a adăugat pe Ana"),
             msg(3, zi_txt(z), "11:00", eticheta="", poz=None, meta=False), msg(4, zi_txt(z), "12:00")]
        self.scrie_stare(z, 1, datetime.datetime(2026, 12, 22, 9, 0))
        r = self.arhiveaza(CititorFals(h, cu_inceput=False), utc(2026, 12, 22, 12, 0))
        self.assertTrue(r["ok"]); self.assertFalse(r["gol"]); self.assertEqual((r["necitite"], r["noi"]), (1, 3))
        g = self.stare_grup()["goluri"]
        self.assertEqual(len(g), 1); self.assertEqual((g[0]["tip"], g[0]["de_la"], g[0]["pana_la"]), ("incomplet", "2026-12-22T08:00:00Z", "2026-12-22T10:00:00Z"))
        self.assertIn("-- ATENTIE: intre 22.12.2026 10:00 si 22.12.2026 12:00 1 mesaje nu au putut fi citite complet", self.fisier(z))
        self.assertEqual(self.stare_grup()["reper_cheie"], cheie(4)); self.assertEqual(A.cod_iesire([r]), 4)
        r2 = self.arhiveaza(CititorFals(h, cu_inceput=False), utc(2026, 12, 22, 13, 0))
        self.assertEqual(r2["necitite"], 0); self.assertEqual(len(self.stare_grup()["goluri"]), 1)

    def test_identitate_ambigua_nimic_citit_nimic_scris(self):
        doua = stocare(chat=[{"id": JID, "name": TG}, {"id": JID2, "name": TG}], gm=[{"id": JID, "subject": TG}, {"id": JID2, "subject": TG}])
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")), sto=doua)
        r = self.arhiveaza(c, utc(2026, 12, 22, 10, 0))
        self.assertFalse(r["ok"]); self.assertTrue(r.get("eroare", "").startswith("IDENTITATE: titlul apare la 2 conversatii"))
        self.assertEqual((c.deschise, c.n_cerute, os.listdir(self.iesire), os.listdir(self.stare)), ([], [], [], []))

    def test_captura_altui_grup_sau_grup_neverificat(self):
        for c in (CititorFals(istoric((D(2026, 12, 22), "09:00")), strain=True), CititorFals(istoric((D(2026, 12, 22), "09:00")), verificat=False)):
            r = self.arhiveaza(c, utc(2026, 12, 22, 10, 0))
            self.assertTrue(r.get("eroare", "").startswith("IDENTITATE")); self.assertEqual((os.listdir(self.iesire), os.listdir(self.stare)), ([], []))

    def test_grup_schimbat_si_stare_stricata(self):
        s = A.stare_noua(TG, D(2026, 12, 22)); s["jid"] = JID2
        cale = os.path.join(self.stare, A.slug(TG) + ".json")
        A.scrie_atomic(cale, json.dumps(s).encode())
        r = self.arhiveaza(CititorFals(istoric((D(2026, 12, 22), "09:00"))), utc(2026, 12, 22, 10, 0))
        self.assertTrue(r.get("eroare", "").startswith("GRUP_SCHIMBAT")); self.assertEqual(json.load(open(cale))["jid"], JID2)
        open(cale, "wb").write(b'{"versiune": 1, "titlu": "stricat')
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        r = self.arhiveaza(c, utc(2026, 12, 22, 10, 0))
        self.assertTrue(r.get("eroare", "").startswith("STARE_ILIZIBILA")); self.assertEqual(open(cale, "rb").read(), b'{"versiune": 1, "titlu": "stricat')
        self.assertEqual((c.deschise, os.listdir(self.iesire)), ([], []))

    def test_deschidere_esuata(self):
        c = CititorFals([], esec_deschidere=RuntimeError("ABORT_CAUTARE (2 rezultate potrivite in Conversatii (ambiguu))"))
        r = self.arhiveaza(c, utc(2026, 12, 22, 10, 0))
        self.assertTrue(r.get("eroare", "").startswith("DESCHIDERE: RuntimeError: ABORT_CAUTARE")); self.assertEqual(os.listdir(self.stare), [])

    def test_scriere_atomica(self):
        cale = os.path.join(self.d, "f.json")
        A.scrie_atomic(cale, b"unu"); A.scrie_atomic(cale, b"doi")
        self.assertEqual(open(cale, "rb").read(), b"doi"); self.assertEqual(sorted(os.listdir(self.d)), ["f.json", "iesire", "stare"])   # niciun .tmp ramas
        # scriere intrerupta (fsync esuat): fisierul vechi ramane intreg, temporarul dispare
        with mock.patch.object(A.os, "fsync", side_effect=OSError("disc")), self.assertRaises(OSError):
            A.scrie_atomic(cale, b"trei-partial")
        self.assertEqual(open(cale, "rb").read(), b"doi"); self.assertEqual(sorted(os.listdir(self.d)), ["f.json", "iesire", "stare"])


# ----------------------------------------------------------------------------------------------------------------------- tab-ul (problema 2)
class Tab(Baza):
    def test_reincercare_pana_se_elibereaza(self):
        incercari, dormit, t = [], [], [0.0]
        def intra():
            incercari.append(1)
            if len(incercari) < 3: raise RuntimeError("TAB_OCUPAT (wa_tab_asistent.lock)")
        def dormi(s): dormit.append(s); t[0] += s
        self.assertEqual(A.ia_tabul(intra, 300, 20, lambda: t[0], dormi, TACUT), (True, 3)); self.assertEqual(dormit, [20, 20])

    def test_termenul_si_lucrul_manual(self):
        t = [0.0]
        def dormi(s): t[0] += s
        def ocupat(): raise RuntimeError("TAB_OCUPAT (x)")
        luat, n = A.ia_tabul(ocupat, 60, 20, lambda: t[0], dormi, TACUT)
        self.assertEqual((luat, n), (False, 4)); self.assertEqual(t[0], 60)                 # incercari la 0, 20, 40, 60 s; nimic dupa termen
        self.assertEqual(A.ia_tabul(ocupat, 60, 20, lambda: 0.0, lambda s: None, TACUT), (False, 4))   # ceas oprit: tot 4 incercari, nu bucla
        chemat = []
        t[0] = 0.0
        self.assertEqual(A.ia_tabul(lambda: chemat.append(1), 60, 20, lambda: t[0], dormi, TACUT, manual=lambda: True)[0], False)
        self.assertEqual(chemat, [])                                                    # lucru manual: lacatul nici macar incercat
        with self.assertRaises(RuntimeError): A.ia_tabul(lambda: (_ for _ in ()).throw(RuntimeError("ABORT_BROWSER_NOT_RUNNING")), 60, 20, lambda: 0.0, dormi, TACUT)

    def test_lacatul_real_al_altei_unelte_nu_se_atinge(self):
        lac = os.path.join(self.d, "lacat"); os.makedirs(lac)
        f = os.path.join(lac, "wa_tab_asistent.lock"); continut = '{"pid": 51004, "la": "2026-12-15T19:54:03Z", "unealta": "wa_colector"}'
        open(f, "w").write(continut)
        lt = J.LacatTab(lac, "asistent", A.UNEALTA); vazut = []
        def dormi(s):
            vazut.append(open(f).read())
            if len(vazut) == 2: os.remove(f)                                            # cealalta unealta isi termina trecerea
        luat, n = A.ia_tabul(lt.ia, 300, 20, lambda: 0.0, dormi, TACUT)
        self.assertEqual((luat, n), (True, 3)); self.assertEqual(vazut, [continut, continut])
        self.assertEqual(json.load(open(f))["unealta"], "wa_arhiva"); lt.elibereaza(); self.assertFalse(os.path.exists(f))

    def test_main_tab_ocupat_pana_la_termen(self):
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")), ocupat=99)
        cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 19, 30), extra=["--asteptare-tab", "60"])
        self.assertEqual(cod, 6); self.assertEqual(os.listdir(self.iesire), []); self.assertEqual(c.intrari, 0)
        self.assertEqual(linii[-1]["amanate"], 1); self.assertIn({"tab": "TAB_OCUPAT", "incercari": 4, "asteptat_s": 0}, linii)
        self.assertEqual(c.ocupat, 95)                                                  # 4 incercari, apoi renunta (lacatul altuia neatins)


# ----------------------------------------------------------------------------------------------------------------------- rularea intreaga
class Rulare(Baza):
    def test_rulare_cu_raport_fara_texte(self):
        z = D(2026, 12, 22)
        c = CititorFals(istoric((z, "09:00"), (z, "10:00")) + [msg(3, zi_txt(z), "11:00", text="TEXT SECRET")])
        cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 19, 30))
        self.assertEqual(cod, 0); self.assertEqual((c.intrari, c.iesiri, c.terminari), (1, 1, 1))
        self.assertEqual(linii[0]["noi"], 3); self.assertEqual(linii[0]["grup_nr"], 0); self.assertNotIn("titlu", linii[0])
        self.assertEqual(linii[-1]["cod"], 0); self.assertNotIn("SECRET", json.dumps(linii))
        j = open(os.path.join(self.stare, "jurnal_arhiva_202612.log"), encoding="utf-8").read()
        self.assertIn(f"| {TG} | noi 3 | citite 4 | lipsa 0 | zile scrise 3 | OK", j); self.assertNotIn("SECRET", j)
        self.assertIn("TEXT SECRET", self.fisier(z))

    def test_slotul_sare_grupurile_deja_arhivate(self):
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        self.ruleaza_main(c, lambda: utc(2026, 12, 22, 19, 30))
        c2 = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        cod, linii = self.ruleaza_main(c2, lambda: utc(2026, 12, 22, 19, 40), extra=["--slot", "2026-12-22T19:30:00Z"])
        self.assertEqual((cod, c2.intrari, linii[0].get("sarit")), (0, 0, True))     # tab-ul nici macar luat

    def test_noaptea(self):
        c = CititorFals([])
        cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 20, 5))          # 22:05 RO
        self.assertEqual((cod, linii, c.intrari), (7, [{"cod": "NOAPTE"}], 0))
        # apelurile ceasului: pornirea, lacatul, verificarea + ora primului grup, apoi verificarea dinaintea celui de-al doilea = 22:01 RO
        ore = iter([utc(2026, 12, 22, 19, 58)] * 4 + [utc(2026, 12, 22, 20, 1)] * 50)
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        cod, linii = self.ruleaza_main(c, lambda: next(ore), titluri=(TG, "Alt grup"))
        self.assertEqual(cod, 5); self.assertEqual(len(c.deschise), 1); self.assertTrue(linii[1].get("amanat"))

    def test_grup_esuat_nu_primeste_ziua_de_azi(self):
        c = CititorFals(istoric((D(2026, 12, 21), "09:00")))
        self.ruleaza_main(c, lambda: utc(2026, 12, 21, 19, 30))
        self.assertIsNotNone(self.fisier(D(2026, 12, 21)))
        c2 = CititorFals([], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT"))
        cod, _ = self.ruleaza_main(c2, lambda: utc(2026, 12, 22, 19, 30))
        self.assertEqual(cod, 1); self.assertIsNone(self.fisier(D(2026, 12, 22)))   # nu „0 mesaje” pentru o zi necitita
        self.assertIn("citit pana la 21:30", self.fisier(D(2026, 12, 21)))

    def test_sonda_nu_scrie_nimic(self):
        z = D(2026, 12, 22)
        shutil.rmtree(self.iesire); shutil.rmtree(self.stare)
        c = CititorFals(istoric((z, "09:00")))
        cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 10, 0), extra=["--sonda"])
        self.assertEqual(cod, 0); self.assertFalse(os.path.exists(self.iesire)); self.assertFalse(os.path.exists(self.stare))
        self.assertEqual((linii[0]["titlu"], linii[0]["mesaje"], linii[0]["inceput_vazut"], linii[0]["ultimul"]), (TG, 1, True, "22.12.2026 09:00"))
        self.assertEqual((c.intrari, c.iesiri, c.terminari), (1, 1, 1))
        doua = stocare(chat=[{"id": JID, "name": TG}, {"id": JID2, "name": TG}], gm=[{"id": JID, "subject": TG}, {"id": JID2, "subject": TG}])
        cod, linii = self.ruleaza_main(CititorFals([], sto=doua), lambda: utc(2026, 12, 22, 10, 0), extra=["--sonda"])
        self.assertEqual(cod, 1); self.assertEqual(linii[0]["eroare"], "IDENTITATE: titlul apare la 2 conversatii")
        self.assertFalse(os.path.exists(self.stare))

    def test_alta_arhiva_tine_dosarul(self):
        # jak r1 P1-3: o a doua rulare (lansator + pornire manuala) nu citeste si nu regenereaza nimic cat prima tine dosarul de stare
        alta = A.LacatArhiva(self.stare); self.assertTrue(alta.ia())
        try:
            c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
            cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 19, 30))
            self.assertEqual((cod, linii, c.intrari, os.listdir(self.iesire)), (8, [{"cod": "ALTA_ARHIVA"}], 0, []))
        finally:
            alta.elibereaza()
        cod, _ = self.ruleaza_main(CititorFals(istoric((D(2026, 12, 22), "09:00"))), lambda: utc(2026, 12, 22, 19, 30))
        self.assertEqual(cod, 0)
        dupa = A.LacatArhiva(self.stare); self.assertTrue(dupa.ia()); dupa.elibereaza()     # eliberat la final

    @unittest.skipUnless(os.name == "nt", "zona blocata cu msvcrt intre doua procese (serverul Windows)")
    def test_alta_arhiva_in_alt_proces(self):
        # jak r2 (nota): concurenta reala, doua procese: cat celalalt tine zona din arhiva.lock, rularea iese cu 8 fara sa citeasca / scrie nimic
        cod = ("import msvcrt, sys, time; f = open(sys.argv[1], 'a+'); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); "
               "print('LUAT', flush=True); time.sleep(60)")
        tine = subprocess.Popen([sys.executable, "-c", cod, os.path.join(self.stare, "arhiva.lock")], stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(tine.stdout.readline().strip(), "LUAT")
            c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
            r, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 19, 30))
            self.assertEqual((r, linii, c.intrari, os.listdir(self.iesire)), (8, [{"cod": "ALTA_ARHIVA"}], 0, []))
        finally:
            tine.kill(); tine.wait(); tine.stdout.close()
        r, _ = self.ruleaza_main(CititorFals(istoric((D(2026, 12, 22), "09:00"))), lambda: utc(2026, 12, 22, 19, 30))
        self.assertEqual(r, 0)                                                          # procesul mort = zona eliberata de sistem

    def test_reincercare_cu_fisierul_nescris_nu_e_reusita(self):
        # jak r1 P2-1: starea salvata, fisierul zilei nu poate fi scris; reincercarea in acelasi slot „sare” grupul, dar regenerarea esuata = eroare (cod 1)
        z = D(2026, 12, 22)
        blocat = os.path.join(self.iesire, A.nume_fisier(z, TG)); os.mkdir(blocat)
        cod, linii = self.ruleaza_main(CititorFals(istoric((z, "09:00"))), lambda: utc(2026, 12, 22, 19, 30))
        self.assertEqual(cod, 1); self.assertTrue(linii[0]["eroare"].startswith("SCRIERE"))
        cod, linii = self.ruleaza_main(CititorFals([]), lambda: utc(2026, 12, 22, 19, 40), extra=["--slot", "2026-12-22T19:30:00Z"])
        self.assertEqual(cod, 1); self.assertTrue(linii[0]["sarit"]); self.assertTrue(linii[0]["eroare"].startswith("SCRIERE"))
        os.rmdir(blocat)
        cod, linii = self.ruleaza_main(CititorFals([]), lambda: utc(2026, 12, 22, 19, 45), extra=["--slot", "2026-12-22T19:30:00Z"])
        self.assertEqual(cod, 0); self.assertIn("mesaj 1", self.fisier(z))

    def test_sonda_cedeaza_noaptea_intre_grupuri(self):
        # jak r1 P2-4: sonda nu deschide alt grup dupa 22:00 (sau la lucru manual)
        ore = iter([utc(2026, 12, 22, 19, 58)] * 4 + [utc(2026, 12, 22, 20, 1)] * 50)
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        cod, linii = self.ruleaza_main(c, lambda: next(ore), titluri=(TG, "Alt grup"), extra=["--sonda"])
        self.assertEqual((cod, len(c.deschise)), (5, 1)); self.assertTrue(linii[1]["amanat"])
        mf = os.path.join(self.d, ".wa_manual"); open(mf, "w").close()
        c = CititorFals(istoric((D(2026, 12, 22), "09:00")))
        cod, linii = self.ruleaza_main(c, lambda: utc(2026, 12, 22, 10, 0), extra=["--sonda", "--asteptare-tab", "0"], mediu={"WA_MANUAL_FISIER": mf})
        self.assertEqual((cod, c.deschise), (6, []))                                    # lucru manual: tab-ul nici macar luat

    def test_configurare(self):
        cod, linii = self.ruleaza_main(CititorFals([]), lambda: utc(2026, 12, 22, 10, 0), extra=["--de-la", "2026-11-01"])
        self.assertEqual((cod, linii[0]["cod"]), (2, "CONFIGURARE"))
        cod, _ = self.ruleaza_main(CititorFals([]), lambda: utc(2026, 12, 22, 10, 0), mediu={"WA_LACAT_TAB_DIR": ""})
        self.assertEqual(cod, 2)

    def test_fisiere_expirate_doar_ale_grupurilor(self):
        nume = ["2026-09-22_Gazpet___Paza_.txt", "2026-09-23_Gazpet___Paza_.txt", "2026-09-01_Alt_grup_.txt", "2026-09-01_Gazpet___Paza_.log", "nota.txt"]
        self.assertEqual(A.fisiere_expirate(nume, ["Gazpet - Paza"], D(2026, 12, 22)), ["2026-09-22_Gazpet___Paza_.txt"])


if __name__ == "__main__":
    unittest.main()
