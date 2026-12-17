#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
mkdir -p .local/mac12/app
cp package*.json .local/mac12/app/
cd .local/mac12
(cd app && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
if [[ ! -x tools/bin/pip ]];then python3 -m venv tools;fi
tools/bin/pip install -q cmake==4.5.1 ninja==1.13.2
fetch(){
 if [[ ! -s "$1" ]];then
   curl -fLsS --retry 3 "$2" -o "$1.part"
   mv "$1.part" "$1"
 fi
}
for spec in holepunchto/libnapish/8cbfe78 holepunchto/libudx/8092cea holepunchto/libjstl/7e31e67 holepunchto/libjstl/1890183 jedisct1/libsodium/79a59b7;do
 fetch "${spec##*/}.tgz" "https://codeload.github.com/${spec%/*}/tar.gz/${spec##*/}"
done
fetch utf.tgz https://codeload.github.com/holepunchto/libutf/tar.gz/f7711c9756ec1b04328124f32a610cad32315e54
fetch bare-compat-napi-1.4.1.tgz https://registry.npmjs.org/bare-compat-napi/-/bare-compat-napi-1.4.1.tgz
for a in x64 arm64;do
 file="electron-v43.9.2-darwin-$a.zip"
 fetch "$file" "https://github.com/electron/electron/releases/download/v43.9.2/$file"
done
shasum -a 256 -c "$root/build/monterey/SHA256.txt"
for id in 1890183 79a59b7 7e31e67 8092cea 8cbfe78 utf;do
 mkdir -p "$id"
 tar xzf "$id.tgz" --strip-components=1 -C "$id"
done
tar xzf bare-compat-napi-1.4.1.tgz
bash "$root/build/monterey/native.sh"
