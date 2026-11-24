#!/usr/bin/env bash
# C baseline benchmark: the Ascon designers' reference code (ascon-c), run as
# an EXTERNAL program. Nothing from ascon-c is copied into this repository:
# it is cloned and built under ~/ascon-bench (WSL home), and only the
# benchmark's text output is saved here.
#
# Run from Windows:   npm run bench:c            (full: 5 runs per binary)
#                     npm run bench:c -- --quick (smoke test: 1 run, separate folder)
# Run inside WSL:     bash scripts/bench-c.sh [--quick] [--cpu N]
#
# Pinned CPU (first match wins): --cpu N, environment ASCON_BENCH_CPU or CPU,
# "cpu" in bench/config.json (written by npm run bench:probe), default 2.
#
# How the build is done (taken from ascon-c's README "Build and benchmark"
# section and its CMakeLists.txt, not guessed):
#   - CMake options ALG_LIST / IMPL_LIST / TEST_LIST select what is built;
#     the version suffix "v12" comes from VERSION_LIST (default v12).
#   - The default build type is Release, whose flags are the repo's own
#     REL_FLAGS default (-std=c99 -O2 -fomit-frame-pointer -march=native
#     -mtune=native). We do not override them.
#   - TEST_LIST "getcycles" builds getcycles_crypto_<aead|hash>_<alg>v12_<impl>.
#   - TEST_LIST "genkat" builds the KAT generators; their ctest compares the
#     output with the official KAT files. We run it first as a correctness
#     gate: no timing happens unless the C build passes its own KATs.
#
# NOTE: getcycles reads the time-stamp counter (rdtsc). On this CPU the TSC
# ticks at a constant reference frequency (constant_tsc / nonstop_tsc), so
# the "cycles" are reference (TSC) cycles, NOT actual core clock cycles.

set -euo pipefail

QUICK=0
RUNS=5
CPU_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --quick) QUICK=1; RUNS=1 ;;
    --cpu) CPU_ARG="$2"; shift ;;
    --cpu=*) CPU_ARG="${1#*=}" ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Resolve the CPU (same rule as scripts/lib/bench-config.ts).
CONFIG_FILE="$REPO/bench/config.json"
if [ -n "$CPU_ARG" ]; then
  CPU="$CPU_ARG"; CPU_SOURCE="--cpu argument"
elif [ -n "${ASCON_BENCH_CPU:-}" ]; then
  CPU="$ASCON_BENCH_CPU"; CPU_SOURCE="environment variable ASCON_BENCH_CPU"
elif [ -n "${CPU:-}" ]; then
  CPU_SOURCE="environment variable CPU"
elif [ -f "$CONFIG_FILE" ]; then
  CPU="$(sed -n 's/^ *"cpu": *\([0-9][0-9]*\).*/\1/p' "$CONFIG_FILE" | head -1)"
  CPU_SOURCE="bench/config.json"
  if [ -z "$CPU" ]; then
    echo "bench/config.json has no numeric \"cpu\" entry" >&2
    exit 1
  fi
else
  CPU=2; CPU_SOURCE="default (bench/config.json not found)"
fi
case "$CPU" in ''|*[!0-9]*) echo "CPU must be a non-negative integer, got '$CPU'" >&2; exit 1 ;; esac
BENCH_HOME="$HOME/ascon-bench"
SRC_DIR="$BENCH_HOME/ascon-c"
TAG="v1.2.8"
BUILD_DIR="$BENCH_HOME/build-$TAG"
if [ "$QUICK" = 1 ]; then
  OUT_DIR="$REPO/bench/results-quick/c"
else
  OUT_DIR="$REPO/bench/results/c"
fi

ALGS="ascon128 ascon128a asconhash"
IMPLS="ref opt64"

log() { printf '[bench-c] %s\n' "$*"; }

