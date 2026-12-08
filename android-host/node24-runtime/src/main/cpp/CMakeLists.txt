cmake_minimum_required(VERSION 3.22.1)
project(ali_node24_runtime LANGUAGES CXX)

set(APP_LIBNODE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../libnode")
if(NOT EXISTS "${APP_LIBNODE_DIR}/bin/${ANDROID_ABI}/libnode.so")
    message(FATAL_ERROR "Missing pinned libnode.so. Run scripts/fetch-libnode-arm64.sh first.")
endif()
if(NOT EXISTS "${APP_LIBNODE_DIR}/include/node/node.h")
    message(FATAL_ERROR "Missing Node.js headers. Run scripts/fetch-libnode-arm64.sh first.")
endif()

add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION "${APP_LIBNODE_DIR}/bin/${ANDROID_ABI}/libnode.so")

add_library(ali_node24_runtime SHARED node24-runtime.cpp)
target_include_directories(ali_node24_runtime PRIVATE "${APP_LIBNODE_DIR}/include/node")

find_library(log-lib log)
target_link_libraries(ali_node24_runtime node c++_shared ${log-lib})
