plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.facebook.react")
}

react {
    root = file("..")
    reactNativeDir = file("../node_modules/react-native")
    codegenDir = file("../node_modules/@react-native/codegen")
    cliFile = file("../node_modules/react-native/cli.js")
    entryFile = file("../index.js")
    debuggableVariants = listOf("debug")
}

val buildNodeRuntimeBundle by tasks.registering(Exec::class) {
    workingDir = rootProject.projectDir
    commandLine("npm", "run", "build:node-runtime")
    inputs.files(
        fileTree("../../src") { include("**/*.js") },
        fileTree("../react-native-bridge/src/main/js") { include("**/*.js") },
        fileTree("../node24-runtime/src/main/assets") { include("**/*.mjs") },
        fileTree("node") { include("**/*.mjs") }
    )
    outputs.file(file("src/main/assets/connector-entry.mjs"))
}

tasks.named("preBuild").configure {
    dependsOn(buildNodeRuntimeBundle)
}

android {
    namespace = "io.ali.universalconnector.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.ali.universalconnector.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        ndk { abiFilters += "arm64-v8a" }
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
    implementation(project(":node24-runtime"))
    implementation("com.facebook.react:react-android")
    implementation("com.facebook.react:hermes-android")
}
