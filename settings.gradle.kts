pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
    plugins {
        id("com.android.application") version "8.7.3"
        id("org.jetbrains.kotlin.android") version "2.1.0"
        id("org.jetbrains.kotlin.jvm") version "2.1.0"
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "GymCoach"

// Logic huấn luyện (đếm rep, nhận xét form) là Kotlin thuần, kiểm thử được không cần Android SDK.
include(":coach-core")

// Đặt CORE_ONLY=1 để chỉ build phần logic trên máy không có Android SDK.
if (System.getenv("CORE_ONLY") == null) {
    include(":app")
}
