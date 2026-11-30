#!/usr/bin/env bash
# Build the private inference executable on Linux x86-64. Build tools are needed
# by maintainers only. Usage: JOBS=8 ./rebuild-runtime.sh [new work directory]
set -euo pipefail

work=${1:-"$(pwd)/windows-engine-build"}
mkdir -p "$work"
cd "$work"
work=$(pwd -P)
cmake_bin=${CMAKE_BIN:-cmake}
make_bin=$(command -v gmake || command -v make)
tag=b7966
toolchain_version=20261117
source_url="https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/$tag"
compiler_url="https://github.com/mstorsjo/llvm-mingw/releases/download/$toolchain_version/llvm-mingw-$toolchain_version-ucrt-ubuntu-22.04-x86_64.tar.xz"

download() {
    local dest=$1 url=$2 digest=$3
    if [[ ! -f "$dest" ]]; then
        curl -fL --retry 3 -o "$dest.partial" "$url"
        mv "$dest.partial" "$dest"
    fi
    printf '%s  %s\n' "$digest" "$dest" | sha256sum -c -
}

download llama-src.tar.gz "$source_url" 3e16cd72f4779bd477b5c2acc9262007a187df6870722b00503d0c9e2bc5d4c5
download llvm.tar.xz "$compiler_url" e7a15a49a2ea95e9f3d8a9d0cfabe5052a4b10fb4777cc54de5a8c27b64bb701
mkdir -p llama-src llvm runtime licenses
tar xzf llama-src.tar.gz -C llama-src --strip-components=1
tar xJf llvm.tar.xz -C llvm --strip-components=1
# New libc++ requires this standard header for std::fill.
sed -i '1i#include <algorithm>' llama-src/common/ngram-mod.cpp
# The farmer uses the host application. Omit the upstream public web frontend.
printf '%s' '<!doctype html><title>Local inference service</title>' > llama-src/tools/server/public/loading.html
gzip -cn llama-src/tools/server/public/loading.html > llama-src/tools/server/public/index.html.gz

tool="$work/llvm/bin"
"$cmake_bin" -S llama-src -B build -G 'Unix Makefiles' \
    -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
    -DCMAKE_MAKE_PROGRAM="$make_bin" \
    -DCMAKE_C_COMPILER="$tool/x86_64-w64-mingw32-gcc" \
    -DCMAKE_CXX_COMPILER="$tool/x86_64-w64-mingw32-g++" \
    -DCMAKE_RC_COMPILER="$tool/x86_64-w64-mingw32-windres" \
    -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG" \
    -DCMAKE_C_FLAGS_RELEASE="-O2 -DNDEBUG" -DCMAKE_EXE_LINKER_FLAGS="-static -s" \
    -DCMAKE_C_FLAGS="-D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00" \
    -DCMAKE_CXX_FLAGS="-D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00 -include stdlib.h -include stdio.h -include string.h" \
    -DBUILD_SHARED_LIBS=OFF -DGGML_STATIC=ON -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF \
    -DGGML_CPU_ALL_VARIANTS=OFF -DGGML_SSE42=ON -DGGML_AVX2=ON -DGGML_AVX=ON \
    -DGGML_BMI2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_RPC=OFF -DGGML_LLAMAFILE=OFF \
    -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON
"$cmake_bin" --build build --target llama-server -j "${JOBS:-4}"
cp build/bin/llama-server.exe runtime/

# The x86-64 architecture guarantees SSE2. Use the same upstream generic kernel
# family as ggml's x64 plugin for older CPUs and for virtualized hardware.
"$cmake_bin" -S llama-src -B build -DGGML_SSE42=OFF -DGGML_AVX2=OFF \
    -DGGML_AVX=OFF -DGGML_BMI2=OFF -DGGML_FMA=OFF -DGGML_F16C=OFF
"$cmake_bin" --build build --target llama-server -j "${JOBS:-4}"
cp build/bin/llama-server.exe runtime/llama-server-baseline.exe

cp llama-src/LICENSE licenses/llama.cpp-MIT.txt
cp llama-src/licenses/LICENSE-jsonhpp licenses/nlohmann-json-MIT.txt
cp llama-src/vendor/cpp-httplib/LICENSE licenses/cpp-httplib-MIT.txt
cp llvm/LICENSE.TXT licenses/LLVM-runtime.txt
cp llvm/x86_64-w64-mingw32/share/mingw32/COPYING* licenses/
sed -n '7950,7990p' llama-src/vendor/stb/stb_image.h > licenses/stb-image.txt
sed -n '95700,95752p' llama-src/vendor/miniaudio/miniaudio.h > licenses/miniaudio.txt
head -n 31 llama-src/vendor/sheredom/subprocess.h > licenses/sheredom-subprocess.txt
objdump -p runtime/llama-server.exe | sed -n 's/.*DLL Name: //p' | sort -fu
objdump -p runtime/llama-server-baseline.exe | sed -n 's/.*DLL Name: //p' | sort -fu
sha256sum runtime/llama-server.exe runtime/llama-server-baseline.exe
