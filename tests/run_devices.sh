#!/bin/sh
# Runs the full device matrix (3 devices x 2 languages x 3 phases).
# Each phase is its own browser so a slow software-GL frame never blocks the rest.
cd "$(dirname "$0")/.."
fail=0
for dev in desktop landscape portrait; do for lang in fa en; do for ph in ui game game2; do
  out=$(node tests/devices.mjs $dev $lang "" $ph 2>&1); echo "$out" | grep -E "FAIL|passed"
  echo "$out" | grep -q "DEVICE TEST PASS" || fail=1
done; done; done
[ $fail = 0 ] && echo "ALL DEVICE TESTS PASS" || { echo "DEVICE TESTS FAILED"; exit 1; }