# Safety: the clone and the build must live OUTSIDE this repository.
case "$SRC_DIR/" in "$REPO"/*) echo "ascon-c clone would be inside the repo; aborting" >&2; exit 1 ;; esac
case "$BUILD_DIR/" in "$REPO"/*) echo "build dir would be inside the repo; aborting" >&2; exit 1 ;; esac

for tool in git cmake make gcc taskset; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing tool: $tool (install build-essential, cmake, git)" >&2; exit 1; }
done
if ! taskset -c "$CPU" true 2>/dev/null; then
  echo "Cannot pin to CPU $CPU with taskset" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 1. Clone (if missing) and check out the pinned tag
# ---------------------------------------------------------------------------
mkdir -p "$BENCH_HOME"
if [ ! -d "$SRC_DIR/.git" ]; then
  log "cloning https://github.com/ascon/ascon-c into $SRC_DIR"
  git clone --quiet https://github.com/ascon/ascon-c "$SRC_DIR"
fi
git -C "$SRC_DIR" fetch --quiet --tags origin || log "warning: fetch failed, using the existing clone"
git -C "$SRC_DIR" -c advice.detachedHead=false checkout --quiet "$TAG"
if [ -n "$(git -C "$SRC_DIR" status --porcelain)" ]; then
  echo "The ascon-c clone has local modifications; refusing to benchmark modified code." >&2
  exit 1
fi
COMMIT="$(git -C "$SRC_DIR" rev-parse HEAD)"
log "ascon-c $TAG = commit $COMMIT"

# ---------------------------------------------------------------------------
# 2. Configure and build (Release = the repo's default REL_FLAGS)
# ---------------------------------------------------------------------------
log "configuring in $BUILD_DIR"
cmake -S "$SRC_DIR" -B "$BUILD_DIR" \
  -DCMAKE_BUILD_TYPE=Release \
  -DVERSION_LIST=v12 \
  -DALG_LIST="ascon128;ascon128a;asconhash" \
  -DIMPL_LIST="ref;opt64" \
  -DTEST_LIST="genkat;getcycles" \
  -DCMAKE_EXPORT_COMPILE_COMMANDS=ON >"$BENCH_HOME/configure-$TAG.log"
log "building"
cmake --build "$BUILD_DIR" -j "$(nproc)" >"$BENCH_HOME/build-$TAG.log"

# Correctness gate for the C baseline: ascon-c's own KAT comparison.
log "correctness gate: ctest genkat (compares against the official KAT files)"
if ! (cd "$BUILD_DIR" && ctest -R '^genkat_' --output-on-failure >"$BENCH_HOME/ctest-$TAG.log" 2>&1); then
  cat "$BENCH_HOME/ctest-$TAG.log" >&2
  echo "C KAT check FAILED; not benchmarking." >&2
  exit 1
fi
CTEST_SUMMARY="$(grep -E 'tests passed|tests failed' "$BENCH_HOME/ctest-$TAG.log" | tail -1)"
log "$CTEST_SUMMARY"

# Exact compiler commands actually used (from compile_commands.json).
COMPILE_COMMANDS="$(grep '"command"' "$BUILD_DIR/compile_commands.json" | sed -e 's/^ *"command": "//' -e 's/",\{0,1\}$//')"

# ---------------------------------------------------------------------------
# 3. Run every getcycles binary RUNS times, pinned to one CPU
# ---------------------------------------------------------------------------
mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR"/*_run*.txt
for alg in $ALGS; do
  if [ "$alg" = "asconhash" ]; then kind="hash"; else kind="aead"; fi
  for impl in $IMPLS; do
    bin="$BUILD_DIR/getcycles_crypto_${kind}_${alg}v12_${impl}"
    if [ ! -x "$bin" ]; then
      echo "Expected binary not found: $bin" >&2
      exit 1
    fi
    for k in $(seq 1 "$RUNS"); do
      out="$OUT_DIR/${alg}v12_${impl}_run${k}.txt"
      log "run $k/$RUNS: ${alg}v12 $impl (taskset -c $CPU)"
      taskset -c "$CPU" "$bin" >"$out"
    done
  done
done

# ---------------------------------------------------------------------------
# 4. Environment
# ---------------------------------------------------------------------------
TSC_MHZ=""
TSC_SOURCE=""
# Capture the kernel log first, then search it with a here-string. (Piping
# straight into "grep -m1" would let grep exit early, kill dmesg with
# SIGPIPE, and make the whole pipeline "fail" under `set -o pipefail`.)
KERNEL_LOG="$(dmesg 2>/dev/null || true)"
line="$(grep -m1 'tsc: Detected' <<<"$KERNEL_LOG" || true)"
if [ -n "$line" ]; then
  TSC_MHZ="$(sed -n 's/.*tsc: Detected \([0-9.]*\) MHz.*/\1/p' <<<"$line")"
  TSC_SOURCE="dmesg: $(sed 's/^\[[^]]*\] *//' <<<"$line")"
