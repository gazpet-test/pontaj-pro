# Paw v4.6.8 - jak pe Codex 0.179.0 + gpt-6.3-astra (NEINSTALAT) - raport

## Runda 9 (28.12.2026): deciziile owner-ului + intarirea shell-ului

Pasul 2b r8 rulat de coordonatoare: `Calibrare OK, cu DECIZIE DESCHISA: daemon_updates` + `Probe negative OK`; teste 97/98
(picat `RealNegatives.test_each_real_deviation_refused`, asteptare gresita in test, nu in sonda).

| Punct | Ce s-a facut | Unde | Teste |
|---|---|---|---|
| Decizia 1 (owner, **A**): `daemon_updates` acceptata | Acceptata DOAR ea, DOAR in forma din instantaneul real: un singur rand, stadiul `stable`, starea `true`. Alta stare (inclusiv `false`), alt stadiu, rand dublat sau lipsa = refuz; orice alta functie pornita in plus ramane refuz; `daemon_auto_start` ramane obligatoriu `false`. Ramane trimisa `false` in config.toml si in `-c` (lista oprita neschimbata, 39), iar config/read o raporteaza `false` (sonda neschimbata pe ea). Pasul 2b revine la `Calibrare OK` simplu (fara ramura de decizie). | `jak.ps1` `GetJakFeaturesAccepted` (nou), `AssertJakFeaturesList` (citeste si stadiul); RUNBOOK 2b | `Parity.test_accepted_exception_is_only_daemon_updates`; `FeaturesList` (lista reala = OK; `daemon_false`, `daemon_lipsa`, `daemon_dubla_true/false`, 5 stadii, `daemon_auto_start_true` = refuz) |
| Decizia 3 (coordonatoarea, intarire): `allow_login_shell = false` | Fixata `false` in profil (config.toml), in `-c` (`allow_login_shell=false`) si in `EXPECTED`; scoasa din instantaneul implicit (`DEFAULTS`: 120 -> 119 valori). `true` = `JAK_CONFIG_REFUZAT allow_login_shell`. | `GetJakConfig`, `GetJakOverrides`, `EXPECTED`, `DEFAULTS` | `Probe` (true / null / 0 = refuz), `RealShape` (119), `RealNegatives.login_shell_true`, `Parity` (override o data, 8 + 39) |
| Testul picat (r8) | In config/read REAL, `memory_tool = true` porneste si canonica `memories` (`true`); la `codex_hooks` / `connectors` canonica ramane `false`. Asteptarea si comentariul corectate dupa fixtura; sonda refuza pe `features` in toate trei cazurile. | `teste/test_jak_runtime.py` `RealNegatives` | idem |

**Calibrare pe binarul real (agentul, prin `node`, fara model, fara login, home temporar sters):** captura refacuta cu
profilul r9: config/read = profilul peste `DEFAULTS` exact (51 de origini, `allow_login_shell` din `sessionFlags`),
`configRequirements/read` identic, skills 0, `mcp list` gol, `features list` octet cu octet identic cu r8 (`daemon_updates
stable true`, `daemon_auto_start stable false`). Cele 14 probe negative reale (13 din r8 + `allow_login_shell=true`) au fost
refuzate cu motivul asteptat de un port al sondei; garda `features list` (port 1:1) accepta lista reala si refuza mutantii
de mai sus. Fixturi refacute: `fixtura_0179_raspuns.json`, `fixtura_0179_negative.json` (`features_list` neschimbata).

**Dovada `allow_login_shell` pe binar:** cu `false`, promptul (`debug prompt-input`, local) e identic cu cel cu `true` (unealta
`exec_command` pastreaza parametrul `login`); impunerea e la rulare - binarul contine refuzul "login shell is disabled by config;
omit `login` or set it to false." `features list` si sonda raman bune (mai sus). Efect: shell-ul PowerShell al lui jak porneste
fara profiluri (descrierea uneltei: "In PowerShell, false skips profiles").

**Dovada `daemon_updates` (decizia A):** neschimbata din r8 (vezi mai jos): `exec` nu porneste daemonul app-server-ului (bucla de
actualizare), iar dupa sonda / `features list` / `mcp list` / `exec --help` nu apare niciun fisier de daemon in home.

**DECIZIA 2 - DESCHISA (owner), fara schimbare de cod.** Uneltele de sub-agenti (`collaboration/*`: `spawn_agent`,
`send_message`, `followup_task`, `wait_agent`, `interrupt_agent`, `list_agents`) vin din catalogul `gpt-6.3-astra`, si cu
`multi_agent = false`. Dovezi fara model ca sub-agentii nu pot iesi din sandbox-ul / politica lui jak:
1. Schema reala `spawn_agent` (prompt-input): doar `fork_turns`, `message`, `model`, `reasoning_effort`, `task_name`,
   `timeout_ms` - niciun camp de sandbox / aprobare / permisiuni si nici `agent_type` (rol).
2. Rolurile incorporate in binar (`awaiter.toml`: `background_terminal_max_timeout`, `model_reasoning_effort`,
   `developer_instructions`; `explorer.toml` gol) nu seteaza `sandbox_mode` / `approval_policy`; un rol se aplica PESTE
   configuratia parintelui ("failed to apply role to config"). Roluri proprii doar prin tabelul `agents` - `null` in profil,
   orice valoare = refuz (sonda).
3. Mesajul incorporat pentru copil: "action-specific approvals belong to your ancestors ... live tool sessions and process
   handles are not inherited" - aprobarile date parintelui nu trec la copil (jak are oricum `approval_policy = never`).
