plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.ali.connector"
    compileSdk = 35

    // Platform instrumentation APIs are split across these optional SDK libraries.
    useLibrary("android.test.base")
    useLibrary("android.test.runner")

    defaultConfig {
        applicationId = "io.ali.connector"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "android.test.InstrumentationTestRunner"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation(project(":host"))
    implementation(project(":node24-runtime"))
}
