# Teste pentru grupurile din colector + intervale (20270216a; fara WhatsApp, fara BD): intervalele din scripts/wa/wa_intervale.json, alegerea conversatiilor
# unei treceri (grupurile mereu, persoanele la 25 de minute), autorul unui mesaj de grup (din data-pre-plain-text / eticheta, numar afisat, curatare), directia
# intr-un grup (fara „straina”), identitatea grupului (stocarea WhatsApp Web: titlul unic + id-ul; „Info grup” in fiecare instantaneu), cititorul real pe o
# pagina falsa (deschiderea prin cautarea titlului, fara navigare), colectarea cap-coada cu autorul in lot, validarile din wa_jurnal (autor, lista, DSN).
# Fixture-urile sunt SINTETICE (forma reala presupusa; forma DOM a „Info grup” e NESONDATA: docs/wa/CONTINUITATE_WHATSAPP.md §3.4).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C
from test_wa_colector import FakeBaza, FakePage, rand, criptare, cheie, inst, ACUM, NUMAR, T, LISTA, TACUT, EU

TG = "Grup  de proba - Lot1"                                          # titlul EXACT (doua spatii pastrate)
NBSP = chr(0xA0)
TGN = TG.replace("  ", NBSP * 2)                                     # forma reala din title-ul rezultatului cautarii / antet (24.12.2026): doua NBSP
TG1 = TG.replace("  ", " ")                                          # acelasi titlu cu un singur spatiu
JID = "120363000000000001@g.us"
MARCAJ = "Grup " + chr(0xB7) + " 12 membri"
PANOU_G = [TG, MARCAJ, "Creat de cineva"]
GRUP = {"contact_id": 7, "cont": "asistent", "tip": "grup", "employee_id": None, "eticheta_wa": TG, "numar": None, "grup_jid": JID, "fire_deschise": 1,
        "reper_cheie": None, "reper_ora": None, "secunde_de_la_colectare": None}


def rg(k, autor="Ion Pop", out=False, **extra):
    """Un mesaj de GRUP incarcat: primit = eticheta „<autor>:” + data-pre-plain-text cu autorul + bula la stanga; trimis = bifele + bula la dreapta."""
    baza = {"pre": f"[10:{k % 60:02d}, 06.12.2026] {EU if out else autor}: ", "eticheta": "" if out else f"{autor}:"}
    baza.update(extra)
    return rand(k, out=out, **baza)


def ig(randuri, titlu=TG, panou_grup=None, panou=True, panou_grup_brut=None):
    """Instantaneu de grup; panou_grup = textele BRUTE ale frunzelor (titlul), panou_grup_brut (marcajul) = aceleasi daca nu sunt date separat — ca la
    extractor dupa jak #1503 r1 (frunzele scurte, brute, in ambele liste; compusele doar in panou_grup_brut)."""
    pg = PANOU_G if panou_grup is None else panou_grup
    return {"titlu": titlu, "panou": panou, "numere": [], "panou_grup": pg, "panou_grup_brut": pg if panou_grup_brut is None else panou_grup_brut, "randuri": randuri}


def gp(texte, titlu, brute=0):
    """grup_din_panou cu aceleasi texte in ambele liste (implicit; forma extractorului pentru frunze)."""
    return C.grup_din_panou(texte, titlu, texte if brute == 0 else brute)


def stocare(chat=None, contact=None, gm=None):
    chat = chat if chat is not None else [{"id": JID, "name": TG}, {"id": "40710000001@c.us", "name": None}]
    return {"chat": chat, "contact": contact if contact is not None else [{"id": "40710000001@c.us", "name": "Contact Unu", "phoneNumber": "40710000001@c.us"}],
            "gm": gm if gm is not None else [{"id": JID, "subject": TG}], "propriu": '"40799999999:1@s.whatsapp.net"'}


class Intervale(unittest.TestCase):
    def scrie(self, d):
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8"); json.dump(d, f); f.close(); return f.name

    def test_fisierul_din_repo(self):
        self.assertEqual(C.citeste_intervale(), {"grupuri_min": 10, "persoane_min": 25, "toleranta_s": 60})

    def test_forma_stricta(self):
        bun = {"grupuri_min": 10, "persoane_min": 25, "toleranta_s": 60}
        self.assertEqual(C.citeste_intervale(self.scrie(dict(bun, descriere="x"))), bun)
        for rau in ({"grupuri_min": 10, "persoane_min": 25}, dict(bun, alt=1), dict(bun, persoane_min=4), dict(bun, persoane_min=241), dict(bun, grupuri_min=True),
                    dict(bun, toleranta_s=-1), dict(bun, persoane_min="25"), dict(bun, grupuri_min=10.0), [], "x"):
            with self.subTest(rau=rau), self.assertRaises(RuntimeError): C.citeste_intervale(self.scrie(rau))
        with self.assertRaises(RuntimeError): C.citeste_intervale(os.path.join(tempfile.gettempdir(), "nu_exista_wa_intervale.json"))
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False); f.write("{nu e json"); f.close()
        with self.assertRaises(RuntimeError): C.citeste_intervale(f.name)

    def test_de_colectat(self):
        iv = {"grupuri_min": 10, "persoane_min": 25, "toleranta_s": 60}
        p = lambda i, s: dict(LISTA[0], contact_id=i, secunde_de_la_colectare=s)
        g = lambda i, s: dict(GRUP, contact_id=i, secunde_de_la_colectare=s)
        lista = [p(1, None), p(2, 1439), p(3, 1440), p(4, 3000), g(5, 30), p(6, "x"), g(7, None), p(8, True)]
        alese, sarite = C.de_colectat(lista, iv)
        # grupurile intai (si cel citit acum 30 s), apoi persoanele: niciodata colectata / prag exact 25 min - 60 s / peste / forma necunoscuta
        self.assertEqual([r["contact_id"] for r in alese], [5, 7, 1, 3, 4, 6, 8]); self.assertEqual([r["contact_id"] for r in sarite], [2])

    def test_pragul_efectiv_si_cadenta(self):
        """Jakarinos #1357 r1 (nota): pragul efectiv al persoanelor = persoane_min * 60 - toleranta_s = 24 min cu fisierul din repo (documentat in
        wa_intervale.json / README). Cu task-ul la 10 min, o persoana e citita la a TREIA trecere (~30 min), grupurile la fiecare."""
        iv = C.citeste_intervale()
        prag = iv["persoane_min"] * 60 - iv["toleranta_s"]
        self.assertEqual(prag, 24 * 60)
        p = lambda s: dict(LISTA[0], contact_id=1, secunde_de_la_colectare=s)
        self.assertEqual(len(C.de_colectat([p(prag - 1)], iv)[1]), 1); self.assertEqual(len(C.de_colectat([p(prag)], iv)[0]), 1)
        # trecerile la 0, 10, 20, 30, ... minute (+ 20 s intarzierea task-ului); persoana colectata la prima (secundele = de la ultima ei colectare)
        ultima, citite = None, []
        for k in range(7):
            t = k * iv["grupuri_min"] * 60 + 20
            alese, _ = C.de_colectat([p(None if ultima is None else t - ultima), dict(GRUP, contact_id=9, secunde_de_la_colectare=600)], iv)
            if any(r["contact_id"] == 1 for r in alese): ultima = t; citite.append(k)
            self.assertTrue(any(r["contact_id"] == 9 for r in alese))
        self.assertEqual(citite, [0, 3, 6])

    def test_trecerea_cu_intervale(self):
        lista = [dict(LISTA[0], secunde_de_la_colectare=600), dict(GRUP)]
        b = FakeBaza(lista=lista)
        c = CititorGrupFals([rg(1)])
        t = C.o_trecere(b, {"asistent": c}, n=40, log=TACUT, intervale={"grupuri_min": 10, "persoane_min": 25, "toleranta_s": 60})
        self.assertEqual(t["sarite"], 1); self.assertEqual(len(t["rezultate"]), 1); self.assertTrue(t["rezultate"][0]["grup"])
        self.assertEqual(c.deschise_grup, [("asistent", TG, JID)]); self.assertEqual(c.deschise, [])
        self.assertEqual(b.functii()[:2], ["wa.srv_lacate_expirate", "wa.srv_lista_colectare"])
        self.assertEqual(C.cod_iesire(t), 0); self.assertTrue(t["rezultate"][0]["ok"])
        t2 = C.o_trecere(FakeBaza(lista=lista), {"asistent": CititorGrupFals([rg(1)])}, n=40, log=TACUT)
        self.assertEqual((t2["sarite"], len(t2["rezultate"])), (0, 2))       # fara intervale = toate

    def test_lista_invalida_e_eroare_de_bd(self):
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0], tip="canal")]), {}, log=TACUT)
        self.assertFalse(t["lista_ok"]); self.assertEqual(C.cod_iesire(t), 3)
        t = C.o_trecere(FakeBaza(lista=[{k: v for k, v in LISTA[0].items() if k != "tip"}]), {}, log=TACUT)
        self.assertFalse(t["lista_ok"])


