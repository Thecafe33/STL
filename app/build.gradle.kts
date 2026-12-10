import java.net.URI

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.stl.gymcoach"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.stl.gymcoach"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        viewBinding = true
    }

    // MediaPipe đọc model trực tiếp từ assets, không được nén.
    androidResources {
        noCompress += "task"
    }
}

dependencies {
    implementation(project(":coach-core"))

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")

    val camerax = "1.4.1"
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("androidx.camera:camera-view:$camerax")

    implementation("com.google.mediapipe:tasks-vision:0.10.14")
}

// Tải model MediaPipe Pose Landmarker (Apache-2.0) vào assets trước khi build.
val poseModelUrl =
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task"
val poseModelFile = layout.projectDirectory.file("src/main/assets/pose_landmarker_full.task").asFile

val downloadPoseModel by tasks.registering {
    outputs.file(poseModelFile)
    doLast {
        if (!poseModelFile.exists()) {
            poseModelFile.parentFile.mkdirs()
            URI(poseModelUrl).toURL().openStream().use { input ->
                poseModelFile.outputStream().use { input.copyTo(it) }
            }
        }
    }
}

tasks.named("preBuild") {
    dependsOn(downloadPoseModel)
}
