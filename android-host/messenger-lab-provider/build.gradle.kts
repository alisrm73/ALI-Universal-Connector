plugins {
    id("com.android.application")
}

android {
    namespace = "io.ali.universalconnector.messengerlab.provider"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.ali.universalconnector.messengerlab.provider"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

}

dependencies {
    implementation(project(":host"))
}