4. Instructiunile modelului: aceleasi unelte, acelasi director; "Do not spawn sub-agents unless the user ... explicitly ask".
Limita: configuratia EFECTIVA a unui copil se vede doar intr-o rulare cu model (nefacuta). Variante pentru owner: A) se accepta
(acelasi proces, aceeasi configuratie read-only, dovezile 1-4); B) se cere o proba cu model pe un brief de test (o tura jak
care incearca `spawn_agent` + o scriere), apoi decizie; C) jak ramane pe 0.162.0 pana la o versiune fara catalogul de sub-agenti.

## Runda 8 (28.12.2026): sonda pe forma REALA a lui 0.179.0

Pasul 2b rulat de chat pe binarul real a refuzat profilul curat (`JAK_CONFIG_REFUZAT windows`). Politica ramane aceeasi
(orice abatere = refuz); s-a schimbat doar referinta: in loc de "tot ce nu e in profil e null / gol" (fals pe 0.179.0),
configuratia efectiva se compara cu un INSTANTANEU exact al valorilor implicite din 0.179.0, scris in sonda. In aceasta
runda agentul a putut rula Codex 0.179.0 prin `node` (fara model, fara login, `CODEX_HOME` temporar sters dupa):
raspunsurile reale sunt fixturile noi din `teste/`.

| Cauza (2b real) | Reparatie | Unde | Teste |
|---|---|---|---|
| `windows.allow_mxc: null`; config/read completeaza implicitele fara origine | `DEFAULTS` = instantaneul exact al configuratiei efective 0.179.0 fara frunzele profilului jak (98 de chei, cheie + tip + valoare; null = nesetat, doar pentru cheile din instantaneu). `validate()`: intai cheile profilului (EXPECTED + `features` + `projects`) exact, apoi orice cheie necunoscuta = `cheie_in_plus`, lipsa = `cheie_lipsa`, alta valoare = `valoare_implicita`. Dovada: configuratia reala = `DEFAULTS` + profil, identic. | `jak_config_probe.py` `DEFAULTS`, `profile`, `merged`, `wanted`, `validate` | `RealShape` (fiecare din cele 120 de valori implicite schimbata / stearsa, camp / cheie in plus), `Probe`, `RealNegatives` |
| Provenienta | Neschimbata pentru tot ce conteaza: fiecare frunza a profilului (50) cere origine din stratul ei; o valoare fara origine e admisa DOAR daca nu e in profil SI e exact cea din instantaneu (orice abatere fara origine = `origine_lipsa`). | `validate_origins` | `RealShape` (implicitele fara origine trec, cele schimbate nu; fiecare din cele 50 de origini reale stearsa pe rand = refuz) |
| `features` are functii implicite true si un null | `DEFAULTS.features` = 14 functii neoprite din config/read (valori exacte, `network_proxy` null). Restul = cele oprite din profil, exact `false`. | `DEFAULTS['features']` | `RealShape`, `RealNegatives` (`functie_true_in_plus`, `functie_implicita_oprita`, `functie_oprita_repornita`) |
| `configRequirements` nu e null | `REQUIREMENTS` = raspunsul exact pentru profilul jak (`allowedLoginMethods ["chatgpt"]`, `allowLocal true`, restul null). Dovada: deriva din `forced_login_method` (profil gol = null, "api" = ["api"]); comparat EXACT, orice alta forma = `requirements`. | `validate_requirements` | `ProbeProtocol`, `Layers`, `RealShape` (>250 de mutanti pe cerinte) |
| `features list` fara `codex_hooks` / `connectors` / `memory_tool` | Aliasuri dovedite pe binar: `codex_hooks`->`hooks`, `connectors`->`apps`, `memory_tool`->`memories` (aliasul singur muta canonica; nu apar in lista). Acceptate doar ABSENTE din lista, cu canonica prezenta si `false`. Raman oprite in config / override. | `jak.ps1` `GetJakFeatureAliases`, `AssertJakFeaturesList`; sonda (alias true = `features`) | `FeaturesList` (~336 de cazuri), `RealNegatives` (cele 3 aliasuri puse true) |
| Functii true necunoscute | Instantaneu exact al functiilor pornite (`GetJakFeaturesTrue`, 64): orice true in plus / lipsa / alta stare = refuz. Analizate pe rand cele riscante: 12 oprite acum (`shell_snapshot`, `goals`, `multi_agent`, `workspace_dependencies`, `code_mode_host`, `browser_use_full_cdp_access`, `in_app_chat`, `in_app_dictation`, `in_app_local_automation`, `in_app_voice`, `auth_elicitation`, `tool_call_mcp_elicitation`; total oprite 39). Fiecare dovedita true->false in `features list`; `debug prompt-input` identic inainte / dupa (uneltele vazute de model nu se schimba; martor: prompt-input reactioneaza la `sandbox_mode` si la `view_image` oprit). `unified_exec` nu se poate opri (binarul ignora flagul; catalogul modelului cere shell unified_exec): ramane in instantaneu. | `GetJakFeaturesOff`, `GetJakFeaturesTrue`, `GetJakConfig`, `FEATURES_OFF` | `Parity` (paritate pe 39, instantaneul true = lista reala minus `daemon_updates`) |
| `daemon_updates` TRUE desi e pus false | NU e acceptata: `AssertJakFeaturesList` refuza exact `daemon_updates`. Dovada: ramane true cu config false, `-c` false si `--disable`; binarul spune ca se poate configura DOAR prin cerinte administrate locale (`requirements.toml`). Codul ei e in daemonul app-server-ului (bucla de actualizare), pornit din interfata interactiva; `exec --help` nu il mentioneaza, iar dupa sonda / `features list` / `mcp list` / `exec --help` nu apare niciun fisier de daemon in home. **DECIZIE DESCHISA** (mai jos). | `GetJakFeaturesTrue` (fara ea) | `FeaturesList` (lista reala = exact `jak_features_active_sau_necunoscute: daemon_updates`) |
| Proiectul dublat (cheia cu ghilimele) | Venea din `-c projects."<cale>"` (Codex nu desparte cheia). Scos din override-uri; proiectul (`untrusted`) vine doar din config.toml, iar sonda cere `projects` EXACT. | `GetJakOverrides`, `InvokeJak`, `PROJECTS` | `Parity.test_overrides`, `RealNegatives.proiect_dublura_r7` |

