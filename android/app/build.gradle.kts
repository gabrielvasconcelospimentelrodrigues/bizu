import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Chave da versão final (fica fora do Git: keystore.properties + o arquivo .jks).
val chave = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.leitorcorridas"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.leitorcorridas"
        minSdk = 26
        targetSdk = 36
        versionCode = 31
        versionName = "2.2.3"
    }

    signingConfigs {
        if (chave.isNotEmpty()) create("final") {
            storeFile = rootProject.file(chave.getProperty("arquivo"))
            storePassword = chave.getProperty("senha")
            keyAlias = chave.getProperty("apelido")
            keyPassword = chave.getProperty("senha")
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("final")
        }
    }

    // Um APK por tipo de processador: cada celular baixa só o leitor de imagem que usa.
    // arm64-v8a = quase todos os celulares atuais; armeabi-v7a = celulares antigos/mais simples.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a")
            if (project.hasProperty("emulador")) include("x86_64")   // só para testar no emulador: -Pemulador
            isUniversalApk = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    // A interface fica em web/app (a mesma do iPhone e do navegador). Entra no APK como assets/www.
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web"))
    // Plano B (gravação de tela) na versão publicada: -Pgravacao, depois da declaração no Play Console
    if (project.hasProperty("gravacao")) sourceSets["release"].manifest.srcFile("src/gravacao/AndroidManifest.xml")
}

val copiarWeb by tasks.registering(Sync::class) {
    from(rootProject.file("../web/app"))
    into(layout.buildDirectory.dir("web/www"))
}
tasks.named("preBuild") { dependsOn(copiarWeb) }

dependencies {
    // Reconhecimento de texto no próprio celular (modelo embutido, funciona sem internet).
    implementation("com.google.mlkit:text-recognition:16.0.1")
    // FileProvider (compartilhar o backup). Mesma versão que o ML Kit já traz.
    implementation("androidx.core:core:1.9.0")
    // Assinatura pelo Google Play (teste grátis, plano mensal e anual).
    implementation("com.android.billingclient:billing:8.0.0")
    implementation("com.android.installreferrer:installreferrer:2.2")
    implementation("com.google.android.play:app-update:2.1.0")   // pedir para atualizar (atualização dentro do app)
    // Entrar com a conta Google.
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")   // JSONObject de verdade nos testes (o do Android é só um esqueleto)
}
