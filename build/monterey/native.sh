#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$PWD/.local/mac12"
export PATH="$work/tools/bin:$PATH"
mkdir -p "$work/sodium-native"
cp -R node_modules/sodium-native/{binding.cc,extensions} "$work/sodium-native/"
sed -n '/^file(COPY_FILE/,/^add_bare_module/{ /^add_bare_module/!p; }' node_modules/sodium-native/CMakeLists.txt > "$work/sodium-native/CMakeLists.txt"
cat >> "$work/sodium-native/CMakeLists.txt" <<'CMAKE'
add_library(sodium-native MODULE binding.cc)
target_compile_definitions(sodium-native PRIVATE NAPI_VERSION=9)
target_include_directories(sodium-native PRIVATE "${root}/1890183/include" "${root}/package/include")
target_link_libraries(sodium-native PRIVATE sodium sodium_extensions)
CMAKE
for a in arm64 x64; do
 arch=$a
 if [[ "$a" == x64 ]];then arch=x86_64;fi
 cmake -S build/monterey -B "$work/$a" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES="$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 -Dtarget="darwin-$a" -DNODE_HEADERS="$(node -p "require('path').resolve(process.execPath,'../../include/node')")"
 cmake --build "$work/$a" -j 4
done
