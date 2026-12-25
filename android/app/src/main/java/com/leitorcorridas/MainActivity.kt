package com.leitorcorridas

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject

/**
 * O app Android é só uma "casca": a interface é o PWA em assets/www.
 * O PWA conversa com o Android pela ponte window.Android (abaixo).
 */
class MainActivity : Activity() {

    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 13+ (e obrigatório a partir do 16): o voltar chega por aqui, não pelo onBackPressed
        if (Build.VERSION.SDK_INT >= 33)
            onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) { voltar() }
        // Barras do sistema na cor do app; segue o modo escuro do celular.
        val escuro = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val fundo = android.graphics.Color.parseColor(if (escuro) "#0B0B10" else "#F4F3EF")
        window.statusBarColor = fundo
        window.navigationBarColor = android.graphics.Color.parseColor(if (escuro) "#0B0B10" else "#F4F3EF")
        if (!escuro) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or
                android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
        web = WebView(this).apply {
            setBackgroundColor(fundo)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            addJavascriptInterface(Ponte(this@MainActivity), "Android")
            // alert()/confirm() do JavaScript viram caixas do Android (sem isso o confirm responde "não" sozinho)
            webChromeClient = object : android.webkit.WebChromeClient() {
                override fun onJsAlert(v: WebView, url: String?, msg: String?, r: android.webkit.JsResult): Boolean {
                    android.app.AlertDialog.Builder(this@MainActivity).setMessage(msg).setPositiveButton("OK") { _, _ -> r.confirm() }.setOnCancelListener { r.cancel() }.show(); return true
                }
                override fun onJsConfirm(v: WebView, url: String?, msg: String?, r: android.webkit.JsResult): Boolean {
                    android.app.AlertDialog.Builder(this@MainActivity).setMessage(msg).setPositiveButton("Sim") { _, _ -> r.confirm() }
                        .setNegativeButton("Cancelar") { _, _ -> r.cancel() }.setOnCancelListener { r.cancel() }.show(); return true
                }
            }
            loadUrl("file:///android_asset/www/index.html")
        }
        setContentView(web)
        if (savedInstanceState == null) religar(intent)
        // Cupom do parceiro vindo do link da Play Store (só na 1ª abertura)
        Origem.ler(this) { ref -> js("typeof bizuReferrer==='function'&&bizuReferrer(${JSONObject.quote(ref)})") }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); religar(intent) }

    /** Toque no aviso "A leitura parou": se o motorista já concordou com a gravação, pede a permissão direto. */
    private fun religar(i: Intent?) {
        if (i?.getBooleanExtra(LIGAR, false) != true) return
        i.removeExtra(LIGAR)
        val aceitou = getSharedPreferences("ligar", MODE_PRIVATE).getBoolean("gravacaoAceita", false)
        if (aceitou && ModoLeitura.atual(this) == ModoLeitura.GRAVACAO && !CapturaService.rodando) pedirGravacao()
    }

    /** Gravação de tela: o Android mostra a própria janela de permissão (tela inteira, para ver a Uber e a 99). */
    @Suppress("DEPRECATION")
    fun pedirGravacao() {
        val m = getSystemService(MEDIA_PROJECTION_SERVICE) as android.media.projection.MediaProjectionManager
        val pedido = if (Build.VERSION.SDK_INT >= 34)
            m.createScreenCaptureIntent(android.media.projection.MediaProjectionConfig.createConfigForDefaultDisplay())
        else m.createScreenCaptureIntent()
        runCatching { startActivityForResult(pedido, PEDIDO_GRAVACAO) }
    }

    override fun onPause() { super.onPause(); visivel = false }

    /** Roda um trecho de JavaScript na interface (precisa ser na thread principal). */
    fun js(codigo: String) = runOnUiThread { web.evaluateJavascript(codigo, null) }

    override fun onResume() {
        super.onResume()
        visivel = true
        web.evaluateJavascript("typeof atualizarStatus==='function'&&atualizarStatus()", null)
        Comunicados.verificar(this, agora = true)
        Atualizacao.verificar(this)
    }

    /** Volta do seletor de arquivos ("Restaurar backup"). */
    @Deprecated("API simples o bastante para este caso")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == Atualizacao.PEDIDO) return   // atualização da Play: o resultado chega pelo ouvinte
        if (requestCode == PEDIDO_GRAVACAO) {
            if (resultCode == RESULT_OK && data != null) CapturaService.ligar(this, resultCode, data)
            web.postDelayed({ js("typeof atualizarStatus==='function'&&(atualizarStatus(),renderInicio())") }, 700)
            return
        }
        if (requestCode != PEDIDO_BACKUP || resultCode != RESULT_OK) return
        val uri = data?.data ?: return
        val msg = Backup.restaurar(this, uri)
        web.evaluateJavascript("typeof aoRestaurar==='function'&&aoRestaurar(${JSONObject.quote(msg)})", null)
    }

    companion object {
        const val PEDIDO_BACKUP = 42
        private const val PEDIDO_GRAVACAO = 43
        const val LIGAR = "ligar"
        /** O Bizu está na frente: a gravação não lê a própria tela (o Histórico também mostra valores). */
        @Volatile var visivel = false
            private set
    }

    @Deprecated("Android 12 ou mais antigo; nos novos o voltar vem pelo OnBackInvokedCallback")
    override fun onBackPressed() = voltar()

    /** Primeiro as janelas da conta/assinatura (bizuVoltar no app.js); depois o histórico do WebView; senão sai. */
    private fun voltar() {
        if (!::web.isInitialized) { finish(); return }
        web.evaluateJavascript("typeof bizuVoltar==='function'&&bizuVoltar()") { r ->
            if (r == "true") return@evaluateJavascript
            if (web.canGoBack()) web.goBack() else finish()
        }
    }
}

