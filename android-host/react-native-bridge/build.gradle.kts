plugins {
    id("com.android.library")
}

android {
    namespace = "io.ali.universalconnector.reactnative"
    compileSdk = 37

    defaultConfig {
        minSdk = 23
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

}

dependencies {
    api(project(":host"))
    compileOnly("com.facebook.react:react-android:0.76.5")
}
