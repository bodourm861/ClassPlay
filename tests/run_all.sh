#!/usr/bin/env bash
# Runs every automated test. Needs: node 18+, python3 with playwright + Chrome, PostgreSQL 16 binaries.
set -e
cd "$(dirname "$0")/.."
echo "== Unit tests (generator, grading, AI checking, reports)"; node tests/generator.test.mjs | tail -1; node tests/ai_report.test.mjs | tail -1
echo "== QR codes decode";  node tests/qr.test.mjs && python3 -c "
import cv2,json; t=json.load(open('/tmp/qr_texts.json'))
assert all(cv2.QRCodeDetector().detectAndDecode(cv2.imread(f'/tmp/qr{i}.png'))[0]==s for i,s in enumerate(t)); print('QR OK')"
echo "== Database rules (local PostgreSQL)"
B=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=/tmp/cp_pg; rm -rf $D; mkdir -p $D/s; chown -R postgres $D 2>/dev/null || true
su postgres -c "$B/initdb -D $D/data -U postgres >/dev/null && $B/pg_ctl -D $D/data -o '-k $D/s -p 5498 -c listen_addresses=' -l $D/log start >/dev/null"; sleep 2
P="psql -h $D/s -p 5498 -U postgres -q -v ON_ERROR_STOP=1"
$P -c "create database cp"; $P -d cp -f tests/sql_stub.sql 2>/dev/null; $P -d cp -f supabase/schema.sql
cp tests/sql_scenario.sql /tmp/; $P -d cp -f /tmp/sql_scenario.sql 2>&1 | grep -cE "PASS" | xargs -I{} echo "{} SQL checks passed"
su postgres -c "$B/pg_ctl -D $D/data stop >/dev/null"
echo "== Browser tests"; (python3 -m http.server 8765 --bind 127.0.0.1 >/dev/null 2>&1 &) ; sleep 1
python3 tests/extract_test.py | tail -1
python3 tests/e2e.py | tail -1
echo "== Browser tests (Firebase code path, mock Firestore)"; (node tests/mock-firebase/server.mjs >/dev/null 2>&1 &); sleep 1
BACKEND=firebase python3 tests/e2e.py | tail -1; pkill -f mock-firebase/server.mjs || true