class Autor(unittest.TestCase):
    def test_din_pre_si_din_eticheta(self):
        self.assertEqual(C.autor_din_rand(rg(1, "Ion  Pop")), ("Ion  Pop", None))
        self.assertEqual(C.autor_din_rand(rg(1, "Ion Pop", pre="")), ("Ion Pop", None))                       # media: doar eticheta
        self.assertEqual(C.autor_din_rand(rg(1, "Ion Pop", pre="", eticheta="")), (None, None))               # mijlocul unei serii: necunoscut
        self.assertEqual(C.autor_din_rand(rg(1, "+40 712 345 678")), (None, "40712345678"))                   # contact nesalvat: numarul
        self.assertEqual(C.autor_din_rand(rg(1, chr(0x202A) + "+40 712 345 678" + chr(0x202C))), (None, "40712345678"))
        self.assertEqual(C.autor_din_rand(rg(1, "Ana" + chr(7) + chr(0x200B) + "Maria")), ("AnaMaria", None))   # control / zero-width scoase
        self.assertEqual(C.autor_din_rand(rg(1, "x" * 101)), (None, None))                                    # peste limita: necunoscut, nu taiat
        self.assertEqual(C.autor_din_rand(rg(1, "x" * 100))[0], "x" * 100)
        self.assertEqual(C.autor_din_rand(rand(1, pre="", eticheta="Tu:")), (None, None))
        self.assertEqual(C.autor_din_rand(rg(1, "123")), ("123", None))                                       # cifre scurte = nume, nu numar
        self.assertEqual(C.autor_din_rand(None), (None, None))


class ClasificareGrup(unittest.TestCase):
    def test_alt_expeditor_nu_e_strain_in_grup(self):
        cat, m, s, k = C.clasifica_rand(rg(5, "Ion Pop"), TG, grup=True)
        self.assertEqual((cat, m["directie"], m["autor_nume"], k), ("persistabile", "primit", "Ion Pop", cheie(5))); self.assertNotIn("autor_numar", m)
        self.assertEqual(C.clasifica_rand(rg(5, "Ion Pop"), TG)[0], "straina")                                # aceeasi forma intr-o conversatie 1:1
        cat, m, s, k = C.clasifica_rand(rg(6, out=True), TG, grup=True)
        self.assertEqual((cat, m["directie"]), ("persistabile", "trimis")); self.assertNotIn("autor_nume", m); self.assertFalse(s["autor_necunoscut"])
        m = C.clasifica_rand(rg(7, "+40 712 345 678"), TG, grup=True)[1]
        self.assertEqual((m.get("autor_nume"), m.get("autor_numar")), (None, "40712345678"))

    def test_directia_fara_expeditor_ca_semnal(self):
        # expeditorul din pre NU conteaza in grup: un primit cu eticheta + fara stare + stanga = primit; un rand cu eticheta altcuiva dar bife + dreapta = incert
        self.assertEqual(C.directie_rand(rg(1), TG, grup=True), "primit")
        self.assertIsNone(C.directie_rand(rg(1, stare=["Citit"], poz=300, aliniere="flex-end"), TG, grup=True))
        self.assertEqual(C.clasifica_rand(rg(1, eticheta="", poz=None, meta=False), TG, grup=True)[0], "directie_incerta")

    def test_amprenta_include_autorul(self):
        a = C.clasifica_rand(rg(1, "Ion Pop"), TG, grup=True)[2]["amprenta"]
        b = C.clasifica_rand(rg(1, "Ion Pop", pre="[10:01, 06.12.2026] Ion Pop: "), TG, grup=True)[2]["amprenta"]
        c = C.clasifica_rand(rg(1, "Ana Pop", pre="[10:01, 06.12.2026] Ana Pop: "), TG, grup=True)[2]["amprenta"]
        self.assertEqual(a, b); self.assertNotEqual(a, c)
        # doar autorul diferă (fără data-pre-plain-text, mijlocul unui șir de mesaje): amprenta tot diferă (mutantul „autorul în afara amprentei”, #1359)
        d = C.clasifica_rand(rg(1, "Ion Pop", pre="", ora_meta="10:01"), TG, grup=True)
        e = C.clasifica_rand(rg(1, "Ana Pop", pre="", ora_meta="10:01"), TG, grup=True)
        self.assertEqual((d[0], d[1].get("autor_nume"), e[1].get("autor_nume")), ("ora_de_dedus", "Ion Pop", "Ana Pop"))
        self.assertNotEqual(d[2]["amprenta"], e[2]["amprenta"])
        self.assertEqual(C.clasifica_rand(rand(1), T)[2]["amprenta"], C.clasifica_rand(rand(1), T, grup=False)[2]["amprenta"])   # persoanele neschimbate


