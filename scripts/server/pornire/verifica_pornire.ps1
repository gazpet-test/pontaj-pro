# verifica_pornire.ps1 - spune OK / LIPSA / AVERTISMENT / INFO pentru fiecare componenta a serverului AI. DOAR CITIRE:
# nu porneste, nu opreste, nu navigheaza / reincarca taburi (CDP: doar GET /json/list), nu trimite mesaje, nu citeste secrete.
#
# Folosire:
#   powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1                 # tabel pentru om
#   powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1 -Json           # JSON pe stdout (paznicul WhatsApp etc.)
#   ... -Componente edge9334,wa_colector                                                      # doar cele cerute
# Coduri de iesire: 0 = toate obligatoriile OK (pot exista AVERTISMENT / INFO); 1 = cel putin o componenta obligatorie LIPSA;
#                   2 = eroare de configurare / a scriptului (starea e NECUNOSCUTA, nu "OK").
# Contractul JSON (versiune 1): { versiune, generat_la, stare = OK|AVERTISMENT|LIPSA, windows{...},
#   componente: [ { id, tip, obligatoriu, stare, detaliu, taburi?: [ { id, gasite, stare } ] } ] }  - fara URL-uri, fara id-uri de conversatii.
param([string]$Config = '', [switch]$Json, [string[]]$Componente = @())
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Config) { $Config = Join-Path $aici 'componente.json' }
try {
  . (Join-Path $aici 'pornire_lib.ps1')
  $cfg = Read-ConfigPornire $Config
  $lista = @($cfg.componente)
  if ($Componente.Count -gt 0) {
    $cer = @($Componente | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $nec = @($cer | Where-Object { @($lista | ForEach-Object { $_.id }) -notcontains $_ })
    if ($nec.Count -gt 0) { throw ("componente necunoscute: " + ($nec -join ', ')) }
    $lista = @($lista | Where-Object { $cer -contains $_.id })
  }
  $acum = Get-Date
  $procese = Get-InstantaneuProcese
  $rez = @(foreach ($c in $lista) {
    try { Get-StareComponenta $c $cfg $procese $acum }
    catch { New-Rezultat $c 'LIPSA' ("eroare la verificare: " + $_.Exception.GetType().Name) }   # eroare != OK (L18)
  })
  $agregat = Get-StareAgregata $rez
  $win = $null; try { $win = Get-InfoWindows } catch {}
  if ($Json) {
    $o = [ordered]@{
      versiune = 1; generat_la = $acum.ToString('yyyy-MM-ddTHH:mm:sszzz'); stare = $agregat; windows = $win
      componente = @($rez | ForEach-Object {
        $x = [ordered]@{ id = $_.id; tip = $_.tip; obligatoriu = $_.obligatoriu; stare = $_.stare; detaliu = $_.detaliu }
        if ($_.date -and $_.date.ContainsKey('taburi')) { $x.taburi = @($_.date.taburi | ForEach-Object { [ordered]@{ id = $_.id; gasite = $_.gasite; stare = $_.stare } }) }
        $x
      })
    }
    [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
    $o | ConvertTo-Json -Depth 6
  } else {
    foreach ($r in $rez) { '{0,-12} {1,-20} {2}' -f $r.stare, $r.id, $r.detaliu }
    if ($win) { "INFO         windows              pornit la $($win.pornit_la); autologon $(if ($win.autologon) {'activ'} else {'INACTIV'}); repornire in asteptare: $(if ($win.repornire_in_asteptare) {'DA'} else {'nu'})" }
    "STARE: $agregat"
  }
  if ($agregat -eq 'LIPSA') { exit 1 } else { exit 0 }
} catch {
  $m = "VERIFICARE_EROARE: " + $_.Exception.Message
  if ($Json) { ([ordered]@{ versiune = 1; stare = 'NECUNOSCUT'; eroare = $m } | ConvertTo-Json) } else { $m }
  exit 2
}