fi
if [ -z "$TSC_MHZ" ]; then
  KERNEL_LOG="$(journalctl -k 2>/dev/null || true)"
  line="$(grep -m1 'tsc: Detected' <<<"$KERNEL_LOG" || true)"
  if [ -n "$line" ]; then
    TSC_MHZ="$(sed -n 's/.*tsc: Detected \([0-9.]*\) MHz.*/\1/p' <<<"$line")"
    TSC_SOURCE="journalctl -k: $(sed 's/.*\(tsc: Detected\)/\1/' <<<"$line")"
  fi
fi
if [ -z "$TSC_MHZ" ]; then
  TSC_SOURCE="could not be found (dmesg and journalctl -k gave no 'tsc: Detected' line)"
fi

ENV_FILE="$OUT_DIR/environment.txt"
{
  echo "# C baseline environment (generated by scripts/bench-c.sh)"
  echo "TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S %Z (UTC%:z)')"
  echo "MODE=$([ "$QUICK" = 1 ] && echo quick || echo full)"
  echo "RUNS_PER_BINARY=$RUNS"
  echo "PINNED_CPU=$CPU"
  echo "PINNED_CPU_SOURCE=$CPU_SOURCE"
  echo "PIN_METHOD=taskset -c $CPU"
  echo "ASCON_C_REPO=https://github.com/ascon/ascon-c"
  echo "ASCON_C_TAG=$TAG"
  echo "ASCON_C_COMMIT=$COMMIT"
  echo "ASCON_C_CLONE=$SRC_DIR"
  echo "BUILD_DIR=$BUILD_DIR"
  echo "CMAKE_OPTIONS=-DCMAKE_BUILD_TYPE=Release -DVERSION_LIST=v12 -DALG_LIST=ascon128;ascon128a;asconhash -DIMPL_LIST=ref;opt64 -DTEST_LIST=genkat;getcycles"
  echo "C_KAT_GATE=$CTEST_SUMMARY"
  echo "TSC_MHZ=$TSC_MHZ"
  echo "TSC_SOURCE=$TSC_SOURCE"
  echo "TIMER=rdtsc (tests/cpucycles.h: __rdtsc), i.e. reference TSC cycles at a constant frequency, not core clock cycles"
  echo "REPO_COMMIT=$(git -C "$REPO" rev-parse HEAD 2>/dev/null || echo unknown)"
  echo
  echo "## Compiler commands (compile_commands.json)"
  printf '%s\n' "$COMPILE_COMMANDS"
  echo
  echo "## uname -a"
  uname -a
  echo
  echo "## gcc --version"
  gcc --version
  echo "## cmake --version"
  cmake --version
  echo
  echo "## lscpu"
  lscpu
} >"$ENV_FILE"

log "wrote results to $OUT_DIR"
log "TSC frequency: ${TSC_MHZ:-unknown} MHz ($TSC_SOURCE)"