class IdentitateGrup(unittest.TestCase):
    def test_panou(self):
        self.assertTrue(gp(PANOU_G, TG))
        self.assertTrue(gp([chr(0x200E) + TG, "Group " + chr(0xB7) + " 3 members"], TG))
        self.assertTrue(gp([TG, "Grup" + chr(0xB7) + "1 membru"], TG))
        # forma reala pe WhatsApp Web (sonda 10.12.2026): „Grup · Membri: 19”
        self.assertTrue(gp([TG, "Grup " + chr(0xB7) + " Membri: 19"], TG))
        self.assertFalse(gp([TG, "Grup " + chr(0xB7) + " Membri 19"], TG))
        self.assertFalse(gp([TG, "Grup " + chr(0xB7) + " Membri: "], TG))
        for texte, titlu in (([TG], TG), ([MARCAJ], TG), (["Grup  de proba - Lot2", MARCAJ], TG), ([TG.replace(" ", ""), MARCAJ], TG),
                             ([TG, "Grup " + chr(0xB7) + " 12 membri activi"], TG), ([TG, "12 membri"], TG), (None, TG), ([TG, MARCAJ], ""), ([TG, MARCAJ], None),
                             ([TG, MARCAJ], NBSP * 2), ([NBSP, MARCAJ], NBSP)):
            with self.subTest(texte=texte): self.assertFalse(gp(texte, titlu))
        # 24.12.2026: titlul din panou comparat pe titlu_comparabil — spatiile stranse / NBSP in panou sau in antet = ACELASI titlu (inainte: respins)
        for texte, titlu in (([TG.replace("  ", " "), MARCAJ], TG), ([TGN, MARCAJ], TG), ([TG, MARCAJ], TGN), ([chr(0x202A) + TGN + chr(0x202C), MARCAJ], TG.replace("  ", " "))):
            with self.subTest(texte=texte): self.assertTrue(gp(texte, titlu))

    def test_marcaj_doar_din_textul_brut(self):
        """jak #1359 r2: marcajul se verifica DOAR pe `brute` (panou_grup_brut). Din jak #1503 r1 extractorul pune in `texte` tot textul BRUT al frunzelor
        (titlul), deci combinatiile de mai jos cu liste diferite NU le produce extractorul: sunt verificari DEFENSIVE pentru intrari inconsistente
        (fail-closed), nu dovada unui traseu real (traseul real: test_wa_extrage_rand.mjs, extractor -> Python)."""
        R = "Grup " + chr(0xB7) + " Membri: 19"
        for brut in (R + chr(0xAD), "Grup " + chr(0xB7) + " Me" + chr(0xAD) + "mbri: 19", chr(0x2003) + R, R + chr(0x3000), "<control>", "<lung>"):
            with self.subTest(brut=brut):
                # marcajul valid doar in `texte`, cel din `brute` nu: respins (defensiv)
                self.assertFalse(C.grup_din_panou([TG, R], TG, [TG, brut]))
        self.assertTrue(C.grup_din_panou([TG, R], TG, [TG, chr(0x202A) + R + chr(0x202C)]))
        # marcajul doar in `texte` / lista bruta lipsa sau de alt tip = respins (fail-closed)
        for brute in ([TG], [], None, "x", {"0": R}):
            with self.subTest(brute=brute): self.assertFalse(C.grup_din_panou([TG, R], TG, brute))
        # titlul se cauta in `texte` (frunzele), nu in `brute` (care are si compusele)
        self.assertFalse(C.grup_din_panou([R], TG, [TG, R]))
        self.assertTrue(C.instantaneu_confirmat(ig([], panou_grup=[TG, R], panou_grup_brut=[TG, R]), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], panou_grup=[TG, R], panou_grup_brut=[TG, R + chr(0xAD)]), TG, None, grup=True))
        s = ig([], panou_grup=[TG, R]); del s["panou_grup_brut"]
        self.assertFalse(C.instantaneu_confirmat(s, TG, None, grup=True))

    def test_marcaj_compus_forma_extractorului(self):
        """Forma REALA (sonda 10.12.2026): marcajul e un element COMPUS (<span><span>Grup</span>  · <button>Membri: 19</button></span>). Extractorul pune
        frunzele scurte (titlul, „Grup”, „Membri: 19”) brute in AMBELE liste si compusul DOAR in panou_grup_brut -> acceptat; aceeasi captura fara
        compus -> refuz (frunzele singure nu formeaza marcajul). Traseu real, nu intrare inconsistenta (jak #1503 r3)."""
        frunze, compus = [TG, "Grup", "Membri: 19"], "Grup  " + chr(0xB7) + " Membri: 19"
        self.assertTrue(C.grup_din_panou(frunze, TG, frunze + [compus]))
        self.assertTrue(C.instantaneu_confirmat(ig([], panou_grup=frunze, panou_grup_brut=frunze + [compus]), TG, None, grup=True))
        self.assertFalse(C.grup_din_panou(frunze, TG, frunze))
        self.assertFalse(C.instantaneu_confirmat(ig([], panou_grup=frunze, panou_grup_brut=list(frunze)), TG, None, grup=True))

    def test_marcaj_cazuri_comune(self):
        """jak #1359 r1: ACELASI tabel ca test_wa_marcaj_grup.mjs (Node, _JS_MARCAJ_GRUP), aceleasi asteptari; si prin grup_din_panou (langa titlu)."""
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_marcaj_grup_cazuri.json"), encoding="utf-8") as f: cazuri = json.load(f)["cazuri"]
        self.assertGreaterEqual(sum(1 for c in cazuri if c["valid"]), 15); self.assertGreaterEqual(sum(1 for c in cazuri if not c["valid"]), 40)
        for c in cazuri:
            with self.subTest(caz=c["caz"], text=c["text"]):
                self.assertIs(C.marcaj_grup(c["text"]), c["valid"])
                self.assertIs(gp([TG, c["text"]], TG), c["valid"])
                # marcajul doar din `brute` (defensiv: un marcaj valid in `texte` nu compenseaza unul invalid in `brute`)
                self.assertIs(C.grup_din_panou([TG, "Grup " + chr(0xB7) + " Membri: 19"], TG, [TG, c["text"]]), c["valid"])
        for x in (None, 19, b"Grup", ["Grup " + chr(0xB7) + " Membri: 19"]):
            with self.subTest(tip=type(x).__name__): self.assertFalse(C.marcaj_grup(x))

    def test_marcaj_js_inlocuit(self):
        """_JS_ADUCE / _JS_EXTINDE poarta EXACT textul regulii comune (nu o copie): marcajele __JS_...__ inlocuite, o singura definitie fiecare."""
        for nume, src in (("aducere", C._JS_ADUCE), ("extindere", C._JS_EXTINDE)):
            with self.subTest(nume=nume):
                self.assertNotIn("__JS_", src)
                self.assertEqual(src.count("const textPanou = " + C._JS_TEXT_PANOU + ", marcajGrup = " + C._JS_MARCAJ_GRUP + ", candidatiPanou = " + C._JS_CANDIDATI_PANOU + "\n"), 1)
                self.assertNotIn("normalize('NFD')", src)
                # jak #1359 r2: marcajul pe textContent BRUT al frunzelor, nu pe textul curatat de textPanou
                self.assertEqual(src.count("![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))"), 1); self.assertNotIn("fr.some(", src); self.assertNotIn("toate.some(", src)
                self.assertNotIn("tx.some(", src)

    def test_instantaneu(self):
        self.assertTrue(C.instantaneu_confirmat(ig([]), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], panou=False), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], titlu="Alt grup"), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], panou_grup=[TG]), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([]), TG, None))                   # ca persoana: fara numar = neconfirmat
        # o persoana NU se confirma pe calea grupului (panoul ei n-are marcajul de grup)
        self.assertFalse(C.instantaneu_confirmat(inst([]), T, None, grup=True))

    def test_stocarea(self):
        self.assertEqual(C.grup_unic_in_stocare(stocare(), TG, JID), (True, None))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), TG, "120363000000000002@g.us")[0], False)            # alt id
        dublu = stocare(chat=[{"id": JID, "name": TG}, {"id": "120363000000000009@g.us", "name": TG}])
        self.assertEqual(C.grup_unic_in_stocare(dublu, TG, JID), (False, "titlul apare la 2 conversatii"))
        persoana = stocare(chat=[{"id": JID, "name": "Alt nume"}, {"id": "40710000001@c.us", "name": None}],
                           contact=[{"id": "40710000001@c.us", "name": TG, "phoneNumber": "40710000001@c.us"}], gm=[{"id": JID, "subject": "Alt nume"}])
        self.assertEqual(C.grup_unic_in_stocare(persoana, TG, JID), (False, "titlul e al altei conversatii decat grupul cerut"))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), "Inexistent", JID), (False, "titlul nu apare in stocare"))
        self.assertFalse(C.grup_unic_in_stocare({"eroare": "FARA_MODEL_STORAGE"}, TG, JID)[0])
        self.assertFalse(C.grup_unic_in_stocare(None, TG, JID)[0])
        self.assertFalse(C.grup_unic_in_stocare(stocare(), TG, "120363@c.us")[0])


