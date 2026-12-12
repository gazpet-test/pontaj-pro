# Testele identitatii conversatiei (wa_antet.py; Jakarinos r4 P2), fara WhatsApp si fara browser.
#   python -X utf8 test_wa_antet.py      -> iesire = numarul de esecuri
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_antet as A

REZ = {"PASS": 0, "FAIL": 0}


def ok(nume, cond, det=""):
    REZ["PASS" if cond else "FAIL"] += 1
    print(("PASS " if cond else "FAIL ") + nume + ("" if cond else f"   [{det}]"), flush=True)


# Q3: titluri care incep cu termenii vechiului filtru volatil raman identitati intregi, nevide
for t in ("Online SRL", "Typing Services", "Last seen Bistro", "Scrie Corect SRL", "online acum", "Văzut ultima dată", "Înregistrează Studio",
          "Recording Lab", "Click here SA", "Clic aici", "Faceți clic"):
    ok(f"Q3 titlu „{t}” = identitate nevida, intreaga", A.identitate(t) == t, A.identitate(t))
# Q4: contraexemplul r4 — doua conversatii diferite NU trec reverificarea
ok("Q4 „Online SRL” vs „Typing Services”: conversatii diferite", not A.aceeasi(A.identitate("Online SRL"), A.identitate("Typing Services")))
ok("Q4b „Ion” vs „Ion” (starea online / scrie e alt element, necitit): aceeasi", A.aceeasi(A.identitate("Ion"), A.identitate(" Ion ")))
# Q5: identitate goala / lipsa = refuz (nu se compara liste goale)
for t in (None, "", "   ", "​", "‎‏"):
    ok(f"Q5 titlu gol / invizibil {t!r} = fara identitate", A.identitate(t) is None)
ok("Q5b doua identitati lipsa NU sunt „aceeasi conversatie”", not A.aceeasi(A.identitate(""), A.identitate(None)))
ok("Q5c caractere invizibile nu schimba identitatea", A.identitate("Ion​ Pop") == "Ion Pop")
# Q6: numarul conversatiei (--phone), exact
ok("Q6 numar in Detalii contact, cu spatii: potrivit", A.numar_potrivit("40711222333", "Ion", ["+40 711 222 333"]))
ok("Q6b contact nesalvat: numarul e titlul", A.numar_potrivit("40711222333", "+40 711 222 333", []))
ok("Q6c alt numar in detalii: nepotrivit", not A.numar_potrivit("40711222333", "Ion", ["+40 711 222 334"]))
ok("Q6d fara sufix: 711222333 nu e 40711222333", not A.numar_potrivit("40711222333", "Ion", ["+711 222 333"]))
ok("Q6e titlu cu cifre dar nu numar („Firma 711222333”): nepotrivit", not A.numar_potrivit("711222333", "Firma 711222333", []))
ok("Q6f fara detalii si titlu nume: nepotrivit", not A.numar_potrivit("40711222333", "Online SRL", []))
ok("Q6g telefon prea scurt: nepotrivit", not A.numar_potrivit("123", "+123", ["+123"]))

print(f"== REZULTAT: {REZ['PASS']} PASS, {REZ['FAIL']} FAIL", flush=True)
sys.exit(REZ["FAIL"])
