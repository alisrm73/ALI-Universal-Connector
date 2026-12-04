pluginManagement {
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

if (providers.gradleProperty("includeNode24Runtime").orNull == "true") {
    include(":node24-runtime")
}