**Jakarinos r8/r1 (NO-GO, P2):** `validate_origins` sarea peste liste, deci `notify = []` (profil, fara origine pe binarul
real) trecea si scos din toate straturile. Reparat: listele / tabelele GOALE din profil (sau diferite de instantaneu), fara
origine, se dovedesc prin straturi - cel putin un strat raportat contine la acea cale exact valoarea efectiva si niciunul
alta (`origine_lipsa` altfel). Test: `RealShape.test_empty_profile_containers_proved_by_layers` (scos din toate straturile,
alta valoare intr-un strat, implicit `[]` -> `{}`; calea reala trece).

Fixturi noi (raspunsuri reale ale binarului, calea home inlocuita cu cea a instalarii): `fixtura_0179_raspuns.json`
(config/read, configRequirements/read, skills/list), `fixtura_0179_features_list.txt` (254 de functii),
`fixtura_0179_negative.json` (13 probe reale pe binar, cu motivul exact al sondei).

**Decizii deschise (Razvan)** - r9: 1 = A (acceptata exact `stable true`), 3 = fixat `false`; 2 ramane deschisa (runda 9):
1. `daemon_updates`: A) se accepta true in instantaneu (`exec` nu porneste daemonul; dovada de mai sus); B) `requirements.toml`
   local administrat cu `[features] daemon_updates = false` - cere relaxarea `AssertJakRules` (azi orice fisier de cerinte =
   refuz) si poate atinge cdx; C) refuz in continuare, jak ramane pe 0.162.0. Pana la decizie jak REFUZA pe 0.179.0.
2. Catalogul modelului `gpt-6.3-astra` da modelului unelte de colaborare (sub-agenti) indiferent de `features.multi_agent`;
   sub-agentii au acelasi sandbox read-only, iar instructiunile modelului spun sa nu-i creeze decat la cerere. De acceptat sau nu.
3. `allow_login_shell = true` e implicit in 0.179.0 (si in instantaneu): shell-ul poate fi pornit ca "login". De decis daca
   se fixeaza `false` in profil (runda noua, cheie in plus in EXPECTED).

NERULATE de agent in r8: `python` si `powershell` cu scripturi cer aprobare in aceasta sesiune. Testele Python si copia
pasului 2b se ruleaza de chat; echivalentul pe binar s-a facut prin `node` (aceleasi cereri app-server, aceeasi validare
portata, aceleasi 13 probe negative + calibrarea: refuz doar pe `daemon_updates`).

## Rebazare r7 (28.12.2026): baza = Gemini v4.6.7c, instalat azi

