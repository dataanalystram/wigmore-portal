#!/usr/bin/env bash
# Run both migration sets and PROVE they applied (same idea as the website's ci/migrate-verified.sh):
# every Payload migration in src/migrations/index.ts has a payload_migrations row, every db/portal/*.sql has a
# portal.schema_migrations row, and portal_app is NOSUPERUSER/NOBYPASSRLS.
set -u
: "${DATABASE_URI:?DATABASE_URI must be set}"
npx payload migrate || exit 1
npx tsx scripts/portal-migrate.ts || exit 1
exp_p=$(grep -oE "name: '[0-9]{8}_[0-9]{6}_[a-z0-9_]+'" src/migrations/index.ts | sed -E "s/name: '(.*)'/\1/" | sort -u)
got_p=$(psql "$DATABASE_URI" -tAc "select name from payload_migrations where name <> 'dev' order by name" | sort -u)
[ "$exp_p" = "$got_p" ] || { echo "::error::payload migrations differ: expected [$exp_p] got [$got_p]"; exit 1; }
exp_s=$(ls db/portal/*.sql | xargs -n1 basename | sort -u)
got_s=$(psql "$DATABASE_URI" -tAc "select name from portal.schema_migrations order by name" | sort -u)
[ "$exp_s" = "$got_s" ] || { echo "::error::portal migrations differ"; exit 1; }
role=$(psql "$DATABASE_URI" -tAc "select rolsuper::text||rolbypassrls::text from pg_roles where rolname='portal_app'")
[ "$role" = "falsefalse" ] || { echo "::error::portal_app must be NOSUPERUSER NOBYPASSRLS (got $role)"; exit 1; }
forced=$(psql "$DATABASE_URI" -tAc "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='portal' and c.relkind='r' and c.relname<>'schema_migrations' and not (c.relrowsecurity and c.relforcerowsecurity)")
[ "$forced" = "0" ] || { echo "::error::$forced portal tables without ENABLED+FORCED RLS"; exit 1; }
echo "migrate-verified: $(echo "$exp_p" | wc -l) Payload + $(echo "$exp_s" | wc -l) portal migrations recorded; portal_app non-privileged; RLS forced on all portal tables"
