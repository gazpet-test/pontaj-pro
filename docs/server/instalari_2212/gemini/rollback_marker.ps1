# rollback_marker.ps1 - Gemini v4.6.7, a doua parte a Rollback-ului (NE-elevat, DUPA rollback_ADMIN.ps1): pune la loc markerul
# canalului copiat la pasul 2 (gem_canal_validat.v466, legat de v4.6.6 AC8773B8...). Dupa el `gem` porneste din nou cu v4.6.6, dar pe
# pagina Gemini din 20.12 refuza ca in incident (user-agent in zona 3: sigur, nimic trimis); `cop` revine la TimeoutError dupa 30 s.
# Iesire: 0 + "OK rollback_marker" / 1 + "EROARE ...". Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot 'rollback_marker'
try {
  $instalat = Get-Sha "$Bin\gemini_pw.py"
  if ($instalat -ne $GemHashVechi) { throw "gemini_pw.py instalat = $instalat, nu v4.6.6: rollback_ADMIN.ps1 nu s-a terminat - NU pun markerul" }
  $copie = $GemMarker + $SufVechi
  if (-not (Test-Path -LiteralPath $copie)) { throw "nu exista $copie (pasul 2 nu a gasit marker v4.6.6): gem ramane refuzat - sigur" }
  $m = (Get-Content -LiteralPath $copie -Raw).Trim()
  if ($m -notmatch ('^CANAL_VALIDAT ' + $GemHashVechi + ' ')) { throw "copia $copie nu e markerul lui v4.6.6 - NU o pun la loc" }
  Copy-Item -LiteralPath $copie -Destination $GemMarker -Force
  J "markerul v4.6.6 pus la loc: $GemMarker"
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