def bucati(parti):
    """Lista de bucati din wa_titlu_cazuri.json -> text (sir = text ASCII, numar = punct de cod)."""
    return "".join(p if isinstance(p, str) else chr(p) for p in parti)


def cazuri_titlu():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wa_titlu_cazuri.json"), encoding="utf-8") as f: return json.load(f)["cazuri"]


class TitluComparabil(unittest.TestCase):
    """24.12.2026: lista arata „A  B” (doua spatii), title-ul rezultatului cautarii si antetul „A” + NBSP + NBSP + „B”. O singura forma de comparare
    (titlu_comparabil) pe ramura de GRUP; unicitatea pe aceeasi forma; persoanele neschimbate."""

    def test_tabel_comun(self):
        """Acelasi tabel ca test_wa_marcaj_grup.mjs (Node, _JS_TITLU_COMPARABIL); asteptarile sunt scrise de mana in JSON."""
        cz = cazuri_titlu()
        self.assertGreaterEqual(len(cz), 40)
        for c in cz:
            with self.subTest(caz=c["caz"]): self.assertEqual(C.titlu_comparabil(bucati(c["text"])), bucati(c["comparabil"]))
        for x in (None, 5, b"Grup", ["Grup"]):
            with self.subTest(tip=type(x).__name__): self.assertEqual(C.titlu_comparabil(x), "")

    def test_spatiile_si_marcajele_aceleasi_in_browser(self):
        """Spatiile = EXACT str.isspace() pe Python-ul curent; marcajele = _MARCAJE (ca fara_marcaje); browserul (_JS_TITLU_COMPARABIL) are aceleasi coduri."""
        self.assertEqual(C._SPATII_TITLU, frozenset(k for k in range(0x110000) if chr(k).isspace()))
        import re as _re
        js = C._JS_TITLU_COMPARABIL
        lista = lambda nume: frozenset(int(x) for x in _re.search(r"const " + nume + r" = \[([0-9, ]+)\]", js).group(1).split(","))
        self.assertEqual(lista("spatii"), C._SPATII_TITLU)
        self.assertEqual(lista("marcaje"), frozenset(ord(ch) for ch in C._MARCAJE))

    def test_echivalent_cu_comprima_vechi(self):
        """Forma comparabila = vechiul `comprima` al arhivei (" ".join(fara_marcaje(s).split())) pe intrari generate determinist; deci orice pereche egala
        dupa vechea comparatie exacta a grupurilor (fara_marcaje) ramane egala (cele 9 grupuri care mergeau nu se schimba)."""
        import random
        alfabet = ["a", "B", "-", "1", chr(0x103), chr(0x219)] + [chr(k) for k in sorted(C._SPATII_TITLU)] + list(C._MARCAJE) + [chr(0x200B), chr(0x200D), chr(0xFEFF), chr(0xAD), chr(0x180E)]
        r = random.Random(2412)
        for _ in range(3000):
            s = "".join(r.choice(alfabet) for _ in range(r.randint(0, 12)))
            self.assertEqual(C.titlu_comparabil(s), " ".join(C.fara_marcaje(s).split()), repr(s))
            t = s + r.choice(["", " ", NBSP, chr(0x202A)])
            if C.fara_marcaje(s) == C.fara_marcaje(t): self.assertEqual(C.titlu_comparabil(s), C.titlu_comparabil(t), repr((s, t)))

    def test_antet_grup(self):
        for titlu, et in ((TGN, TG), (TGN, TG1), (TG, TGN), (TG1, TG), (chr(0x202A) + TGN + chr(0x202C), TG), (NBSP + TGN + " ", TG)):
            with self.subTest(titlu=titlu, et=et): self.assertTrue(C.antet_confirma(titlu, None, et, grup=True))
        for titlu, et in (("Grup de proba - Lot2", TG), (TG.replace(" ", ""), TG), (None, TG), ("", TG), (TGN, None), (TGN, ""), ("", ""), (NBSP, " "),
                          (NBSP + NBSP, NBSP), ("+40 710 000 001", "Alt grup")):
            with self.subTest(titlu=titlu, et=et): self.assertFalse(C.antet_confirma(titlu, None, et, grup=True))
        # un grup nu are ramura numerica: titlul numeric nu confirma nimic pe calea grupului, nici cu numarul dat
        self.assertFalse(C.antet_confirma("+40 710 000 001", NUMAR, "Alt grup", grup=True))

    def test_persoanele_neschimbate(self):
        """Ramura persoanei (grup=False, implicit) compara EXACT eticheta, ca inainte: NBSP / spatiile stranse NU confirma o persoana."""
        self.assertTrue(C.antet_confirma(TG, NUMAR, TG)); self.assertTrue(C.antet_confirma(chr(0x202A) + TG + chr(0x202C), NUMAR, TG))
        for titlu in (TGN, TG1):
            with self.subTest(titlu=titlu): self.assertFalse(C.antet_confirma(titlu, NUMAR, TG)); self.assertFalse(C.antet_confirma(titlu, NUMAR, TG, grup=False))
        self.assertTrue(C.antet_confirma("+40 710 000 001", NUMAR, "Alt nume"))                       # ramura numerica a persoanei: neschimbata
        conv = lambda t: {"sectiune": "conv", "titlu": t}
        self.assertEqual(C.alege_rezultat([conv(TGN)], NUMAR, TG), (None, "niciun rezultat potrivit in Conversatii"))
        self.assertEqual(C.alege_rezultat([conv(TGN), conv(TG)], NUMAR, TG), (1, None))                 # persoana: doar eticheta exacta, deci unic
        c = C.CititorCdp("9999", "asistent", tempfile.mkdtemp()); c._titlu = T; c._numar = NUMAR
        self.assertEqual(c._arg_rand(cheie(1)), {"id": cheie(1), "titlu": T, "cifre": NUMAR})

    def test_alege_rezultat_grup(self):
        conv = lambda t, sec="conv": {"sectiune": sec, "titlu": t}
        self.assertEqual(C.alege_rezultat([conv(TGN)], None, TG, grup=True), (0, None))               # cazul real: NBSP dublu in title, lista cu doua spatii
        self.assertEqual(C.alege_rezultat([conv(TGN)], None, TG1, grup=True), (0, None))              # eticheta cu un spatiu
        self.assertEqual(C.alege_rezultat([conv("Alt grup"), conv(TGN, "mesaje"), conv(TGN)], None, TG, grup=True), (2, None))
        # doua rezultate care difera DOAR prin spatii = ambiguu (nimic apasat)
        for rez in ([conv(TGN), conv(TG)], [conv(TG1), conv(TGN)], [conv(TGN), conv(chr(0x202A) + TG1 + chr(0x202C))]):
            with self.subTest(rez=rez): self.assertIn("ambiguu", C.alege_rezultat(rez, None, TG, grup=True)[1])
        for rez in ([conv("Grup de proba - Lot2")], [conv(TGN, "mesaje")], [conv(TGN, "contacte")], [conv(TGN, None)], []):
            with self.subTest(rez=rez): self.assertEqual(C.alege_rezultat(rez, None, TG, grup=True), (None, "niciun rezultat potrivit in Conversatii"))
        self.assertIsNone(C.alege_rezultat([conv(TGN)], None, TG)[0])                                   # fara grup=True: comparatia exacta de dinainte

    def test_stocarea_pe_titlul_comparabil(self):
        self.assertEqual(C.grup_unic_in_stocare(stocare(chat=[{"id": JID, "name": TGN}], gm=[{"id": JID, "subject": TGN}]), TG, JID), (True, None))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), TGN, JID), (True, None))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), TG1, JID), (True, None))
        # doua grupuri care difera DOAR prin spatii = acelasi titlu comparabil = refuz (nimic citit)
        alt = "120363000000000009@g.us"
        for nume2 in (TG1, TGN, TG + " "):
            dublu = stocare(chat=[{"id": JID, "name": TG}, {"id": alt, "name": nume2}], gm=[{"id": JID, "subject": TG}, {"id": alt, "subject": nume2}])
            with self.subTest(nume2=nume2): self.assertEqual(C.grup_unic_in_stocare(dublu, TG, JID), (False, "titlul apare la 2 conversatii"))
        # o persoana salvata cu numele grupului (cu NBSP) = tot doua conversatii
        persoana = stocare(contact=[{"id": "40710000001@c.us", "name": TGN, "phoneNumber": "40710000001@c.us"}])
        self.assertEqual(C.grup_unic_in_stocare(persoana, TG, JID), (False, "titlul apare la 2 conversatii"))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), "Grup de proba - Lot2", JID), (False, "titlul nu apare in stocare"))
        self.assertEqual(C.grup_unic_in_stocare(stocare(), NBSP * 2, JID), (False, "titlu / id invalid"))

    def test_instantaneu_cu_nbsp_in_antet_si_in_info_grup(self):
        for antet, panou in ((TGN, [TGN, MARCAJ]), (TGN, [TG, MARCAJ]), (TG, [TGN, MARCAJ]), (TG1, [TGN, MARCAJ])):
            with self.subTest(antet=antet, panou=panou):
                s = ig([], titlu=antet, panou_grup=panou)
                self.assertTrue(C.instantaneu_confirmat(s, TG, None, grup=True)); self.assertTrue(C.instantaneu_confirmat(s, TGN, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], titlu=TGN, panou_grup=["Grup de proba - Lot2", MARCAJ]), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], titlu="Grup de proba - Lot2", panou_grup=[TGN, MARCAJ]), TG, None, grup=True))
        self.assertFalse(C.instantaneu_confirmat(ig([], titlu=TGN, panou_grup=[TGN, "Detalii"]), TG, None, grup=True))     # marcajul ramane obligatoriu
        # planifica pe ramura de grup cu titlul confirmat cu NBSP (cititorul intoarce antetul asa cum e)
        p = C.planifica([ig([criptare(), rg(1)], titlu=TGN, panou_grup=[TGN, MARCAJ])], None, TGN, ACUM, None, grup=True)
        self.assertTrue(p["curat"]); self.assertEqual(len(p["lot"]), 1); self.assertEqual(p["numar"]["antet_nepotrivit"], 0)

    def test_info_grup_pe_textul_brut(self):
        """jak #1503 r1 P1 / P2: frunzele vin BRUTE de la extractor (null peste LIMITA_MARCAJ) si se compara cu titlu_comparabil, ca in browser:
        ZWSP ramane parte din titlu (nu se scoate \\p{Cf} inainte), tab / rand nou = spatiu, frunza peste limita nu participa (nici trimisa ca text)."""
        zw = chr(0x200B)
        tgz = TG.replace("  ", zw + "  ")
        g = lambda texte, titlu: C.grup_din_panou(texte, titlu, list(t for t in texte if isinstance(t, str)))
        self.assertTrue(g([tgz, MARCAJ], tgz)); self.assertTrue(g([chr(0x202A) + tgz + chr(0x202C), MARCAJ], tgz))
        self.assertFalse(g([tgz, MARCAJ], TG)); self.assertFalse(g([TG, MARCAJ], tgz))
        self.assertTrue(g([TG.replace("  ", "\t"), MARCAJ], TG)); self.assertTrue(g([TG.replace("  ", " \n "), MARCAJ], TG))
        self.assertFalse(g(["Grup\tde proba - Lot2", MARCAJ], TG))
        y120, y121 = "y" * C.LIMITA_MARCAJ, "y" * (C.LIMITA_MARCAJ + 1)
        # y121 ca text: verificare DEFENSIVA (jak #1503 r4) — extractorul trimite null pentru frunza lunga; vezi MUTANTI_GRUP_DEFENSIVI
        self.assertTrue(g([y120, MARCAJ], y120)); self.assertFalse(g([y121, MARCAJ], y121))
        self.assertFalse(g([None, MARCAJ], "<lung>")); self.assertFalse(g([None, MARCAJ], "None"))


