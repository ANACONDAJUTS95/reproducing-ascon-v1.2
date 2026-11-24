#!/usr/bin/env bash
# WSL side of the core probe: builds scripts/probe/freq.c (this repo's own
# code), verifies with objdump that the dependent add chain survived
# compilation, then measures the effective GHz of every logical CPU with
# taskset. Writes bench/results/probe/wsl.csv and freq-objdump.txt.
#
# Called by scripts/core-probe.ts (npm run bench:probe); can also be run
# directly inside WSL: bash scripts/probe/freq-probe.sh

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BUILD_DIR="$HOME/ascon-bench/probe"
OUT_DIR="$REPO/bench/results/probe"
SAMPLES="${SAMPLES:-15}"
mkdir -p "$BUILD_DIR" "$OUT_DIR"

# Build outside the repo.
gcc -O2 -std=c11 -Wall -Wextra -o "$BUILD_DIR/freq" "$REPO/scripts/probe/freq.c"

# Verify the compiled chain: add_chain must contain 64 "add $0x1,<reg>" on
# ONE register (the dependent chain: not folded into a single add, not
# vectorized). The loop counter may add 1 on a DIFFERENT register, once.
objdump -d --no-show-raw-insn "$BUILD_DIR/freq" |
  awk '/<add_chain>:/{p=1} p&&/^$/{exit} p' >"$OUT_DIR/freq-objdump.txt"
PER_REG="$(grep -oE 'add +\$0x1,%r[a-z0-9]+' "$OUT_DIR/freq-objdump.txt" | sed 's/.*,//' | sort | uniq -c | sort -rn)"
CHAIN_COUNT="$(awk 'NR==1{print $1}' <<<"$PER_REG")"
CHAIN_REG="$(awk 'NR==1{print $2}' <<<"$PER_REG")"
OTHER_MAX="$(awk 'NR>1{if($1>m)m=$1} END{print m+0}' <<<"$PER_REG")"
SIMD="$(grep -cE '%[xyz]mm' "$OUT_DIR/freq-objdump.txt" || true)"
if [ "${CHAIN_COUNT:-0}" -ne 64 ] || [ "$OTHER_MAX" -gt 1 ] || [ "$SIMD" -ne 0 ]; then
  echo "objdump check FAILED: per-register add counts: $(tr '\n' ' ' <<<"$PER_REG"); SIMD instructions: $SIMD" >&2
  exit 1
fi
OBJDUMP_SUMMARY="64 dependent 'add \$0x1' on $CHAIN_REG (the chain); other registers at most $OTHER_MAX add (loop counter); no SIMD"
echo "[freq-probe] objdump check: $OBJDUMP_SUMMARY"

CPUS="$(nproc)"
{
  echo "requested_cpu,reported_cpu,median_ghz,min_ghz,max_ghz,samples"
  for cpu in $(seq 0 $((CPUS - 1))); do
    taskset -c "$cpu" "$BUILD_DIR/freq" "$cpu" "$SAMPLES"
  done
} >"$OUT_DIR/wsl.csv"

{
  echo "TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S %Z (UTC%:z)')"
  echo "KERNEL=$(uname -r)"
  echo "COMPILER=$(gcc --version | head -1)"
  echo "FLAGS=-O2 -std=c11"
  echo "OBJDUMP_CHECK=$OBJDUMP_SUMMARY"
  echo "SAMPLES_PER_CPU=$SAMPLES"
  echo "LOGICAL_CPUS=$CPUS"
} >"$OUT_DIR/wsl-environment.txt"

echo "[freq-probe] wrote $OUT_DIR/wsl.csv"
