cmake_minimum_required(VERSION 3.25)
project(monterey_modules C CXX ASM)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_SCAN_FOR_MODULES OFF)
set(CMAKE_OSX_DEPLOYMENT_TARGET 12.0)
set(root "${CMAKE_CURRENT_SOURCE_DIR}/../../.local/mac12")
include_directories("${NODE_HEADERS}")
add_link_options(-undefined dynamic_lookup)
set(CMAKE_SHARED_MODULE_PREFIX "")
set(CMAKE_SHARED_MODULE_SUFFIX ".node")
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}")

# Reuse the upstream CPU feature flags and source list for libsodium.
set(sodium "${root}/79a59b7")
add_subdirectory("${root}/sodium-native" sodium-build)

file(GLOB udx "${root}/8092cea/src/*.c")
list(FILTER udx EXCLUDE REGEX "io_win.c$")
set(napi "${root}/8cbfe78")
add_library(udx-native MODULE ${udx} "${napi}/src/js.c" "${napi}/src/bare/module.c"
  "${napi}/src/sharedarraybuffer.c" "../../node_modules/udx-native/binding.cc")
target_include_directories(udx-native PRIVATE "${root}/8092cea/include" "${napi}/include"
  "${root}/utf/include" "${root}/7e31e67/include")
