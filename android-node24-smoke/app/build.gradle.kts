plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.facebook.react")
}

react {
    root = file("../")
    autolinkLibrariesWithApp()
    debuggableVariants = emptyList()
}

android {
    namespace = "io.ali.universalconnector.node24smoke"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.ali.universalconnector.node24smoke"
        minSdk = 24
        targetSdk = 28
        versionCode = 3
        versionName = "0.3.0"
        ndk { abiFilters += "arm64-v8a" }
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

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    sourceSets.getByName("main").jniLibs.srcDir("libnode/bin")
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.facebook.react:react-android")
    if ((project.findProperty("hermesEnabled") ?: "true").toString().toBoolean()) {
        implementation("com.facebook.react:hermes-android")
    }
}
