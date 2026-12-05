plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.facebook.react")
}

react {
    root = file("../..")
    reactNativeDir = file("../../node_modules/react-native")
    codegenDir = file("../../node_modules/@react-native/codegen")
    cliFile = file("../../node_modules/react-native/cli.js")
    bundleConfig = file("../../metro.config.cjs")
    autolinkLibrariesWithApp()
}

android {
    namespace = "io.ali.universalconnector"
    compileSdk = 37
    ndkVersion = "27.1.12297006"
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "io.ali.universalconnector"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    buildFeatures {
        buildConfig = true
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
    implementation(project(":react-native-bridge"))
    implementation("com.facebook.react:react-android")
    implementation("com.facebook.react:hermes-android")
}