class PlanGrup(unittest.TestCase):
    def test_lot_cu_autor_si_necunoscut(self):
        p = C.planifica([ig([criptare(), rg(1, "Ion Pop"), rg(2, "Ion Pop", pre="", eticheta="", doc="Fisa.pdf", parti=[], ora_meta="10:02"), rg(3, out=True), rg(4, "+40 712 345 678")])],
                        None, TG, ACUM, None, grup=True)
        lot = {m["cheie_sursa"]: m for m in p["lot"]}
        self.assertTrue(p["curat"]); self.assertEqual(len(lot), 4)
        self.assertEqual(lot[cheie(1)].get("autor_nume"), "Ion Pop"); self.assertNotIn("autor_nume", lot[cheie(2)]); self.assertNotIn("autor_nume", lot[cheie(3)])
        self.assertEqual(lot[cheie(4)].get("autor_numar"), "40712345678"); self.assertEqual(p["numar"]["autor_necunoscut"], 1)

    def test_instantaneu_fara_info_grup_e_nepotrivit(self):
        p = C.planifica([ig([rg(1)], panou_grup=[TG])], None, TG, ACUM, None, grup=True)
        self.assertEqual(p["numar"]["antet_nepotrivit"], 1); self.assertEqual(p["lot"], [])
        # instantaneul unei PERSOANE (cu numarul in panou) pe calea grupului = nepotrivit
        p = C.planifica([inst([rg(1)])], None, TG, ACUM, None, grup=True)
        self.assertEqual(p["numar"]["antet_nepotrivit"], 1)

    def test_autor_diferit_intre_instantanee_e_conflict(self):
        p = C.planifica([ig([rg(1, "Ion Pop")]), ig([rg(1, "Ana Pop")])], None, TG, ACUM, None, grup=True)
        self.assertEqual(p["numar"]["conflicte"], 1); self.assertEqual(p["lot"], [])


