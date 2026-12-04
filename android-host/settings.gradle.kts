pluginManagement {
    if (providers.gradleProperty("includeAndroidApp").orNull == "true") {
        includeBuild("node_modules/@react-native/gradle-plugin")
    }
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "ali-universal-connector-android-host"
include(":host", ":react-native-bridge")

val includeAndroidApp = providers.gradleProperty("includeAndroidApp").orNull == "true"
val includeNode24Runtime = providers.gradleProperty("includeNode24Runtime").orNull == "true"

if (includeAndroidApp) {
    include(":app", ":node24-runtime")
} else if (includeNode24Runtime) {
    include(":node24-runtime")
}
