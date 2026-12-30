#!/bin/sh
# Needs clang and wasm-ld (LLVM 15 or later). The results are committed: the game has no build step.
cd "$(dirname "$0")" && OUT=../../www/src/core/jobs && FLAGS="--target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -fvisibility=hidden -Wl,--no-entry -Wl,--strip-all -Wl,--export=__heap_base -Wl,-z,stack-size=65536"
clang $FLAGS -ffast-math -Wl,--initial-memory=1048576 -o $OUT/astc.wasm astc.c && clang $FLAGS -ffp-contract=off -fno-math-errno -Wl,--initial-memory=1048576 -Wl,--import-undefined -o $OUT/ground.wasm ground.c && ls -l $OUT/*.wasm
