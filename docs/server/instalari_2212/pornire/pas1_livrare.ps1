# pas1_livrare.ps1 - Pornire automata, pasul 1 (NE-elevat): dosarul de livrare C:\Users\Public\livrare\pornire_1466 din head-ul
# PR #1466 (git archive b901f078, pus de Rocky in livrare\pornire_1466_b901f078.tar) + verificarea hash-urilor (setul EXACT de fisiere).
# Plus: componente.json (real) are hash-ul din raport. Nu atinge ProgramData. Dosar existent = doar verificat, nu suprascris.
# Iesire: 0 + "OK pas1_livrare" / 1 + "EROARE pas1_livrare <motiv>". Jurnal: pornire\jurnal\. Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
Start-Jurnal $PSScriptRoot 'pas1_livrare'
$Asteptat = [ordered]@{
  'scripts\server\pornire\README.md' = '4774BC0A15BD96B37AF3E47A572A59A2981A8E926E9AC59E75506240FCBC268D'
  'scripts\server\pornire\blocheaza_ecran.ps1' = '703C23B3CED36127710BE68EB1927B47044F5DE3AAE62B7B52744D98400AA323'
  'scripts\server\pornire\componente.exemplu.json' = '9622EB7BC102DDDDC8BCC8C9D787ABE9EC1E52635E90D2C5B8692623911909C3'
  'scripts\server\pornire\inventar.ps1' = '2C294E7689BCEB1108F9E7BDB8588BCAAC34D77AEFF8ACE362F2C2BD47EBE3C5'
  'scripts\server\pornire\porneste_tot.ps1' = 'B9C3421B210D8C952A0334B75507C65C7D95CE5B483CB3B505927AB8E2DCF42E'
  'scripts\server\pornire\pornire_lib.ps1' = 'D541A363FF56324A093409B5654050782BAA0B77FB82A1FE2A661C9A2A2AFD9E'
  'scripts\server\pornire\test_fals_cdp.mjs' = 'EA231A01B9ACB8A2A796D900895F6BF79D5F62786DB20A644D515AD6AE9F50E5'
  'scripts\server\pornire\teste_pornire.ps1' = 'AA411EB42A7C6E6B20E70A2A30A6C6163A7107F91D3602A5D99532B9EBDD39AD'
  'scripts\server\pornire\verifica_pornire.ps1' = 'CCD56DCB471C72AAC744CB7A8F32329CD5FD3F6EA4880468D69BDB841EFEB415'
}
try {
  if ((Get-Sha $TarLivrare) -ne $TarHash1466) { throw "arhiva $TarLivrare are alt hash" }
  J "arhiva OK ($TarHash1466, commit $Commit1466)"
  if ((Get-Sha $ConfigReal) -ne $ConfigHash) { throw "componente.json are alt hash decat cel revizuit ($ConfigHash) - STOP (schimbarea cere hash nou in raport si in instaleaza_pornire_ADMIN.ps1)" }
  J "componente.json OK ($ConfigHash)"
  if (Test-Path -LiteralPath $Livrare) { J "dosarul $Livrare exista deja: NU il suprascriu, doar il verific" }
  else {
    [void](New-Item -ItemType Directory -Path $Livrare)
    $r = Invoke-Proces (Join-Path $env:SystemRoot 'System32\tar.exe') @('-xf', $TarLivrare, '-C', $Livrare) 'tar'
    J-Linii $r.err
    if ($r.cod -ne 0) { throw "tar a iesit cu codul $($r.cod)" }
    J "dezarhivat in $Livrare"
  }
  $gasite = @(Get-ChildItem -LiteralPath $Livrare -Recurse -Force -File | ForEach-Object { $_.FullName.Substring($Livrare.Length + 1) })
  $inPlus = @($gasite | Where-Object { -not $Asteptat.Contains($_) })
  if ($inPlus.Count) { throw ('fisiere in plus in livrare: ' + ($inPlus -join ', ')) }
  foreach ($k in $Asteptat.Keys) {
    $f = Join-Path $Livrare $k
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "lipseste din livrare: $k" }
    if ((Get-Sha $f) -ne $Asteptat[$k]) { throw "hash diferit: $k" }
  }
  J ("toate cele {0} fisiere au hash-ul asteptat" -f $Asteptat.Count)
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
