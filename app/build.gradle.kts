plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.leitorcorridas"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.leitorcorridas"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    // Reconhecimento de texto no próprio celular (modelo embutido, funciona sem internet).
    implementation("com.google.mlkit:text-recognition:16.0.1")
    // FileProvider (compartilhar o backup). Mesma versão que o ML Kit já traz.
    implementation("androidx.core:core:1.9.0")
    testImplementation("junit:junit:4.13.2")
}
