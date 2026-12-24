# pas6_smoke.ps1 - Gemini v4.6.7c (PR #1493; peste v4.6.7b r2), pasul 6 din RUNBOOK (NE-elevat, dupa markerul de la pasul 5): proba prin lansatorul unic run_paw.
#   gem -> ultima linie PAW_GATA, iar in jurnal GEM_MODEL: Automat (un mesaj de proba "Raspunde exact: PAW_TEST_OK", chat nou)
#   jak -> ultima linie PAW_GATA
#   cop -> refuzul clar: ultima linie PAW_EROARE ... COP_BLOCAT (NIMIC trimis; toate conversatiile GPT-ului sunt read-only).
#          Orice altceva la cop (PAW_GATA, timeout, alta eroare) = STOP. -FaraCop sare peste el = proba INCOMPLETA (iesire 3).
# Iesire: 0 + "OK pas6_smoke" / 1 + "EROARE pas6_smoke <motiv>" / 3 + "INCOMPLET pas6_smoke" (cu -FaraCop). Fisier ASCII.
param([switch]$FaraCop)
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot 'pas6_smoke'
$RunPaw = "$Bin\run_paw.cmd"
$DirOut = 'C:\Users\Public\paw-data\out'
$Cmd = Join-Path $env:SystemRoot 'System32\cmd.exe'
function Invoke-RunPaw([string[]]$Argumente, [string]$Eticheta, [int]$TimeoutS) { Invoke-Proces $Cmd (@('/c', $RunPaw) + $Argumente) $Eticheta $TimeoutS }
function Get-UltimaLinie([string]$f) {
  if (-not (Test-Path -LiteralPath $f)) { return '' }
  $l = @(Get-Content -LiteralPath $f -Encoding UTF8 | Where-Object { $_.Trim() -ne '' })
  if ($l.Count) { [string]$l[-1] } else { '' }
}
try {
  # 22.12: dupa v4.6.7c (PR #1493, peste v4.6.7b r2) testul de canal (pasul 5) valideaza paza v4.6.7c, deci si smoke-ul o cere pe ea + markerul ei
  if ((Get-Sha "$Bin\gemini_pw.py") -ne $GemHashV467c) { throw 'gemini_pw.py instalat nu e v4.6.7c' }
  if (-not (Test-Path -LiteralPath $GemMarker) -or (Get-Content -LiteralPath $GemMarker -Raw) -cnotmatch ('^CANAL_VALIDAT ' + $GemHashV467c + ' \S+ Razvan-v467c\s*$')) { throw 'markerul v4.6.7c lipseste (pasul 5 nu e terminat) - lansatorul ar refuza gem' }
  $Id = Get-Date -Format 'yyyyMMdd-HHmmss'
  $B = "C:\Users\Public\paw-data\brief\smoke-v467-$Id.md"
  'Raspunde exact: PAW_TEST_OK' | Set-Content -LiteralPath $B -Encoding ASCII
  # gem
  $lg = "$DirOut\smoke-v467-gem-$Id.log"
  $r = Invoke-RunPaw @('gem', $B, $lg, 'argon') 'gem' 900
  $u = Get-UltimaLinie $lg
  J "gem: cod $($r.cod), ultima linie: $u"
  if ($u -notmatch '^PAW_GATA') { throw "gem: asteptat PAW_GATA (vezi $lg)" }
  if (@(Get-Content -LiteralPath $lg -Encoding UTF8 | Where-Object { $_ -cmatch 'GEM_MODEL: (Gemini )?Automat' }).Count -eq 0) { throw "gem: lipseste GEM_MODEL: Automat in $lg" }
  # jak
  $lj = "$DirOut\smoke-v467-jak-$Id.log"
  $r = Invoke-RunPaw @('jak', $B, $lj) 'jak' 900
  $u = Get-UltimaLinie $lj
  J "jak: cod $($r.cod), ultima linie: $u"
  if ($u -notmatch '^PAW_GATA') { throw "jak: asteptat PAW_GATA (vezi $lj)" }
  # cop (doar refuzul)
  # r2 (Jakarinos r1 P1): DOAR refuzul explicit COP_BLOCAT read_only e proba; orice alta eroare (timeout, tab lipsa) nu dovedeste
  # ca nimic nu a plecat = EROARE. -FaraCop = proba INCOMPLETA (iesire 3), nu OK.
  if (-not $FaraCop) {
    $lc = "$DirOut\smoke-v467-cop-$Id.log"
    $r = Invoke-RunPaw @('cop', $B, $lc, '6ae06a05') 'cop' 300
    $u = Get-UltimaLinie $lc
    J "cop: cod $($r.cod), ultima linie: $u"
    if ($u -notmatch '^PAW_EROARE .*COP_BLOCAT read_only') { throw "cop: asteptat PAW_EROARE ... COP_BLOCAT read_only, vazut '$u' - STOP, la chat ($lc)" }
    J 'cop: refuz clar COP_BLOCAT read_only (nimic trimis) - asteptat'
  }
  J 'DUPA SMOKE (coordonatoarea): registru_automatizari + randul run_paw din public.automatizari (Gemini: model Automat, v4.6.7; Copilot: decizia C)'
  if ($FaraCop) { J 'INCOMPLET pas6_smoke: gem + jak OK, proba cop SARITA (-FaraCop) - nu e OK complet'; exit 3 }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
