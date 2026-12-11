#!/usr/bin/env bash
# Verificari locale fara conexiune; scenariile PostgreSQL raman de implementat.
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
bash -n "$root/scripts/livrare_migrare.sh"
set +e
out="$(bash "$root/scripts/livrare_migrare.sh" --permite-porti-rosii scurt 2>&1)"
rc=$?
set -e
[ "$rc" = 2 ] && [[ "$out" == *'minimum 10 caractere'* ]] || {
  printf 'FAIL: motiv scurt: rc=%s %s\n' "$rc" "$out" >&2; exit 1;
}
set +e
out="$(bash "$root/scripts/livrare_migrare.sh" --permite-porti-rosii '          ' 2>&1)"
rc=$?
set -e
[ "$rc" = 2 ] && [[ "$out" == *'minimum 10 caractere'* ]] || {
  printf 'FAIL: motiv alb: rc=%s %s\n' "$rc" "$out" >&2; exit 1;
}
printf 'OK: sintaxa bash si validarea locala a motivului\n'
