import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./lib/supabase.js', () => ({ supabase: {} }))
import AdministratorWhatsApp from './AdministratorWhatsApp.jsx'

describe('Administrator › 💬 WhatsApp', () => {
  it('non-owner: nu randează nimic din conversații', () => {
    const html = renderToStaticMarkup(<AdministratorWhatsApp profile={{ id: 'x', is_owner: false }} />)
    expect(html).toContain('vizibilă doar ownerilor')
    expect(html).not.toContain('Fire deschise')
    expect(renderToStaticMarkup(<AdministratorWhatsApp profile={null} />)).toContain('vizibilă doar ownerilor')
    expect(renderToStaticMarkup(<AdministratorWhatsApp profile={{ id: 'x', is_owner: 'true' }} />)).toContain('vizibilă doar ownerilor')
  })
  it('owner: metricile (necitite încă = „—”), filtrele și nota despre retenție / telefoane', () => {
    const html = renderToStaticMarkup(<AdministratorWhatsApp profile={{ id: 'x', is_owner: true }} />)
    for (const t of ['Fire deschise', 'Așteaptă răspuns', 'Termene depășite', 'Trimiteri incerte', 'Conversații cu gol la colectare', 'Doar ce cere atenție', 'Arată și firele închise']) expect(html).toContain(t)
    expect(html).toContain('—')
    expect(html).toContain('nu arată numere de telefon')
  })
})