class CititorGrupFals:
    """Cititorul fals al colectarii: deschide_grup inregistreaza apelul; capturile = instantanee de grup confirmate."""
    def __init__(self, *citiri, verificat=True, titlu=TG, esec=None):
        self.citiri = list(citiri); self.verificat = verificat; self.titlu = titlu; self.esec = esec; self.deschise_grup = []; self.deschise = []
        self.grup_verificat = False; self.numar_verificat = False
    def deschide(self, cont, numar, eticheta=None):
        self.deschise.append((cont, numar, eticheta)); self.numar_verificat = True; return T
    def deschide_grup(self, cont, eticheta, jid):
        if self.esec: raise self.esec
        self.deschise_grup.append((cont, eticheta, jid)); self.grup_verificat = self.verificat; return self.titlu
    def mesaje(self, n):
        r = self.citiri.pop(0) if self.citiri else []
        if isinstance(r, Exception): raise r
        if isinstance(r, list) and r and isinstance(r[0], dict) and "randuri" in r[0]: return {"instantanee": r, "incomplet": False, "motiv": None}
        return ig(r, self.titlu) if isinstance(r, list) else r


class ColectareGrup(unittest.TestCase):
    def test_cap_coada_autorul_ajunge_in_lot(self):
        b = FakeBaza()
        r = C.colecteaza_conversatia(b, CititorGrupFals([criptare(), rg(1, "Ion Pop"), rg(2, out=True), rg(3, "+40 712 345 678")]), GRUP, n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertTrue(r["grup"])
        lot = b.lot()
        self.assertEqual([m.get("autor_nume") for m in lot], ["Ion Pop", None, None]); self.assertEqual([m.get("autor_numar") for m in lot], [None, None, "40712345678"])
        f, a = [x for x in b.apeluri if x[0] == "wa.srv_mesaje_scrie"][0]
        self.assertEqual(a[0], (7, "bigint"))

    def test_grup_neverificat_nu_citeste(self):
        b = FakeBaza(); c = CititorGrupFals([rg(1)], verificat=False)
        r = C.colecteaza_conversatia(b, c, GRUP, n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["ok"] and r.get("valide")); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())
        b = FakeBaza(); r = C.colecteaza_conversatia(b, CititorGrupFals(esec=RuntimeError("ABORT_GRUP_IDENTITATE (x)")), GRUP, n=40, log=TACUT, acum=ACUM)
        self.assertIn("DESCHIDERE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_alt_titlu_in_captura_anuleaza(self):
        b = FakeBaza()
        r = C.colecteaza_conversatia(b, CititorGrupFals([ig([rg(1)]), ig([rg(2)], titlu="Alt grup")]), GRUP, n=40, log=TACUT, acum=ACUM)
        self.assertIn("IDENTITATE", r.get("eroare", "")); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())


