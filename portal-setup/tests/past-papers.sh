#!/bin/bash
# Checks past-papers.sql on a throwaway database that is deleted afterwards. It never touches the live one.
# Needs PostgreSQL 16. Run it from anywhere, as any user except root:  bash portal-setup/tests/past-papers.sh
set -e
cd "$(dirname "$0")"
B=/usr/lib/postgresql/16/bin; D=$(mktemp -d); trap '"$B/pg_ctl" -D "$D" -m immediate stop >/dev/null 2>&1; rm -rf "$D"' EXIT
"$B/initdb" -D "$D" -U postgres >/dev/null
"$B/pg_ctl" -D "$D" -o "-k $D -p 5599 -c listen_addresses=''" -l "$D/log" -w start >/dev/null
run() { "$B/psql" -h "$D" -p 5599 -U postgres -q -v ON_ERROR_STOP=1 "$@" 2>&1; }
run -f stub.sql
run -f ../schema.sql | grep -v NOTICE || true
run -f ../past-papers.sql | grep -v NOTICE || true
run -f ../past-papers.sql | grep -v NOTICE || true   # safe to run twice
OUT=$(run -f past-papers.sql | grep -oE '(PASS|FAIL|ERROR).*' || true)
echo "$OUT"; echo
echo "$(grep -c ^PASS <<<"$OUT" || true) passed, $(grep -c '^FAIL\|^ERROR' <<<"$OUT" || true) failed"
! grep -q '^FAIL\|^ERROR' <<<"$OUT"