v4.6.7c (PR #1493 head `c637bdcb`: `gemini_pw.py` `6208C95C...`, `SHA256.json` `3DC39330...`) s-a instalat pe 28.12 si testul ei de
canal a trecut (marker `Razvan-v467c`). Fata de r6 se schimba DOAR baza: `run_paw_v464` = pachetul v4.6.7c (merge),
`run_paw_v468/gemini_pw.py` = copia lui octet cu octet, linia `gemini_pw.py` din `SHA256.json`. `jak.ps1`, `jak_config_probe.py`,
`install.ps1`, `run_paw.ps1` si fisierele cdx: NEATINSE (aceleasi hash-uri ca la r5 / r6).

## Rebazare r6 (22.12.2026): baza = Gemini v4.6.7b, nu v4.6.6

Pe 22.12 s-a instalat v4.6.7 (PR #1467: `gemini_pw.py` `095A8556...`, `cgpt_pw.py` `F2356E7C...`, `SHA256.json` `5457CA74...`),
iar testul ei de canal a picat la 5b (refuz corect, cod gresit); corectura e v4.6.7b (PR #1493, doar `gemini_pw.py` + linia lui din
manifest, `E045DB75...`). Ordinea propusa: **v4.6.7b, apoi v4.6.8**. Fata de r5, aici se schimba DOAR baza (nimic din delta jak):
- branch-ul include v4.6.7 + v4.6.7b (merge, fara rescrierea istoricului): `run_paw_v464` = pachetul v4.6.7b;
- `run_paw_v468/gemini_pw.py` = copia octet cu octet a lui v4.6.7b; `SHA256.json`: linia `gemini_pw.py` = `E045DB75...` (celelalte 8
  neschimbate = cele instalate azi; cele 3 jak neschimbate fata de r5);
- `jak.ps1`, `jak_config_probe.py`, `install.ps1`, `run_paw.ps1` si fisierele cdx: NEATINSE (aceleasi hash-uri ca la r5 si ca in bin).
`AssertJakDelta` cere ca tot ce nu e jak sa fie exact ce e in `bin`: cu v4.6.7 instalat si v4.6.7b neinstalat, pasul 2 / `JakRuntime`
refuza la `gemini_pw.py` (sigur) pana se instaleaza v4.6.7b. Daca v4.6.7b mai trece prin runde de review, copia de aici se reface
pe hash-ul final. `cgpt_pw.py` nu e in manifest (helper vechi): faza `JakRuntime` nu il atinge.

## Runda 5 (dupa NO-GO Jakarinos r4) - ce s-a reparat

| Punct r4 | Reparatie | Unde | Teste |
|---|---|---|---|
| P2 `JakRollback` refuza cand `bin_inainte.json` lipseste, deci nu curata resturile unei instalari oprite brusc inainte de marker | Faza `JakRollback`: fara marker NU mai refuza; apeleaza `RestoreJakState` (aceeasi functie ca revenirea automata), care sterge doar resturile din audit (`jak-home-config.toml.v466`, `bin_inainte.json.paw-nou`) si scrie `Nimic de revenit`; fara resturi = acelasi mesaj, cod 0. Pe aceasta cale `cdx_inainte.json` nu e citit (poate fi scris pe jumatate). Garda noua in `RemoveJakPreMarker` (ambele cai): marker lipsa DAR urme de dupa marker (`bin_nou.json`, `bin-staged/retired/anulat-v468-<id>`, `codex\0.179.0-<id>`, `codex\partial-...`) = stare contradictorie, refuz `jak_audit_fara_marker_contradictoriu`, nimic sters (copia config poate fi singura copie a config-ului vechi). | `install.ps1` faza `JakRollback`; `jak.ps1` `RemoveJakPreMarker` (+ apelantii din `InstallJakBin` / `RestoreJakState`); `RUNBOOK_RAZVAN.md` sectiunea de revenire | `PublicJakRollback` (blocul `JakRollback` EXTRAS din `install.ps1` si rulat ca proces; oprire reala cu `[Environment]::Exit` la `copie_config`, `scriere_temp:` / `scriere_acl:bin_inainte.json` -> resturile exista, revenirea publica le sterge, de doua ori, bin / config / foldere neatinse); fara resturi + `cdx_inainte.json` stricat = cod 0, nimic schimbat; instalare reusita revenita pe calea publica; instalare reusita cu markerul (si `bin_nou.json`) sters = refuz, nimic sters; folder de dupa marker fara marker = refuz |

## Runda 4 (dupa NO-GO Jakarinos r3) - ce s-a reparat

| Punct r3 | Reparatie | Unde | Teste |
|---|---|---|---|
| P2 esecul unei scrieri atomice poate lasa `<tinta>.paw-nou` | `WriteJakFileAtomic`: tot ce urmeaza crearii temporarului (scriere, ACL, `File.Replace` / `Move`) sta intr-un `try`; `finally` sterge temporarul creat de ACEST apel (`RemoveJakFile`: doar fisier simplu, fara reparse / hardlink; folder in locul lui = refuz, nimic sters). Tinta nu e stearsa niciodata. Exceptie unica: tinta exista inainte si acum lipseste (ReplaceFile fara copie de rezerva poate pierde tinta) - temporarul e singura copie, ramane si eroarea il numeste (`jak_temporar_ramas`); jak refuza un config lipsa, iar revenirea rescrie config.toml si cand lipseste. Audit inainte de marker: copia config + `bin_inainte.json` in acelasi `try`; esec fara marker = `RemoveJakPreMarker` sterge copia config si temporarul markerului (copia nu exista inainte - verificat - deci e a acestui apel). `RestoreJakState`: fara marker sterge aceleasi resturi; la final, dupa ce bin + config sunt verificate, sterge temporarele ramase dupa o cadere (`config.toml.paw-nou`, `bin_inainte.json.paw-nou`, `bin_nou.json.paw-nou`). | `jak.ps1` `WriteJakFileAtomic`, `RemoveJakFile`, `RemoveJakPreMarker`, `InstallJakBin` (inceput), `RestoreJakState` (inceput + final) | `InstallRollback`: `test_failed_atomic_write_leaves_no_temp` (esec injectat dupa scriere si dupa ACL, pe `config.toml` si `bin_nou.json`, fara si cu revenire: niciun `.paw-nou`, config vechi, markerul pastrat), `test_failure_before_marker_leaves_audit_empty` (scenariul din review: `copie_config` si cele doua puncte din scrierea markerului, fara / cu revenire: audit gol), `test_real_replace_failure_keeps_old_config` (esec REAL al `File.Replace`: config.toml deschis de alt proces fara drept de stergere), `test_restore_removes_temps_left_by_a_crash`, `test_temp_that_is_a_directory_is_refused_untouched`; `STEPS` + `copie_config`, `assert_restored` verifica si auditul; `AtomicWrite.test_lost_target_keeps_the_only_copy` |

Acelasi tipar in afara deltei jak: `run_paw.ps1` `ScrieGemLucrari` (registrul Gemini) sterge temporarul in `finally`
doar dupa scriere; un esec la scriere (disc plin) il poate lasa (nume unic `gem-<guid>.tmp`, nefolosit de nimeni).
`run_paw.ps1` e legat de certificatul cdx si trebuie sa ramana octet cu octet cel instalat, deci NU e atins aici;
propus pentru versiunea urmatoare a lansatorului.

## Runda 3 (dupa NO-GO Jakarinos r2) - ce s-a reparat

| Punct r2 | Reparatie | Unde | Teste |
|---|---|---|---|
| P1 #1 instructiuni din parintii repo-ului | Garda pe disc urca prin TOTI parintii repo-ului pana la radacina discului si refuza `.agents`, `AGENTS.md` si `AGENTS.override.md` (lista unica `GetJakParentRefused`; fisier SAU folder, orice capitalizare - NTFS). Exceptia ramane doar `AGENTS.md` din radacina repo-ului. `.codex` din parinti ramane admis (= home-ul Codex al contului, nu e strat de proiect; sonda refuza oricum orice strat `project`). Runbook 2b: proba negativa noua `parinte_disc` (AGENTS.md deasupra unui repo de proba) + ce faci daca garda refuza deja pe `gazpet-erp`. | `jak.ps1` `GetJakParentRefused`, `AssertJakNoExternalContent` (bucla parintilor); runbook 2b (d) | `ExternalContent.test_parent_instructions_refused` (8 plantari pe 2 niveluri, fisier / folder / capitalizari, si prin `AssertJakHome`), `test_parent_list_and_repo_exception`; fixturile `ExternalContent` mutate in `%TEMP%` (parintii = profilul contului, `C:\Users`, `C:\`, ca la `gazpet-erp`: un AGENTS.md real acolo pica si testul) |
| P1 #2 provenienta nedovedita (`origins: {}` trecea) | `validate_origins()` (chemata din `validate_layers`): `origins` gol = refuz; FIECARE valoare setata (scalar ne-null) din configuratia efectiva are o origine la calea ei sau la lista care o contine (ambele forme Codex: liste pe index sau intregi); fiecare origine indica o valoare reala (scalar / lista; tabel, null sau lipsa = `origine_in_plus`); originea numeste EXACT UN strat raportat (nume identic + aceeasi versiune, altfel `origine_strat`); stratul contine la acea cale EXACT valoarea efectiva (tip strict, altfel `origine_valoare`); chei cu puncte care se suprapun = `origine_ambigua`. | `jak_config_probe.py` `validate_layers`, `validate_origins`, `config_nodes`, `node_at` | `Layers`: `test_empty_origins_refused` (scenariul din review), `test_each_missing_origin_refused` (fiecare din cele 38 de valori efective - 10 politici / setari, 27 de functii, proiectul - pe rand), `test_origin_must_name_a_reported_layer`, `test_origin_layer_must_hold_the_effective_value`, `test_origin_for_unset_or_table_refused`, `test_origins_not_a_mapping_of_objects_refused`, `test_ambiguous_dotted_keys_refused`, `test_full_origins_both_list_forms_accepted`; fixtura = straturile reale (`Parity.test_fixture_layers_are_the_real_config`: config.toml jak + override-urile lansatorului parsate cu tomllib) |
| P2 `Install` complet nu fixa cdx pe 0.162.0 | Parametrul `-CdxCodexVersion` scos. Constanta `GetCdxPinnedVersion` = `0.162.0` + `AssertCdxInstallPackage` (nume si versiune, comparatie exacta), chemata o singura data in faza `Install`, inainte de orice copiere. Un apel vechi cu `-CdxCodexVersion 0.179.0` e respins de PowerShell la legarea parametrilor, inainte de prima linie a scriptului. | `install.ps1` param, `GetCdxPinnedVersion`, `AssertCdxInstallPackage`, faza `Install` | `CdxPinnedVersion` (AST: niciun parametru / variabila `CdxCodexVersion`; functiile reale extrase din AST: doar `@openai/codex@0.162.0` trece, 0.179.0 / 0.162.1 / spatiu / gol / alt nume / alta capitalizare = refuz; un singur apel, inainte de copiere; `install.ps1 -CdxCodexVersion 0.179.0` = eroare de parametru, nimic creat) |

Ramane declarat (r3): forma `origins` din 0.179.0 (cheie cu puncte pe fiecare valoare, liste pe index sau intregi) e
cea din protocolul app-server; daca binarul real raporteaza altfel, profilul curat e refuzat la calibrarea 2b
(`origine_*`), adica sonda se opreste, nu trece. Verificarea parintilor nu putea fi facuta din contul redari@
(listarea profilului e blocata): pasul 2b o face oricum (`AssertJakNoExternalContent $Home179 $Repo`).

## Runda 2 (dupa NO-GO Jakarinos r1) - ce s-a reparat

| Punct r1 | Reparatie | Unde | Teste |
|---|---|---|---|
| P1 #1 sonda nu refuza orice abatere | `config/read` cu `includeLayers: true`. `validate()` = lista alba COMPLETA: valori exacte (tip strict, `False != 0`) pentru model, efort, `approval_policy`, `sandbox_mode`, login, stocarea credentialelor, actualizare, notify, `[windows]`, `[skills]`; functiile = exact cele 27 (in plus doar `false`); `projects` doar `untrusted`; ORICE alta cheie trebuie sa fie null / goala (furnizori de modele, profiluri, instructiuni, URL-uri, `linked_codex_home` etc. = refuz). `validate_layers()`: straturi permise doar `user` (EXACT `CODEX_HOME\config.toml`), `sessionFlags` (override-urile lansatorului), `system` GOL si `packagedDefaults` (incorporat in binar); `project` (si dezactivat), `profile`, `mdm`, `enterpriseManaged`, `legacyManagedConfig*`, necunoscut = refuz; provenienta fiecarei chei (`origins`) doar din straturile permise. `configRequirements/read`: cerinte administrate (registru, requirements.toml, MDM, cloud) trebuie sa lipseasca. Override-uri noi: `approval_policy`, `sandbox_mode`, `skills.*`. Refuzul spune motivul (nume de cheie, fara valori). | `jak_config_probe.py` (tot), `jak.ps1` `GetJakOverrides`, `AssertJakMcp` | `Probe` (fiecare cheie schimbata / lipsa, politica / sandbox, chei in plus, functii in plus, proiecte), `Layers`, `ProbeProtocol` (cap-coada pe un app-server fals JSON-RPC: cererile trimise exact, refuz pe politica, strat project, cerinte, skills, erori RPC, fara `CODEX_HOME`), `Parity.test_probe_expected_is_exactly_the_config` |
| P1 #2 absenta skills / config extern nedemonstrata | (a) config: `skills.include_instructions = false`, `skills.bundled.enabled = false` (+ override). (b) la rulare: sonda cere `skills/list` (cu `forceReload`) = zero skills si zero erori, si refuza orice strat `project`. (c) pe disc, inainte SI dupa sonda (`AssertJakHome`): `AssertJakNoExternalContent` refuza `AGENTS.md` / `AGENTS.override.md` / `agents` / `hooks` / `hooks.json` / `prompts` / `plugins` / `.agents` in jak-home, orice skill in `jak-home\skills` (admis doar `.system`, scris de Codex din binar), `~\.agents`, `.codex` / `.agents` / `AGENTS.override.md` in repo, `.agents` in parintii repo-ului; `ProgramData\OpenAI\Codex\skills` / `AGENTS*.md` refuzate in `AssertJakRules`. (d) runbook 2b: probe NEGATIVE pe binarul 0.179.0 real (cheie in plus, skill pus in home, `.codex` de proiect) care trebuie refuzate inainte de instalare. | `jak.ps1` `GetJakConfig`, `AssertJakNoExternalContent`, `AssertJakHome`, `AssertJakRules`; runbook 2b | `ExternalContent` (19 locuri plantate, cazurile admise, garda chemata din `AssertJakHome`), `Policies.test_system_root_skills_and_agents_refused`, `Layers.test_disabled_project_layer_still_refused`, `Layers.test_skills_inventory` |
| P1 #3 instalare / revenire pe jumatate | Nicio copiere fisier cu fisier in `bin` activ. `InstallJakBin`: salveaza config + amprenta completa a lui `bin` (`bin_inainte.json`, scris ultimul, atomic), pregateste `bin-staged-v468-<id>` complet (copia lui `bin` + delta jak + pointeri), runtime-ul intr-un folder `partial-...` sters la esec si redenumit doar dupa verificare, verifica copia fata de `bin` (tot ce nu e jak = acelasi hash, nimic in plus), apoi comuta prin 2 redenumiri de folder (cu anulare) si config.toml prin `File.Replace` (`WriteJakFileAtomic`). `RestoreJakState` (aceeasi pentru esecul instalarii si pentru `JakRollback`): reluabila si idempotenta din orice punct (bin lipsa intre redenumiri, bin nou, bin vechi), refuza fara sa atinga nimic daca `bin` a fost schimbat din afara, verifica bin + config, apoi sterge folderele noi. Orice stare intermediara e refuzata de jak (bin complet + config nepotrivit). | `jak.ps1` `InstallJakRuntime`, `InstallJakBin`, `RestoreJakState`, `WriteJakFileAtomic`, `RemoveJakTree`, `CopyJakBinTree`; `install.ps1` JakRuntime / JakRollback | `InstallRollback`: succes, esec injectat la FIECARE din cei 8 pasi + revenire completa, folder partial sters de instalare, revenire idempotenta, revenire intrerupta la fiecare din 4 pasi si reluata, cadere intre redenumiri, bin schimbat dupa instalare = refuz neatins, fisier blocat (pachet / bin) in timpul pregatirii; `AtomicWrite` |
| P2 proba certificatului doar pe `binding.bin` | Pasul 4 compara legatura COMPLETA (`AssertCdxHashes $b $c.binding`: WFP, ACL auth / home, manifest, node, versiune, identitate, izolare, bin) si ruleaza `GetCdxAuthorization` din `cdx.ps1` instalat (exact verificarea lansatorului: PASS, 20 probe, politica, retea, patch parinte, cont ne-elevat); permisul de certificare prezent = STOP. | `RUNBOOK_RAZVAN.md` pasul 4 | `CdxCertificate` (cod real `cdx.ps1`: valid; fiecare camp al legaturii din afara `bin` schimbat = refuz; campuri de certificat; textul pasului 4) |

Ramane declarat (nu se poate dovedi static): forma exacta a raspunsurilor app-server 0.179.0 (`origins`, `layers`,
`skills/list`, `configRequirements/read`) e luata din sirurile binarului; daca difera, sonda REFUZA (nu trece), iar pasul 2b
o arata cu motivul inainte de instalare. La fel, o valoare implicita nenula a lui 0.179.0 pe o cheie neprevazuta = refuz
la 2b, runda noua (nu ocolire). Fereastra dintre sonda si pornirea `exec` (acelasi cont ar putea scrie un skill in jak-home)
ramane risc rezidual: garda pe disc ruleaza si dupa sonda, iar `include_instructions = false` tine lista de skills in afara
promptului.

## Baza: ce e instalat azi

**Actualizat la r6 (22.12):** baza e v4.6.7b (vezi "Rebazare r6" sus). Textul de mai jos e starea de la r1-r5 (21.12).

`C:\ProgramData\Gazpet\Paw\bin` = octet cu octet `docs/paw/run_paw_v464` (v4.6.6): toate cele 12 fisiere si
`SHA256.json` au acelasi SHA256 (comparat pe server, 21.12.2026). v4.7 (cxw, `run_paw_v47`) NU e instalat
(`run_paw.ps1` si `install.ps1` difera), iar v4.6.7 (PR #1467, Gemini/Copilot) e deschis, neinstalat.
De aceea incrementul e **v4.6.8 peste v4.6.6**, in folder nou `run_paw_v468` (pachet complet, 12 fisiere; cele
9 neschimbate sunt copii exacte, git le stocheaza o singura data). Daca #1467 se instaleaza primul, v4.6.8 se
rebazeaza (pasul 2 din runbook si `AssertJakDelta` refuza altfel, sigur).

## Ce se schimba

| Fisier | Schimbare |
|---|---|
| `jak.ps1` | `GetJakRuntime` citeste `jak_install.json` + `jak_runtime_manifest.json` (schema 1, `kind=jak`, versiunea `0.179.0` ca parametru unic `GetJakCodexVersion`, folder `0.179.0-*`, `package.json` 0.179.0), FARA cadere pe `cdx_install.json`. Config: `model = "gpt-6.3-astra"`, `model_reasoning_effort = "high"`, `check_for_update_on_startup = false`, 27 de functii oprite (lista unica `GetJakFeaturesOff`). Override-urile `-c` forteaza aceleasi 27 + actualizarea. `AssertJakFeaturesList` (lista completa, nu 5). Politicile din registru refuzate. Functii de instalare (`InstallJakRuntime`, `GetJakPackageTreeSha256`, `AssertJakDelta`). |
| `jak_config_probe.py` | `FEATURES_OFF` (aceeasi lista, test de paritate), model / efort / actualizare verificate, `plugins` / `marketplaces` din config = refuz. |
| `install.ps1` | Faze noi `JakRuntime` (doar runtime-ul jak, peste instalarea existenta) si `JakRollback`. `Install` complet: cdx fixat pe 0.162.0 prin constanta `GetCdxPinnedVersion` (r3; fara parametru) si instaleaza si runtime-ul jak. |
| `SHA256.json` | 3 linii noi (jak.ps1, jak_config_probe.py, install.ps1); celelalte 9 = cele instalate. |
| `run_paw.ps1`, `run_paw.cmd`, `cdx*.ps1/.cs`, `gemini_pw.py` | NESCHIMBATE fata de baza (legatura certificatului cdx ramane identica); r6: `gemini_pw.py` = v4.6.7b. |

SHA256 `SHA256.json` = vezi descrierea PR-ului (se recalculeaza la fiecare runda).

## cdx

cdx foloseste `cdx_install.json` -> `codex\0.162.0-20261103-150053-0031`. Pana acum si jak citea acelasi pointer.
v4.6.8 da lui jak pointeri proprii; `cdx_install.json`, `cdx_runtime_manifest.json`, `cdx_sandbox_validat.json` si
toate fisierele din `GetCdxBinding` raman neatinse (verificat de `install.ps1` inainte / dupa si de pasul 4). cdx ramane
pe 0.162.0 si certificat. Un `Install` complet ar fi mutat si cdx pe noua copie (si i-ar fi pierdut certificatul) -
de aceea faza separata `JakRuntime`, iar `Install` refuza acum alta versiune cdx decat 0.162.0.

Lista explicita de modele jak e in `run_paw.ps1` (legat de certificatul cdx): nu se schimba aici. 6.3 = implicit.

## Securitate Codex 0.179.0 (analiza statica; agentul nu a putut rula Codex)

Sesiunea de cod nu are voie sa porneasca `node` / `python` pe server, deci verificarile s-au facut pe sirurile din
binarul nativ 0.179.0 (copia npx de azi) comparat cu 0.162.0 instalat. Pasul 2b din runbook le confirma la rulare
(fara model, fara login) inainte de instalare.

Confirmat in binar:
- `exec --ignore-rules` exista: "Do not load user or project execpolicy `.rules` files"; `--ephemeral`, `--skip-git-repo-check`
  exista. `[windows] sandbox = "unelevated"` ramane valid (implementari: elevated / unelevated / mxc).
- `codex features list`, `codex mcp list --json` si metoda app-server `config/read` (cu `includeLayers`) exista ca la 0.162.0.
- Straturi de config: system, user, project, mdm, session_flags, plugin, cloud_requirements, cloud_managed_config,
  legacy_managed_config_file / _mdm (aceleasi nume ca in 0.162.0). `CODEX_HOME/managed_config.toml` nu mai e suportat pe Windows.

Nou fata de 0.162.0 (absent din binarul 0.162.0) si cum e acoperit:
1. **Cerinte administrate din registru** (`SOFTWARE\Policies\OpenAI\Codex`, `requirements.toml`). Acoperit: orice cheie
   `HKLM/HKCU\SOFTWARE\Policies\OpenAI` (si vederea WOW6432Node) = refuz in `AssertJakRules`, inainte de orice proces.
2. **`exec --trust`** ("Save trust ... including MCP commands outside the sandbox"). jak nu il trimite (argv fixat de
   `run_paw.ps1`), iar proiectul e marcat explicit `untrusted` (0.179.0: "Does not override an explicitly untrusted project").
3. **`exec --cloud` / `--remote`** (rulare in cloud / pe un app-server existent). Nefolosite; argv fixat.
4. **Descoperire noua de skills** (`codex-home-skills`, `.agents/skills`, `user-agent-skills`, `system-skills`). Runda 2:
   oprite in config (`skills.bundled.enabled`, `skills.include_instructions`), inventariate la rulare (`skills/list` = gol)
   si refuzate pe disc (`AssertJakNoExternalContent`). Ramane permis doar `AGENTS.md` din radacina repo-ului (versionat).

Suprafete prezente si in 0.162.0, acum OPRITE explicit (config + override + sonda + `features list`): hooks
(`hooks`, `plugin_hooks`, `codex_hooks`), plugins / marketplace (`plugins`, `remote_plugin`, `recommended_plugins`,
`plugin_discovery_prefetch`, `plugin_sharing`, `tool_suggest`), apps / conectori / MCP prin apps (`apps`, `connectors`,
`enable_mcp_apps`, `apps_early_resource_discovery`, `skill_mcp_dependency_install`), actiuni in afara sandbox-ului
(`browser_use`, `browser_use_external`, `in_app_browser`, `computer_use`, `remote_control`), importul configurarilor
altor agenti (`external_migration`, `external_agent_memory_import` - modulul citeste `.claude.json`, CLAUDE.md, servere
MCP ale altor agenti), memorie intre rulari (`memories`, `memory_tool`), procese / actualizari (`daemon_auto_start`,
`daemon_updates`, `in_app_updates`, `check_for_update_on_startup`), cost (`image_generation`).

Ramane permis: cautarea web nativa (`web_search`), apelurile API ale modelului.

Riscuri ramase (declarate, nu rezolvate aici):
- **Functii necunoscute active implicit**: 0.179.0 are ~250 de functii; verificam ca cele 27 sunt false, nu ca toate celelalte
  sunt sigure. Pasul 2b salveaza lista completa (`features_list.txt`) pentru chat; ce e `true` si suspect intra intr-o runda noua.
- **Lista din `features list` poate omite functii interne**: atunci jak refuza (`jak_features_active_sau_necunoscute`) - sigur,
  dar jak nu merge pana la o runda noua. Pasul 2b o prinde INAINTE de instalare.
- **Reteaua din shell-ul jak** e cea a sandbox-ului Windows unelevated (ca la 0.162.0; jak nu are WFP ca cdx).
- **Efortul "ultra"** (delegare automata) e exclus prin config (high) si sonda; un `-m` explicit nu schimba efortul.
- Starea `jak-home` (sqlite) poate fi migrata de 0.179.0; la revenire, 0.162.0 isi foloseste fisierele proprii (`--ephemeral`).

## Teste

`teste/test_jak_runtime.py` (Python 3.13 + PowerShell 5.1, ne-elevat, fara retea / Codex): paritatea listei (jak.ps1 /
config.toml / override-uri / sonda), config-ul parsat cu `tomllib`, sonda pe abateri (fiecare functie true / lipsa, MCP,
hooks, plugins, marketplaces, model, efort ultra, actualizare, notify), `AssertJakFeaturesList` (LF / CRLF, true, lipsa,
dublura, prefixe), `GetJakRuntime` (lipsa pointer jak cu pointer cdx prezent, outside, versiune, kind, schema, folder,
package.json, tamper, fisier in plus), amprenta arborelui fata de `hashlib`, `AssertJakDelta`, politici (registru prezent /
absent, providerul de registru), delta jak disjuncta de legatura cdx (citita din `cdx_security.ps1`), manifestul si
fisierele neschimbate fata de `run_paw_v464`. Runda 2 (tabelul de sus): `Layers`, `ProbeProtocol`, `ExternalContent`,
`InstallRollback`, `AtomicWrite`, `CdxCertificate` + extinderi in `Probe`, `Parity`, `Policies`.

**NERULATE de agent** (sesiunea nu poate porni `python` / `powershell` cu scripturi / `node`). Se ruleaza la pasul 2c sau de
chat: `"C:\Program Files\Python313\python.exe" -B docs/paw/run_paw_v468/teste/test_jak_runtime.py`.
`npx vitest run` / `npx vite build`: nerulate din acelasi motiv; PR-ul nu atinge `src/` sau `package.json`.

## L01-L25

| Regula | Aplicare |
|---|---|
| L01 | n/a (fara RPC); instalarea ia bariera exclusiva `install.lock` inainte de orice verificare / scriere (`install.ps1` JakRuntime / JakRollback). |
| L02 | Instalarea jak = o faza: totul pregatit alaturi, comutare prin redenumiri atomice + `File.Replace`; revenirea automata si `JakRollback` = aceeasi functie reluabila (`RestoreJakState`), testata cu esec la fiecare pas. |
| L03 | Copia npm: o singura citire a arborelui (`$source`), comparata cu amprenta revizuita SI cu copia (`InstallJakRuntime`); manifestul runtime-ului se verifica la fiecare rulare jak. |
| L04 | n/a. |
| L05 | Esec / timeout in preflight = refuz, fara retry sau cadere pe runtime-ul cdx (`GetJakRuntime`: `jak_install_lipsa`). |
| L06 | n/a (fara lock-uri SQL). |
| L07 | Garda in calea unica: `run_paw.ps1` -> `GetJakRuntime` / `InvokeJak`; config.toml protejat admin si comparat exact. |
| L08 | n/a. |
| L09 | n/a. |
| L10 | Fara secrete in pachet / runbook; mediul copilului jak ramane pe lista inchisa (neschimbat). |
| L11 | n/a. |
| L12 | `AssertJakFeaturesList`: lipsa / dublura / alt format = refuz (lista goala nu e "oprit"); r8: pornitele = instantaneu exact, aliasul trece doar absent cu canonica `false`. |
| L13 | Regex ancorat cu `[regex]::Escape` si `[ \t]` (`AssertJakFeaturesList`); test pozitiv + negativ (prefixe). |
| L14-L16 | n/a (fara migrari / porti BD / chei unice). |
| L17 | n/a. |
| L18 | Registru / disc: acces refuzat = refuz, nu absenta (`GetJakPolicyItem`); sonda: cheie lipsa != valoarea asteptata, `straturi` / `origins` / `requirements` / `skills` lipsa sau in alta forma = refuz; tip strict (`False != 0`). |
| L19 | O singura lista de functii (`GetJakFeaturesOff`) folosita de config, override-uri si `features list`; lista alba a sondei (`EXPECTED`) = config.toml jak, test de paritate pe `tomllib`. O singura functie de revenire pentru esec si `JakRollback`. Versiunea = `GetJakCodexVersion`. |
| L20 | Teste pe calea legitima (config curat, `packagedDefaults`, `\\?\`, `.system`, `AGENTS.md` din repo, instalare reusita, revenire idempotenta) si pe refuzuri; probe negative pe binarul real la 2b; revenirea are proba proprie (pasul 4 + smoke). |
| L21-L22 | n/a (fara raspunsuri AI scrise / cost nou; efortul fixat high). |
| L23-L24 | n/a. |
| L25 | r8: asteptarile sondei = raspunsurile REALE ale binarului 0.179.0 (fixturi capturate, nu scrise de mana), straturile comparate cu `tomllib` pe config.toml jak. Asteptari din surse independente (`tomllib`, `hashlib`, octetii scrisi de test pentru bin / config, lista din `cdx_security.ps1`, `run_paw_v464`); PowerShell real (inclusiv `cdx.ps1` pentru certificat), doar ACL-ul admin simulat; sonda rulata ca proces, pe stdio, ca de `AssertJakMcp`. Probele OS / Codex live (inclusiv cele negative) sunt in runbook (2b, 5), nerulate de agent. |
