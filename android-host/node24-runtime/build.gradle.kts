plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.ali.universalconnector.node24runtime"
    compileSdk = 35

    defaultConfig {
        minSdk = 24
        ndk {
            abiFilters += "arm64-v8a"
        }
        externalNativeBuild {
            cmake {
                cppFlags += "-std=c++20"
                arguments += "-DANDROID_STL=c++_shared"
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    sourceSets.getByName("main").apply {
        jniLibs.srcDir("libnode/bin")
        assets.srcDir("../react-native-bridge/src/main/js")
        assets.srcDir(layout.buildDirectory.dir("generated/mcpRuntimeAssets"))
    }
}

val repositoryRoot = rootProject.projectDir.parentFile
val runtimeBundleDirectory = layout.buildDirectory.dir("generated/mcpRuntimeAssets")

val bundleAndroidRuntime by tasks.registering(Exec::class) {
    group = "build"
    description = "Bundles the pinned Node.js runtime and remote MCP client for Android."
    workingDir(repositoryRoot)
    commandLine("npm", "run", "build:android-runtime")
    inputs.file(repositoryRoot.resolve("package.json"))
    inputs.file(repositoryRoot.resolve("package-lock.json"))
    inputs.file(repositoryRoot.resolve("scripts/build-android-runtime.mjs"))
    inputs.files(fileTree(repositoryRoot.resolve("src")) {
        include("**/*.js")
    })
    inputs.file(repositoryRoot.resolve(
        "android-host/node24-runtime/src/main/assets/node24-entry.mjs"
    ))
    inputs.file(repositoryRoot.resolve(
        "android-host/node24-runtime/src/main/assets/node24-tcp-channel.mjs"
    ))
    inputs.file(repositoryRoot.resolve(
        "android-host/react-native-bridge/src/main/js/ali-android-host-node-bridge.js"
    ))
    outputs.dir(runtimeBundleDirectory)
}

tasks.named("preBuild").configure {
    dependsOn(bundleAndroidRuntime)
}
