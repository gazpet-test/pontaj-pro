# verifica_pornire.ps1 - OK / LIPSA / NECUNOSCUT pentru fiecare componenta a serverului AI. DOAR CITIRE:
# nu porneste, nu opreste, nu navigheaza / reincarca taburi (CDP: doar GET /json/list), nu trimite mesaje, nu citeste secrete, nu scrie pe disc.
#
# Folosire:
#   powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1                 # tabel pentru om
#   powershell -NoProfile -ExecutionPolicy Bypass -File verifica_pornire.ps1 -Json           # JSON pe stdout (paznicul WhatsApp etc.)
#   ... -Componente edge9334,nas_z                                                            # doar cele cerute
# Coduri de iesire (doar componentele OBLIGATORII conteaza):
#   0 = toate OK; 1 = cel putin una LIPSA (confirmat: lipseste sau neutilizabila; are prioritate);
#   2 = NECUNOSCUT: cel putin una nu s-a putut verifica, sau config invalid / componenta ceruta necunoscuta / eroare a scriptului.
# Contractul JSON (versiune 2): { versiune, generat_la, stare = OK|LIPSA|NECUNOSCUT, windows{autologon, repornire_in_asteptare, pornit_la} | null,
#   componente: [ { id, tip, obligatoriu, stare = OK|LIPSA|NECUNOSCUT, detaliu, taburi?: [ { id, gasite, stare = OK|LIPSA|PREA_MULTE } ] } ] }.
#   La eroare: { versiune, stare = "NECUNOSCUT", eroare }. Fara URL-uri si fara id-uri de conversatii.
param([string]$Config = '', [switch]$Json, [string[]]$Componente = @())
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Config) { $Config = Join-Path $aici 'componente.json' }
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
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
  $rez = @(foreach ($c in $lista) { Get-StareSigura $c $cfg $procese $acum })
  $agregat = Get-StareAgregata $rez
  $win = $null; try { $win = Get-InfoWindows } catch {}
  if ($Json) {
    $o = [ordered]@{
      versiune = 2; generat_la = $acum.ToString('yyyy-MM-ddTHH:mm:sszzz'); stare = $agregat; windows = $win
      componente = @($rez | ForEach-Object {
        $x = [ordered]@{ id = $_.id; tip = $_.tip; obligatoriu = $_.obligatoriu; stare = $_.stare; detaliu = $_.detaliu }
        if ($_.date -and $_.date.ContainsKey('taburi')) { $x.taburi = @($_.date.taburi | ForEach-Object { [ordered]@{ id = $_.id; gasite = $_.gasite; stare = $_.stare } }) }
        $x
      })
    }
    $o | ConvertTo-Json -Depth 6
  } else {
    foreach ($r in $rez) { '{0,-11} {1,-20} {2}{3}' -f $r.stare, $r.id, $r.detaliu, $(if ($r.obligatoriu) { '' } else { ' (optional)' }) }
    if ($win) { "INFO        windows              pornit la $($win.pornit_la); autologon $(if ($win.autologon) {'activ'} else {'INACTIV'}); repornire in asteptare: $(if ($win.repornire_in_asteptare) {'DA'} else {'nu'})" }
    "STARE: $agregat"
  }
  exit (Get-CodIesire $agregat)
} catch {
  $m = "VERIFICARE_EROARE: " + $_.Exception.Message
  if ($Json) { ([ordered]@{ versiune = 2; stare = 'NECUNOSCUT'; eroare = $m } | ConvertTo-Json) } else { $m }
  exit 2
}
