# variabile_pornire.ps1 - valorile pentru pornirea automata (PR #1466, head b901f078, Jakarinos r5 GO). Se incarca DOAR de pasii
# ne-elevati; scripturile *_ADMIN.ps1 au aceleasi valori scrise in ele (verifica_sintaxa.ps1 le compara). Fisier ASCII.
$Commit1466 = 'b901f078058b3bb4efb452705938c078da16061b'
$TarLivrare = Join-Path $PSScriptRoot 'livrare\pornire_1466_b901f078.tar'
$TarHash1466 = '7878DAA985D79862E6041CD164D7A3F6FC1B2CF994BC3F8CAEF46AA6D0749976'      # git archive b901f078 -- scripts/server/pornire
$Livrare = 'C:\Users\Public\livrare\pornire_1466'
$SursaPornire = 'C:\Users\Public\livrare\pornire_1466\scripts\server\pornire'
$DosarInstalat = 'C:\ProgramData\Gazpet\Pornire'
$ConfigReal = Join-Path $PSScriptRoot 'componente.json'
$ConfigHash = '2EDA30D93B66AB575776E9FDC61AAA75FEAFEC2B90C1AF8881B8EFBACE4CFFDA'
# fisierele care se instaleaza in C:\ProgramData\Gazpet\Pornire (cele 5 scripturi revizuite + componente.json real)
$HashPornireLib = 'D541A363FF56324A093409B5654050782BAA0B77FB82A1FE2A661C9A2A2AFD9E'
$HashPornesteTot = 'B9C3421B210D8C952A0334B75507C65C7D95CE5B483CB3B505927AB8E2DCF42E'
$HashVerificaPornire = 'CCD56DCB471C72AAC744CB7A8F32329CD5FD3F6EA4880468D69BDB841EFEB415'
$HashBlocheazaEcran = '703C23B3CED36127710BE68EB1927B47044F5DE3AAE62B7B52744D98400AA323'
$HashInventar = '2C294E7689BCEB1108F9E7BDB8588BCAAC34D77AEFF8ACE362F2C2BD47EBE3C5'
$SarcinaBlocare = 'Blocare ecran la logare (Gazpet)'
$SarcinaPornire = 'Pornire server (Gazpet)'
# lansatorii vechi ai Edge-urilor (premisa #1466: porneste_tot e SINGURUL lansator automat al profilurilor din config)
$SarciniVechi = @('Edge CDP 9333 Copilot (Gazpet)', 'Edge CDP 9334 WhatsApp Milmoi (Gazpet)')
$ScurtaturiVechi = @('C:\Users\Gazpet-Ai\Desktop\Edge Copilot (CDP).cmd', 'C:\Users\Gazpet-Ai\Desktop\WhatsApp Milmoi.cmd')
$SufixScurtatura = '.dezactivat-2212'
$ScurtaturaNoua = 'C:\Users\Gazpet-Ai\Desktop\Porneste serverul (Gazpet).cmd'
$Operator = 'Gazpet-Ai'
