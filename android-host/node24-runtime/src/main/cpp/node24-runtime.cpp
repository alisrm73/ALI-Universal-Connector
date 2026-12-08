#include <jni.h>
#include <node.h>

#include <atomic>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <unistd.h>

namespace {
std::atomic<bool> node_started{false};

std::string to_string(JNIEnv* env, jstring value) {
    if (value == nullptr) return {};
    const char* chars = env->GetStringUTFChars(value, nullptr);
    if (chars == nullptr) return {};
    std::string result(chars);
    env->ReleaseStringUTFChars(value, chars);
    return result;
}
}

extern "C"
JNIEXPORT jint JNICALL
Java_io_ali_universalconnector_node24runtime_Node24RuntimeEngine_nativeStart(
    JNIEnv* env,
    jobject,
    jobjectArray arguments,
    jstring temp_dir,
    jstring home_dir,
    jstring working_dir
) {
    if (arguments == nullptr) return -4;

    const std::string temp = to_string(env, temp_dir);
    const std::string home = to_string(env, home_dir);
    const std::string working = to_string(env, working_dir);
    if (temp.empty() || home.empty() || working.empty()) return -5;

    const jsize argc = env->GetArrayLength(arguments);
    if (argc < 2 || argc > 33) return -7;

    std::vector<std::string> values;
    values.reserve(static_cast<size_t>(argc));
    size_t buffer_size = 0;
    for (jsize i = 0; i < argc; ++i) {
        auto item = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        if (item == nullptr) return -8;
        values.push_back(to_string(env, item));
        env->DeleteLocalRef(item);
        if (env->ExceptionCheck()) return -9;
        if (values.back().size() > 4096) return -10;
        buffer_size += values.back().size() + 1;
        if (buffer_size > 32768) return -11;
    }

    bool expected = false;
    if (!node_started.compare_exchange_strong(expected, true)) return -3;

    const std::string compile_cache = temp + "/node-compile-cache";
    if (setenv("TMPDIR", temp.c_str(), 1) != 0 ||
        setenv("HOME", home.c_str(), 1) != 0 ||
        setenv("NODE_COMPILE_CACHE", compile_cache.c_str(), 1) != 0 ||
        setenv("NODE_COMPILE_CACHE_PORTABLE", "1", 1) != 0 ||
        chdir(working.c_str()) != 0) {
        return -6;
    }

    std::vector<char> argument_buffer(buffer_size);
    std::vector<char*> argv(values.size() + 1, nullptr);
    size_t offset = 0;
    for (size_t i = 0; i < values.size(); ++i) {
        argv[i] = argument_buffer.data() + offset;
        std::memcpy(argv[i], values[i].c_str(), values[i].size() + 1);
        offset += values[i].size() + 1;
    }

    return static_cast<jint>(node::Start(static_cast<int>(values.size()), argv.data()));
}
