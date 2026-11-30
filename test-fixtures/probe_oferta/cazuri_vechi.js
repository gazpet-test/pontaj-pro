// TKT-2026-0349: oferte de probe „ca azi” (un singur calcul, forma exportData() de pe main) pentru testul de paritate a exportului
// (src/probeOfertaTronsoane.test.js). Exportul lor de pe main e înghețat în export_main.json (generat o dată, pe Ofertare.jsx nemodificat).
const calcAer = { tip_fluid: 'aer', lungime_m: 1000, presiune_bar: 36, v_conducta_mc: 58.58, durata_total_h: 7.25, consum_motorina_l: 145,
  probe_diametre: { dn_label: 'DN250' }, probe_configuratii: { denumire: 'LMF 100' } }
const calcApa = { tip_fluid: 'apa', lungime_m: 500, presiune_bar: 40, v_conducta_mc: 5.13, durata_total_h: 0.4, consum_motorina_l: 4,
  probe_diametre: { dn_label: 'DN100' }, probe_configuratii: { denumire: 'Pompa apa' } }

export const CAZURI_VECHI = {
  aer_complet: {
    nr_oferta: 'PP-2026-001', data_oferta: '2026-11-11', client: 'Client Test SRL', localitate: 'Ploiești', distanta_km: 42,
    transport_lei: 504, pistonare_lei: 312.5, uscare_lei: 312.5, calibrare_lei: 312.5, proba_lei: 9800, stat_dispozitie_lei: 1500, extra_lei: 0,
    discount_pct: 10, discountProba: 980, inc_pistonare: true, inc_uscare: true, inc_calibrare: true, status: 'draft', observatii: '',
    totalFaraTva: 11761.5, tva: 2469.92, totalCuTva: 14231.42, calc: calcAer, intocmit: 'Coleg Test',
    client_contact_nume: '', client_contact_telefon: '', client_contact_email: '',
  },
  apa_cu_contact: {
    nr_oferta: 'PP-2026-002', data_oferta: '2026-11-12', client: 'Beneficiar Apa', localitate: '', distanta_km: '',
    transport_lei: 0, pistonare_lei: 0, uscare_lei: 0, calibrare_lei: 0, proba_lei: 61.56, stat_dispozitie_lei: 0, extra_lei: 250,
    discount_pct: 0, discountProba: 0, inc_pistonare: false, inc_uscare: false, inc_calibrare: false, status: 'trimisa', observatii: 'x',
    totalFaraTva: 311.56, tva: 65.43, totalCuTva: 376.99, calc: calcApa, intocmit: '',
    client_contact_nume: 'Persoana Test', client_contact_telefon: '0700 000 000', client_contact_email: 'test@example.ro',
  },
  aer_partial_fara_client: {
    nr_oferta: 'PP-DRAFT', data_oferta: '2026-11-13', client: '', localitate: 'Test', distanta_km: 5,
    transport_lei: 60, pistonare_lei: 100, uscare_lei: 0, calibrare_lei: 100, proba_lei: 7000, stat_dispozitie_lei: 0, extra_lei: 0,
    discount_pct: 0, discountProba: 0, inc_pistonare: true, inc_uscare: false, inc_calibrare: true, status: 'draft', observatii: '',
    totalFaraTva: 7260, tva: 1524.6, totalCuTva: 8784.6, calc: { ...calcAer, probe_configuratii: {} }, intocmit: 'Coleg Test',
    client_contact_nume: '', client_contact_telefon: '', client_contact_email: '',
  },
}
