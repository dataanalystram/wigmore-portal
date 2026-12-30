#!/usr/bin/env bash
# Client-bundle scan (adapted from the website): fail if .next/static names a server-only env var, carries a
# connection string or key-shaped value, contains a secret's value, or (production profile) the dev persona route marker.
set -u
DIR="${1:-.next/static}"; PROFILE="${2:-production}"
[ -d "$DIR" ] || { echo "no $DIR: run next build first"; exit 2; }
fail=0
NAMES='PAYLOAD_SECRET|DATABASE_URI|PORTAL_DATABASE_URI|PORTAL_APP_PASSWORD|PORTAL_SESSION_KEY|KEYCLOAK_PORTAL_CLIENT_SECRET|SEED_ADMIN_PASSWORD'
grep -rqE "\b($NAMES)\b" "$DIR" && { echo "FAIL server-only env var name in client bundle: $(grep -rlE "\b($NAMES)\b" "$DIR" | head -3 | tr '\n' ' ')"; fail=1; }
grep -rqE 'postgres(ql)?://' "$DIR" && { echo "FAIL connection string in client bundle"; fail=1; }
grep -rqE -- '-----BEGIN [A-Z ]*PRIVATE KEY-----' "$DIR" && { echo "FAIL private key in client bundle"; fail=1; }
for v in $(tr '|' ' ' <<<"$NAMES"); do val="${!v:-}"; if [ ${#val} -ge 12 ] && grep -rqF -- "$val" "$DIR"; then echo "FAIL value of $v in client bundle"; fail=1; fi; done
if [ "$PROFILE" = production ] && grep -rqF 'persona-list' "$DIR"; then echo "FAIL persona switcher markup shipped in a production-profile bundle"; fail=1; fi
[ $fail -eq 0 ] && echo "OK client bundle ($PROFILE profile): $(find "$DIR" -type f | wc -l) files clean"
exit $fail