/** Métodos que o PWA pode chamar via window.Android.* */
class Ponte(private val ctx: Context) {

    private fun avisarAssinatura(estado: String, plano: String, token: String) {
        (ctx as? MainActivity)?.js("typeof bizuAssinaturaResultado==='function'&&bizuAssinaturaResultado(${JSONObject.quote(estado)},${JSONObject.quote(plano)},${JSONObject.quote(token)})")
    }

    /** Entrar com o Google. A resposta volta em window.bizuLoginGoogle(idToken, erro). */
    @JavascriptInterface
    fun entrarComGoogle() {
        val act = ctx as? Activity ?: return
        Login.entrarComGoogle(act, ctx.getString(R.string.google_client_id)) { token, erro ->
            (ctx as? MainActivity)?.js("typeof bizuLoginGoogle==='function'&&bizuLoginGoogle(${JSONObject.quote(token)},${JSONObject.quote(erro)})")
        }
    }

    /** A leitura do 99 e os prints usam a captura de tela do Android 11+. */
    @JavascriptInterface
    fun leituraPorImagem(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    /** Se o botão do Google pode ser mostrado (o ID do cliente foi preenchido). */
    @JavascriptInterface
    fun loginGoogleDisponivel(): Boolean = ctx.getString(R.string.google_client_id).isNotBlank()

    /** Abre o pagamento do Google Play. A resposta volta em window.bizuAssinaturaResultado. */
    @JavascriptInterface
    fun iniciarAssinatura(plano: String, dias: Int, cupom: String) {
        val act = ctx as? Activity ?: return
        Assinaturas.iniciar(act, plano, dias, this::avisarAssinatura)
    }

    /** Origem da instalação (link do parceiro na Play Store), se já foi lida. */
    @JavascriptInterface
    fun referrer(): String = Origem.lida(ctx)

    /** Preços da Google Play para a tela de planos. A resposta volta em window.bizuPrecosLoja(json). */
    @JavascriptInterface
    fun pedirPrecos() {
        val act = ctx as? MainActivity ?: return
        Assinaturas.precos(act) { json -> act.js("typeof bizuPrecosLoja==='function'&&bizuPrecosLoja($json)") }
    }

    @JavascriptInterface
    fun restaurarCompra() {
        val act = ctx as? Activity ?: return
        Assinaturas.restaurar(act, this::avisarAssinatura)
    }

    @JavascriptInterface
    fun abrirAssinaturasPlay() {
        ctx.startActivity(Intent(Intent.ACTION_VIEW,
            Uri.parse("https://play.google.com/store/account/subscriptions?sku=${Assinaturas.PRODUTO}&package=${ctx.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @JavascriptInterface
    fun getCriterios(): String = Prefs.paraJson(Prefs.carregar(ctx)).toString()

    @JavascriptInterface
    fun salvarCriterios(json: String) = Prefs.salvar(ctx, Prefs.deJson(JSONObject(json)))

    @JavascriptInterface
    fun getHistorico(): String = Historico.ler(ctx)

    /** Tarifa que o Bizu aprendeu de cada categoria ("uber:UberX" → base, km, min, mínimo, ofertas). */
    @JavascriptInterface
    fun tarifasAprendidas(): String = Tarifas.paraJson(Tarifas.aprender(Historico.ler(ctx)))

    /** Bairros que apareceram nas ofertas da cidade atual: {"cidade": "...", "bairros": [{"nome", "n"}]}. */
    @JavascriptInterface
    fun bairrosVistos(): String = Regioes.vistosJson(ctx)

    /** Histórico: o motorista corrige uma oferta para "aceita" ou "recusada" (igual ao iPhone). */
    @JavascriptInterface
    fun marcarDesfecho(ts: String, status: String) {
        val m = ts.toLongOrNull() ?: return
        if (status in setOf("aceita", "recusada", "cancelada", "")) Historico.marcar(ctx, m, status)
    }

    /** Cidade digitada nos Ajustes ("" = excluir). */
    @JavascriptInterface
    fun definirCidade(nome: String) = Geocodificar.definirCidade(ctx, nome)

    /** Quantas ofertas de cada categoria o Bizu já leu (para "faltam N ofertas para aprender"). */
    @JavascriptInterface
    fun ofertasPorCategoria(): String =
        org.json.JSONObject(Tarifas.pontos(Historico.ler(ctx)).mapValues { it.value.size }).toString()

    @JavascriptInterface
    fun registrarManual(valor: Double, km: Double, min: Int, veredito: String) =
        Historico.registrarLinha(ctx, valor, km, min, veredito)

    @JavascriptInterface
    fun limparHistorico() = Historico.limpar(ctx)

    /** "on" = lendo; "travado" = chave ligada mas serviço parado (comum após atualizar no Xiaomi); "off". */
    @JavascriptInterface
    fun estadoServico(): String {
        if (ModoLeitura.atual(ctx) == ModoLeitura.GRAVACAO) return if (CapturaService.rodando) "on" else "off"
        if (RideReaderService.rodando) return "on"
        val alvo = ComponentName(ctx, RideReaderService::class.java).flattenToString()
        val ativos = Settings.Secure.getString(
            ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        return if (ativos.split(':').any { it.equals(alvo, ignoreCase = true) }) "travado" else "off"
    }

    /** "Pausar" do Início: não mostra cartão nem fala até continuar (ou até o fim do dia). */
    @JavascriptInterface
    fun pausado(): Boolean = Pausa.ativa(ctx)

    @JavascriptInterface
    fun pausar(sim: Boolean) {
        Pausa.definir(ctx, sim)
        if (sim) Leitor.ativo?.esconderCartao()
    }

    /** "acessibilidade" ou "gravacao" (escolha do admin): muda os textos e o que o botão Ligar faz. */
    @JavascriptInterface
    fun modoLeitura(): String = ModoLeitura.atual(ctx)

    /** Gravação de tela: chamado depois que o motorista leu a explicação e tocou em "Concordo". */
    @JavascriptInterface
    fun ligarGravacao() {
        val a = ctx as? MainActivity ?: return
        a.getSharedPreferences("ligar", Context.MODE_PRIVATE).edit().putBoolean("gravacaoAceita", true).apply()
        a.runOnUiThread { if (!CapturaService.rodando) a.pedirGravacao() }
    }

    /** Cartão por cima da Uber/99 no modo gravação: precisa da permissão "Sobrepor a outros apps". */
    @JavascriptInterface
    fun podeSobrepor(): Boolean = Settings.canDrawOverlays(ctx)

    @JavascriptInterface
    fun abrirSobreposicao() = abrir(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")),
        detalhesDoApp(),
    )

    @JavascriptInterface
    fun abrirAcessibilidade() {
        // Marca a hora: quando a leitura ligar, o serviço traz o app de volta sozinho.
        ctx.getSharedPreferences("ligar", Context.MODE_PRIVATE).edit()
            .putLong("pedidoEm", System.currentTimeMillis()).apply()
        val alvo = ComponentName(ctx, RideReaderService::class.java).flattenToString()
        // Os extras destacam o item no Android puro; o Xiaomi ignora (não faz mal).
        ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            .putExtra(":settings:fragment_args_key", alvo)
            .putExtra(":settings:show_fragment_args", android.os.Bundle().apply {
                putString(":settings:fragment_args_key", alvo) })
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    // ===== Mensagens rápidas =====

    @JavascriptInterface
    fun getMensagens(): String = org.json.JSONArray(Mensagens.carregar(ctx)).toString()

    @JavascriptInterface
    fun salvarMensagens(json: String) {
        val a = org.json.JSONArray(json)
        Mensagens.salvar(ctx, List(a.length()) { a.getString(it) })
    }

    @JavascriptInterface
    fun copiarTexto(texto: String) = Mensagens.copiar(ctx, texto)

    @JavascriptInterface
    fun notificacaoMensagensLigada(): Boolean = Mensagens.notificacaoLigada(ctx)

    @JavascriptInterface
    fun ligarNotificacaoMensagens(ligar: Boolean) {
        if (ligar) pedirNotificacoes()
        Mensagens.ligarNotificacao(ctx, ligar)
    }

    /** Android 13+: pede a permissão de notificação (mensagens rápidas e aviso das ofertas). */
    @JavascriptInterface
    fun pedirNotificacoes() {
        if (Build.VERSION.SDK_INT >= 33 && ctx is Activity &&
            ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            ctx.runOnUiThread { ctx.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1) }
    }

    // ===== Backup (Google Drive pelo menu Compartilhar) =====

    @JavascriptInterface
    fun salvarBackup() {
        val a = ctx as? Activity ?: return
        a.runOnUiThread { Backup.compartilhar(a) }
    }

    @Suppress("DEPRECATION")
    @JavascriptInterface
    fun restaurarBackup() {
        val a = ctx as? Activity ?: return
        a.runOnUiThread {
            a.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), MainActivity.PEDIDO_BACKUP)
        }
    }

    // ===== Diagnóstico (diário do leitor, para calibrar a leitura) =====

    @JavascriptInterface
    fun diagnosticoKb(): Long = Diagnostico.tamanhoKb(ctx)

    @JavascriptInterface
    fun enviarDiagnostico() {
        val a = ctx as? Activity ?: return
        a.runOnUiThread { Diagnostico.compartilhar(a) }
    }

    @JavascriptInterface
    fun limparDiagnostico() = Diagnostico.limpar(ctx)

    // ===== Histórico: prints e planilha =====

    @JavascriptInterface
    fun listaCapturas(): String = Capturas.lista(ctx)

    @JavascriptInterface
    fun capturaBase64(momento: String): String = Capturas.base64(ctx, momento)

    @JavascriptInterface
    fun exportarCsv(nome: String, conteudo: String): String = Exportar.csv(ctx, nome, conteudo)

    /** Exemplo com o aviso de região (Ajustes → Regiões). false se a leitura de tela estiver desligada. */
    @JavascriptInterface
    fun verExemploRegiao(): Boolean {
        val s = Leitor.ativo ?: return false
        s.mostrarExemplo(comRegiao = true)
        return true
    }

    /** Chave do mapa de "online" do painel admin (vem do app logado; "" ao sair da conta). */
    @JavascriptInterface
    fun guardarChavePresenca(chave: String) = Presenca.guardarChave(ctx, chave)

    /** Abre um link fora do app (WhatsApp para indicar, por exemplo). Só https. */
    @JavascriptInterface
    fun abrirLink(url: String) {
        if (!url.startsWith("https://")) return
        runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    @JavascriptInterface
    fun temChavePresenca(): Boolean = Presenca.temChave(ctx)

    /** Estado da assinatura (teste, ativa, vencida...) para escolher quais avisos do painel chegam. */
    @JavascriptInterface
    fun guardarEstadoAssinatura(estado: String) = Comunicados.guardarEstado(ctx, estado)

    /** Exemplo da barra da corrida (Ajustes → Cartão). false se a leitura de tela estiver desligada. */
    @JavascriptInterface
    fun verExemploBarra(): Boolean {
        val s = Leitor.ativo ?: return false
        s.mostrarExemploBarra()
        return true
    }

    /** false se a leitura de tela estiver desligada (o cartão só aparece com ela ligada). */
    @JavascriptInterface
    fun verExemploCartao(): Boolean {
        val s = Leitor.ativo ?: return false
        s.mostrarExemplo()
        return true
    }

    // ===== Configuração inicial (checklist) =====

    @JavascriptInterface
    fun ehXiaomi(): Boolean = Build.MANUFACTURER.lowercase().let {
        it.contains("xiaomi") || it.contains("redmi") || it.contains("poco")
    }

    /** Sem restrição de bateria: o Android não "dorme" o serviço no meio do expediente. */
    @JavascriptInterface
    fun bateriaLiberada(): Boolean =
        (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager)
            .isIgnoringBatteryOptimizations(ctx.packageName)

    /** Abre a lista de economia de bateria (sem a permissão REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, que a Play Store restringe). */
    @JavascriptInterface
    fun liberarBateria() = abrir(
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")),
    )

    /** Xiaomi: "Inicialização automática" — sem isso o serviço pode não religar. */
    @JavascriptInterface
    fun abrirInicioAutomatico() = abrir(
        Intent().setComponent(ComponentName("com.miui.securitycenter",
            "com.miui.permcenter.autostart.AutoStartManagementActivity")),
        detalhesDoApp(),
    )

    /** Xiaomi: "Exibir janelas pop-up em segundo plano" — necessário para o balão. */
    @JavascriptInterface
    fun abrirPermissoesXiaomi() = abrir(
        Intent("miui.intent.action.APP_PERM_EDITOR")
            .setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
            .putExtra("extra_pkgname", ctx.packageName),
        detalhesDoApp(),
    )

    private fun detalhesDoApp() =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))

    /** Tenta cada tela em ordem (cada fabricante tem a sua); para na primeira que abrir. */
    private fun abrir(vararg opcoes: Intent) {
        for (i in opcoes) {
            val ok = runCatching { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
            if (ok) return
        }
    }
}
