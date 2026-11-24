/*
 * Effective core frequency probe (part of this repository; not ascon-c code).
 *
 * Idea: run a long chain of integer additions in which every addition needs
 * the result of the previous one. An x86-64 register "add" has a latency of
 * exactly one core clock cycle, so a dependent chain runs at one addition
 * per cycle, whatever the clock speed is. Counting additions per nanosecond
 * therefore gives the core's effective frequency in GHz.
 *
 * Why inline assembly: written in plain C, the compiler would turn
 * "x += 1, 64 times" into a single "x += 64" (folding) or vectorize the loop,
 * and the measurement would be meaningless. The asm block below is
 * `volatile` and forces 64 separate "add $1, reg" instructions on the SAME
 * register per loop iteration. scripts/probe/freq-probe.sh checks the
 * compiled code with objdump to confirm this.
 *
 * The loop counter (increment, compare, branch) uses a different register and
 * runs in parallel with the chain, so it does not lengthen it; with 64 adds
 * per iteration its share is negligible either way.
 *
 * Timing: clock_gettime(CLOCK_MONOTONIC_RAW).
 *
 * Output: one CSV line
 *   requested_cpu,reported_cpu,median_ghz,min_ghz,max_ghz,samples
 * where reported_cpu is sched_getcpu() at the end (should equal the CPU
 * requested with taskset).
 */

#define _GNU_SOURCE
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

#define ADDS_PER_ITERATION 64
#define ITERATIONS 1000000ULL /* 64 million additions per sample */
#define MAX_SAMPLES 101

/* Nanoseconds from a raw monotonic clock. */
static double now_ns(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC_RAW, &t);
  return (double)t.tv_sec * 1e9 + (double)t.tv_nsec;
}

/* The dependent addition chain. noinline keeps it easy to find in objdump. */
__attribute__((noinline)) static uint64_t add_chain(uint64_t iterations, uint64_t x) {
  for (uint64_t i = 0; i < iterations; i++) {
    __asm__ volatile(
        ".rept 64\n\t"
        "add $1, %0\n\t"
        ".endr"
        : "+r"(x));
  }
  return x;
}

/* qsort comparator for doubles. */
static int compare_double(const void* a, const void* b) {
  double x = *(const double*)a;
  double y = *(const double*)b;
  return (x > y) - (x < y);
}

int main(int argc, char** argv) {
  int requested = argc > 1 ? atoi(argv[1]) : -1;
  int samples = argc > 2 ? atoi(argv[2]) : 15;
  if (samples < 1 || samples > MAX_SAMPLES) {
    fprintf(stderr, "samples must be 1..%d\n", MAX_SAMPLES);
    return 2;
  }

  double ghz[MAX_SAMPLES];
  uint64_t x = 0;

  /* Warm-up (~0.2 s): lets the core reach its boost clock. */
  double warm_start = now_ns();
  while (now_ns() - warm_start < 2e8) {
    x = add_chain(ITERATIONS / 10, x);
  }

  for (int s = 0; s < samples; s++) {
    double start = now_ns();
    x = add_chain(ITERATIONS, x);
    double elapsed = now_ns() - start;
    ghz[s] = (double)(ITERATIONS * ADDS_PER_ITERATION) / elapsed; /* additions per ns = GHz */
  }

  qsort(ghz, (size_t)samples, sizeof(double), compare_double);
  double med = (samples % 2) ? ghz[samples / 2] : (ghz[samples / 2 - 1] + ghz[samples / 2]) / 2.0;
  printf("%d,%d,%.4f,%.4f,%.4f,%d\n", requested, sched_getcpu(), med, ghz[0], ghz[samples - 1], samples);

  /* Use x so the chain's result is observable (it always is, via asm volatile). */
  if (x == 42) {
    fprintf(stderr, "unlikely\n");
  }
  return 0;
}