class PaginaGrup(FakePage):
    """Pagina falsa + stocarea locala (identitatea grupului) + lista cautarii cu titlul grupului."""
    def __init__(self, capturi, stoc=None, **k):
        k.setdefault("rezultate", {"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TG}]})
        k.setdefault("main_dupa", {"titlu": TG, "ids": [cheie(2000)]})
        super().__init__(capturi, **k); self.stoc = stocare() if stoc is None else stoc; self.citiri_stocare = 0
    def evaluate(self, js, arg=None):
        if js == C._JS_STOCARE_GRUP: self.citiri_stocare += 1; self.ordine.append("stocare"); return self.stoc
        return super().evaluate(js, arg)


def cititor_grup(capturi, **k):
    d = tempfile.mkdtemp(prefix="wa_lacat_")
    c = C.CititorCdp("9999", "asistent", d); c.page = PaginaGrup(capturi, **k)
    return c


class CititorRealGrup(unittest.TestCase):
    def test_deschiderea_prin_titlu_si_citirea(self):
        capturi = [ig([criptare(), rg(1), rg(2, out=True)])]
        c = cititor_grup(capturi)
        t = c.deschide_grup("asistent", TG, JID)
        self.assertEqual(t, TG); self.assertTrue(c.grup_verificat); self.assertFalse(c.numar_verificat); self.assertEqual(c.mod_deschidere, "cautare")
        self.assertEqual(c.page.umpleri[0], TG); self.assertEqual(c.page.adrese, [])                     # titlul cautat; nicio navigare
        self.assertLess(c.page.ordine.index("stocare"), c.page.ordine.index("fill"))                       # identitatea din stocare INAINTE de cautare
        self.assertEqual(c.page.deschideri_panou(), 1)
        r = c.mesaje(40)
        self.assertFalse(r["incomplet"])
        p = C.planifica(r["instantanee"], None, t, ACUM, None, grup=True)
        self.assertEqual(len(p["lot"]), 2); self.assertEqual(p["lot"][0]["autor_nume"], "Ion Pop")
        c.termina(); self.assertEqual(c.page.inchideri_panou(), 1)

    def test_identitatea_din_stocare_refuza_inainte_de_orice_clic(self):
        dublu = stocare(chat=[{"id": JID, "name": TG}, {"id": "120363000000000009@g.us", "name": TG}])
        c = cititor_grup([ig([rg(1)])], stoc=dublu)
        with self.assertRaisesRegex(RuntimeError, "ABORT_GRUP_IDENTITATE"): c.deschide_grup("asistent", TG, JID)
        self.assertEqual(c.page.umpleri, []); self.assertEqual(c.page.clickuri, []); self.assertFalse(c.grup_verificat)

    def test_fara_cautare_nu_navigheaza(self):
        c = cititor_grup([ig([rg(1)])], casete=0)
        with self.assertRaisesRegex(RuntimeError, "ABORT_CAUTARE_GRUP"): c.deschide_grup("asistent", TG, JID)
        self.assertEqual(c.page.adrese, []); self.assertFalse(c.grup_verificat)

    def test_doua_rezultate_cu_acelasi_titlu(self):
        c = cititor_grup([ig([rg(1)])], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TG}, {"sectiune": "conv", "titlu": TG}]})
        with self.assertRaisesRegex(RuntimeError, "ABORT_CAUTARE"): c.deschide_grup("asistent", TG, JID)
        self.assertEqual(c.page.clic_rezultat, [])

    def test_info_grup_fara_marcaj_nu_verifica(self):
        c = cititor_grup([ig([rg(1)], panou_grup=[TG, "Detalii"])])
        c.deschide_grup("asistent", TG, JID)
        self.assertFalse(c.grup_verificat)

    def test_titlu_cu_nbsp_in_cautare_antet_si_info_grup(self):
        """Cazul real (24.12.2026): eticheta din lista cu doua spatii, title-ul rezultatului si antetul cu doua NBSP, „Info grup” cu NBSP. Inainte:
        ABORT_CAUTARE (niciun rezultat potrivit in Conversatii). Acum: deschis, verificat, citit; in caseta se scrie eticheta, nu forma comparabila."""
        for et in (TG, TG1):
            with self.subTest(eticheta=et):
                capturi = [ig([criptare(), rg(1), rg(2, out=True)], titlu=TGN, panou_grup=[TGN, MARCAJ])]
                c = cititor_grup(capturi, rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TGN}]},
                                 main_dupa={"titlu": TGN, "ids": [cheie(2000)]})
                try: t = c.deschide_grup("asistent", et, JID)
                except RuntimeError as e: self.fail(f"grupul cu NBSP refuzat la deschidere: {str(e)[:60]}")       # refuzul = verificare picata, nu eroare
                self.assertEqual(t, TGN); self.assertTrue(c.grup_verificat); self.assertEqual(c.mod_deschidere, "cautare")
                self.assertEqual(c.page.umpleri[0], et); self.assertEqual(len(c.page.clic_rezultat), 1); self.assertEqual(c.page.clic_rezultat[0]["titlu"], TGN)
                r = c.mesaje(40)
                self.assertFalse(r["incomplet"])
                p = C.planifica(r["instantanee"], None, t, ACUM, None, grup=True)
                self.assertTrue(p["curat"]); self.assertEqual(len(p["lot"]), 2)
                self.assertEqual(c._arg_rand(cheie(1)), {"id": cheie(1), "titlu": TGN, "cifre": None, "grup": True})   # browserul compara antetul cu el insusi

    def test_doua_rezultate_care_difera_doar_prin_spatii(self):
        for rez in ([{"sectiune": "conv", "titlu": TGN}, {"sectiune": "conv", "titlu": TG}], [{"sectiune": "conv", "titlu": TG1}, {"sectiune": "conv", "titlu": TGN}]):
            with self.subTest(rez=rez):
                c = cititor_grup([ig([rg(1)], titlu=TGN)], rezultate={"sectiuni": ["conv"], "rezultate": rez})
                with self.assertRaisesRegex(RuntimeError, "ABORT_CAUTARE .*ambiguu"): c.deschide_grup("asistent", TG, JID)
                self.assertEqual(c.page.clic_rezultat, []); self.assertFalse(c.grup_verificat)

    def test_alt_grup_in_cautare_sau_in_antet(self):
        c = cititor_grup([ig([rg(1)])], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": "Grup" + NBSP * 2 + "de proba - Lot2"}]})
        with self.assertRaisesRegex(RuntimeError, "ABORT_CAUTARE .*niciun rezultat"): c.deschide_grup("asistent", TG, JID)
        self.assertEqual(c.page.clic_rezultat, [])
        # rezultatul potrivit, dar dupa clic antetul arata alt grup: ABORT_WRONG_CHAT (asteptarea schimbarii conversatiei), nimic citit
        c = cititor_grup([ig([rg(1)], titlu="Grup de proba - Lot2")], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TGN}]},
                         main_dupa={"titlu": "Grup de proba - Lot2", "ids": [cheie(2000)]})
        with self.assertRaisesRegex(RuntimeError, "ABORT_WRONG_CHAT"): c.deschide_grup("asistent", TG, JID)
        self.assertFalse(c.grup_verificat)
        # #main confirmat, dar captura de dupa are alt antet: tot ABORT_WRONG_CHAT (verificarea antetului din deschide_grup)
        c = cititor_grup([ig([rg(1)], titlu="Grup de proba - Lot2")], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TGN}]},
                         main_dupa={"titlu": TGN, "ids": [cheie(2000)]})
        with self.assertRaisesRegex(RuntimeError, "ABORT_WRONG_CHAT"): c.deschide_grup("asistent", TG, JID)
        self.assertFalse(c.grup_verificat)

    def test_grupul_deja_deschis_cu_nbsp_in_antet(self):
        """Conversatia tinta era deja deschisa (antetul cu NBSP, aceleasi randuri dupa clic): acceptata dupa PASI_ACTIV (activ = antet_confirma pe grup)."""
        c = cititor_grup([ig([criptare(), rg(1)], titlu=TGN, panou_grup=[TGN, MARCAJ])], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TGN}]},
                         main_inainte={"titlu": TGN, "ids": [cheie(2000)]}, main_dupa={"titlu": TGN, "ids": [cheie(2000)]})
        try: t = c.deschide_grup("asistent", TG, JID)
        except RuntimeError as e: self.fail(f"grupul deja deschis (antet cu NBSP) refuzat: {str(e)[:60]}")
        self.assertEqual(t, TGN); self.assertTrue(c.grup_verificat)

    def test_forma_spatiilor_din_antet_schimbata_intre_capturi(self):
        """jak #1503 r2 P2: titlul confirmat la deschidere „A  B”, capturile urmatoare cu antetul (si „Info grup”) „A”+NBSP+NBSP+„B” = acelasi grup,
        citirea continua; un antet efectiv diferit intre capturi = ABORT_CONVERSATIA_SCHIMBATA (persoanele raman pe antetul exact: test_wa_colector)."""
        rez = {"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TG}]}
        c = cititor_grup([ig([criptare(), rg(1)]), ig([criptare(), rg(1), rg(2, out=True)], titlu=TGN, panou_grup=[TGN, MARCAJ])], rezultate=rez,
                         main_dupa={"titlu": TG, "ids": [cheie(2000)]})
        try: t = c.deschide_grup("asistent", TG, JID); r = c.mesaje(40)
        except RuntimeError as e: self.fail(f"forma spatiilor schimbata in antet refuzata: {str(e)[:60]}")
        self.assertEqual(t, TG); self.assertTrue(c.grup_verificat); self.assertFalse(r["incomplet"])
        self.assertTrue(all(i["titlu"] == TGN for i in r["instantanee"]))
        c = cititor_grup([ig([criptare(), rg(1)]), ig([criptare(), rg(1), rg(2, out=True)], titlu="Grup  de proba - Lot2", panou_grup=[TG, MARCAJ])],
                         rezultate=rez, main_dupa={"titlu": TG, "ids": [cheie(2000)]})
        c.deschide_grup("asistent", TG, JID)
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))

    def test_info_grup_cu_alt_titlu_nu_verifica(self):
        c = cititor_grup([ig([rg(1)], titlu=TGN, panou_grup=["Grup de proba - Lot2", MARCAJ])], rezultate={"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": TGN}]},
                         main_dupa={"titlu": TGN, "ids": [cheie(2000)]})
        c.deschide_grup("asistent", TG, JID)
        self.assertFalse(c.grup_verificat)

    def test_argumente_invalide(self):
        c = cititor_grup([ig([])])
        for et, jid in ((TG, "120363@c.us"), ("", JID), (None, JID), (TG, None), (NBSP * 2, JID), (chr(0x202A) + " " + chr(0x202C), JID)):
            with self.subTest(et=et, jid=jid), self.assertRaisesRegex(RuntimeError, "ABORT_GRUP_INVALID"): c.deschide_grup("asistent", et, jid)

    def test_aducerea_si_extinderea_poarta_identitatea_grupului(self):
        c = cititor_grup([ig([criptare(), rg(1)])])
        c.deschide_grup("asistent", TG, JID)
        self.assertEqual(c._arg_rand(cheie(1)), {"id": cheie(1), "titlu": TG, "cifre": None, "grup": True})
        c2 = C.CititorCdp("9999", "asistent", tempfile.mkdtemp()); c2._titlu = T; c2._numar = NUMAR
        self.assertEqual(c2._arg_rand(cheie(1)), {"id": cheie(1), "titlu": T, "cifre": NUMAR})              # persoanele: argumentul de dinainte


