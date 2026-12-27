// Recepția de bucăți: aceeași bucată nu poate apărea de două ori în același formular. Identitatea bucății = regulile EXISTENTE ale
// registrului (cheieDubluraRand din izoDocumenteLogica.js, aceleași chei ca indexurile unice din magazie_bucati — review r2 #1537, P1),
// iar felul bucății = cel al serverului, fn_izo_tip_cod (20261102a): după CHEIA tipului, nu după categorie (jak r2 P1: tubul de protecție
// are categoria 'teava', dar cheia 'tub_protectie' → pe server e 'alt', nu țeavă):
//   · cheia 'teava' = seria canonică (ux_magbuc_izo_radacina);
//   · cheia 'curba' = seria canonică + șarja + unghiul (ux_magbuc_izo_curba): aceeași serie + șarjă la 22,5° și la 30° sunt DOUĂ curbe legitime;
//   · orice altă cheie ('alt' pe server: tub de protecție, armături, fitinguri…) = seria canonică + tipul (ux_magbuc_izo_alt).
// Seria canonică (serieCanon, aceeași expresie ca în coloana generată serie_canon) ignoră spațiile, „.”, „_”, „/”, „-” și literele mici:
// „999 TS 00101” = „999TS00101”. Logică pură, testabilă.
// Ce NU face: nu compară cu bucățile deja recepționate în bază și nu protejează împotriva a două taburi / două browsere — pentru asta
// e nevoie de o regulă în baza de date (unicitate / cheie de intenție), proiectată separat (review #1527, 26.12.2026).
import { cheieDubluraRand, esteArmatura, esteCurba, serieCanon } from './izoDocumenteLogica.js'
import { citesteCantitateRo } from './sumeRo.js'

// Câmpurile care depind de tip (lungimea, unghiul): aceeași regulă la validare, la salvare, pe ecran și la cheia de dublură
// (tipul = rândul din magazie_tipuri_material: id, nume, cheie, are_lungime). Curba = cheia 'curba', ca tip_cod-ul serverului.
export const areLungime = tip => !!tip?.are_lungime
export const areUnghi = tip => tip?.cheie === 'curba'
/**
 * Șablonul E3 echivalent al tipului, DOAR pentru forma cheii de dublură (oglinda lui fn_izo_tip_cod: 'teava' / 'curba' / altfel 'alt'):
 * cheia 'curba' → listă de ambalare (serie + șarjă + unghi); cheia 'teava' → aviz țeavă (seria); restul → forma „armături” (serie + tip).
 * Nu spune nimic despre ce tipuri sunt permise pe avizul de armături E3 (fn_izo_tip_armatura) — aici e doar cheia.
 */
export const sablonTip = tip => (tip?.cheie === 'curba' ? 'lista_ambalare_curbe' : tip?.cheie === 'teava' ? 'aviz_teava' : 'aviz_armaturi')

const text = v => String(v ?? '').trim()
const grade = u => (u == null ? 'fără unghi' : `la ${String(u).replace('.', ',')}°`)

/**
 * → '' dacă bucățile completate sunt distincte, altfel mesajul pentru om (rândurile sunt numerotate de la 1).
 * `tipuriMap` = { id → rândul tipului } (nomenclatorul încărcat); un rând al cărui tip nu e în el intră pe regula cea mai strictă
 * (serie + tip, ca armăturile) — ecranul îl refuză oricum înaintea acestei verificări. Rândurile fără serie n-au cheie de dublură.
 */
export function seriiDuplicate(linii, tipuriMap = {}) {
  const vazute = new Map()
  for (const [i, l] of (linii || []).entries()) {
    const serie = text(l?.serie)
    if (!serie) continue
    const tip = tipuriMap?.[l?.tip_material_id]
    const sablon = sablonTip(tip)
    const unghi = esteCurba(sablon) ? citesteCantitateRo(l?.unghi_curba).valoare : null
    const rn = { serie_canon: serieCanon(serie) || null, sarja: text(l?.sarja) || null, unghi_doc: unghi, unghi_masurat: null, tip_material_id: l?.tip_material_id ?? null }
    const cheie = cheieDubluraRand(rn, sablon)
    if (!cheie) continue
    if (vazute.has(cheie)) {
      const prima = vazute.get(cheie)
      const altfel = prima.text !== serie ? ` („${serie}” e aceeași serie scrisă altfel)` : ''
      const ce = esteCurba(sablon) ? `Curba „${prima.text}” / șarja „${rn.sarja ?? '—'}” ${grade(unghi)}`
        : esteArmatura(sablon) ? `Seria „${prima.text}” pe tipul „${tip?.nume ?? '—'}”` : `Seria „${prima.text}”`
      return `${ce} apare de două ori în formular (rândurile ${prima.rand} și ${i + 1}${altfel}). O bucată se recepționează o singură dată.`
    }
    vazute.set(cheie, { rand: i + 1, text: serie })
  }
  return ''
}