class JurnalGrup(unittest.TestCase):
    def test_mesaje_scrie_valideaza_autorul(self):
        b = FakeBaza()
        J.mesaje_scrie(b, 7, "asistent", [{"cheie_sursa": cheie(1), "directie": "primit", "ora_mesaj": "2026-12-06T08:01:00Z", "autor_nume": "Ion Pop", "autor_numar": "40712345678"}])
        for rau in ({"autor_nume": "x" * 101}, {"autor_nume": 7}, {"autor_nume": "a" + chr(10) + "b"}, {"autor_numar": "0712345678"}, {"autor_numar": 40712345678},
                    {"directie": "trimis", "autor_nume": "Eu"}):
            m = dict({"cheie_sursa": cheie(1), "directie": "primit", "ora_mesaj": "2026-12-06T08:01:00Z"}, **rau)
            with self.subTest(rau=rau), self.assertRaises(ValueError): J.mesaje_scrie(b, 7, "asistent", [m])

    def test_dsn_cititor(self):
        J.valideaza_dsn("postgresql://wa_cititor.abcdefghijklmnopqrst@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require")
        J.valideaza_dsn("postgresql://wa_cititor@localhost:5432/postgres")
        for rau in ("postgresql://wa_altul.abcdefghijklmnopqrst@h:5432/postgres", "postgresql://wa_cititor:parola@h:5432/postgres"):
            with self.subTest(rau=rau), self.assertRaises(J.EroareBaza): J.valideaza_dsn(rau)


if __name__ == "__main__":
    unittest.main()
