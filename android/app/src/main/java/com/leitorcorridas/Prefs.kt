package com.leitorcorridas

import android.content.Context
import org.json.JSONObject

/** Guarda os critérios como um JSON só (o mesmo formato que o PWA usa). */
object Prefs {
    private const val NOME = "criterios"
    private const val CHAVE = "json"

    fun carregar(ctx: Context): Criterios {
        val p = ctx.getSharedPreferences(NOME, Context.MODE_PRIVATE)
        val json = p.getString(CHAVE, null)
        if (json != null) return runCatching { deJson(JSONObject(json)) }.getOrDefault(Criterios())

        // Versão antiga guardava cada campo como float: aproveita o que o motorista já tinha salvo.
        val antigo = JSONObject()
        for (k in listOf("minPorKm", "minPorHora", "maxKmBusca", "notaMinima"))
            if (p.contains(k)) antigo.put(k, p.getFloat(k, 0f).toString().toDouble())
        if (p.contains("vozAtiva")) antigo.put("vozAtiva", p.getBoolean("vozAtiva", true))
        return deJson(antigo)
    }

    fun salvar(ctx: Context, c: Criterios) {
        ctx.getSharedPreferences(NOME, Context.MODE_PRIVATE).edit()
            .putString(CHAVE, paraJson(c).toString()).apply()
    }

    /** Começa pelo JSON completo que veio do app (campos que o Android não usa, como entregas, ficam guardados) e põe por cima os que ele conhece. */
    fun paraJson(c: Criterios): JSONObject = (runCatching { JSONObject(c.resto) }.getOrDefault(JSONObject()))
        .put("appUber", c.appUber).put("app99", c.app99)
        .put("veiculo", c.veiculo)
        .put("kmRuim", c.kmRuim).put("kmBom", c.kmBom)
        .put("horaRuim", c.horaRuim).put("horaBom", c.horaBom)
        .put("valorMinimo", c.valorMinimo).put("notaMinima", c.notaMinima)
        .put("maxKmBusca", c.maxKmBusca).put("maxMinBusca", c.maxMinBusca)
        .put("maxKmTotal", c.maxKmTotal).put("maxMinTotal", c.maxMinTotal)
        .put("alertaParadas", c.alertaParadas).put("alertaPassageiroNovo", c.alertaPassageiroNovo)
        .put("precoCombustivel", c.precoCombustivel).put("consumoKmL", c.consumoKmL)
        .put("manutencaoPorKm", c.manutencaoPorKm)
        .put("depreciacaoPorKm", c.depreciacaoPorKm).put("nivelCusto", c.nivelCusto).put("vazioPct", c.vazioPct)
        .put("extrasMes", c.extrasMes).put("reservaPct", c.reservaPct).put("esperaMin", c.esperaMin).put("esperaManual", c.esperaManual).put("carro", runCatching { JSONObject(c.carro) }.getOrDefault(JSONObject()))
        .put("frota", runCatching { JSONObject(c.frota) }.getOrDefault(JSONObject())).put("tipoVeiculo", c.tipoVeiculo).put("combustivel", c.combustivel).put("appLalamove", c.appLalamove)
        .put("precoCasa", c.precoCasa).put("precoPosto", c.precoPosto).put("pctCasa", c.pctCasa).put("precoLitro", c.precoLitro)
        .put("custosFixos", c.custosFixos).put("fixosPeriodo", c.fixosPeriodo)
        .put("kmPorDia", c.kmPorDia).put("horasPorDia", c.horasPorDia).put("diasPorMes", c.diasPorMes)
        .put("mostrarKm", c.mostrarKm).put("mostrarHora", c.mostrarHora)
        .put("mostrarLucro", c.mostrarLucro).put("mostrarLucroPct", c.mostrarLucroPct)
        .put("mostrarEnderecos", c.mostrarEnderecos).put("mostrarMotivos", c.mostrarMotivos)
        .put("mostrarFrase", c.mostrarFrase).put("mostrarDinheiro", c.mostrarDinheiro)
        .put("mostrarLucroHoje", c.mostrarLucroHoje).put("tamanhoCartao", c.tamanhoCartao)
        .put("tamanhoFonte", c.tamanhoFonte).put("mapaPadrao", c.mapaPadrao).put("temaCartao", c.temaCartao)
        .put("avisoNotificacao", c.avisoNotificacao)
        .put("tempoCartao", c.tempoCartao).put("fecharAoAceitar", c.fecharAoAceitar).put("barraViagem", c.barraViagem).put("fecharAoRecusar", c.fecharAoRecusar)
        .put("vozAtiva", c.vozAtiva).put("vozValor", c.vozValor).put("vozKm", c.vozKm)
        .put("vozHora", c.vozHora).put("vozLucro", c.vozLucro).put("vozAlertas", c.vozAlertas)
        .put("vozFiltro", c.vozFiltro).put("vozVelocidade", c.vozVelocidade).put("somAtivo", c.somAtivo)
        .put("vibrar", c.vibrar).put("cartaoFiltro", c.cartaoFiltro).put("metaLucroDia", c.metaLucroDia)
        .put("capturaAutomatica", c.capturaAutomatica)
        .put("categoriasUber", c.categoriasUber).put("categorias99", c.categorias99)
        .put("compararCategoria", c.compararCategoria).put("limiteCategoria", c.limiteCategoria)
        .put("tarifasManuais", runCatching { JSONObject(c.tarifasManuais) }.getOrDefault(JSONObject()))
        .put("metaAtiva", c.metaAtiva).put("metaNome", c.metaNome).put("metaTotal", c.metaTotal)
        .put("metaFeitas", c.metaFeitas).put("metaInicio", c.metaInicio).put("metaApp", c.metaApp)
        .put("regiaoAtiva", c.regiaoAtiva).put("regiaoOnde", c.regiaoOnde)
        .put("regioes", runCatching { JSONObject(c.regioes) }.getOrDefault(JSONObject()))

    /** Campo ausente = valor padrão (assim versões novas não quebram o que já estava salvo). */
    fun deJson(j: JSONObject): Criterios {
        val d = Criterios()
        // Versão anterior tinha só um "mínimo": ele vira o "bom", e 15% abaixo vira o "ruim".
        val kmBom = j.optDouble("kmBom", j.optDouble("minPorKm", d.kmBom))
        val horaBom = j.optDouble("horaBom", j.optDouble("minPorHora", d.horaBom))
        fun arred(v: Double) = Math.round(v * 100) / 100.0
        return Criterios(
            resto = j.toString(),
            appUber = j.optBoolean("appUber", d.appUber),
            app99 = j.optBoolean("app99", d.app99),
            veiculo = j.optString("veiculo", d.veiculo),
            kmBom = kmBom,
            kmRuim = j.optDouble("kmRuim", if (j.has("minPorKm")) arred(kmBom * 0.85) else d.kmRuim),
            horaBom = horaBom,
            horaRuim = j.optDouble("horaRuim", if (j.has("minPorHora")) arred(horaBom * 0.85) else d.horaRuim),
            valorMinimo = j.optDouble("valorMinimo", d.valorMinimo),
            notaMinima = j.optDouble("notaMinima", d.notaMinima),
            maxKmBusca = j.optDouble("maxKmBusca", d.maxKmBusca),
            maxMinBusca = j.optInt("maxMinBusca", d.maxMinBusca),
            maxKmTotal = j.optDouble("maxKmTotal", d.maxKmTotal),
            maxMinTotal = j.optInt("maxMinTotal", d.maxMinTotal),
            alertaParadas = j.optBoolean("alertaParadas", d.alertaParadas),
            alertaPassageiroNovo = j.optBoolean("alertaPassageiroNovo", d.alertaPassageiroNovo),
            precoCombustivel = j.optDouble("precoCombustivel", d.precoCombustivel),
            consumoKmL = j.optDouble("consumoKmL", d.consumoKmL),
            manutencaoPorKm = j.optDouble("manutencaoPorKm", d.manutencaoPorKm),
            depreciacaoPorKm = j.optDouble("depreciacaoPorKm", d.depreciacaoPorKm),
            nivelCusto = j.optString("nivelCusto", d.nivelCusto), vazioPct = j.optDouble("vazioPct", d.vazioPct),
            extrasMes = j.optDouble("extrasMes", d.extrasMes), reservaPct = j.optDouble("reservaPct", d.reservaPct), esperaMin = j.optDouble("esperaMin", d.esperaMin), esperaManual = j.optBoolean("esperaManual", d.esperaManual),
            carro = j.optJSONObject("carro")?.toString() ?: d.carro,
            frota = j.optJSONObject("frota")?.toString() ?: d.frota, tipoVeiculo = j.optString("tipoVeiculo", d.tipoVeiculo),
            combustivel = j.optString("combustivel", d.combustivel), appLalamove = j.optBoolean("appLalamove", d.appLalamove),
            precoCasa = j.optDouble("precoCasa", d.precoCasa), precoPosto = j.optDouble("precoPosto", d.precoPosto),
            pctCasa = j.optDouble("pctCasa", d.pctCasa), precoLitro = j.optDouble("precoLitro", d.precoLitro),
            // Versão anterior guardava "custosFixosMes" (sempre por mês)
            custosFixos = j.optDouble("custosFixos", j.optDouble("custosFixosMes", d.custosFixos)),
            fixosPeriodo = j.optString("fixosPeriodo", if (j.has("custosFixosMes")) "mes" else d.fixosPeriodo),
            kmPorDia = j.optDouble("kmPorDia", d.kmPorDia),
            horasPorDia = j.optDouble("horasPorDia", d.horasPorDia),
            diasPorMes = j.optInt("diasPorMes", d.diasPorMes),
            mostrarKm = j.optBoolean("mostrarKm", d.mostrarKm),
            mostrarHora = j.optBoolean("mostrarHora", d.mostrarHora),
            mostrarLucro = j.optBoolean("mostrarLucro", d.mostrarLucro),
            mostrarLucroPct = j.optBoolean("mostrarLucroPct", d.mostrarLucroPct),
            mostrarEnderecos = j.optBoolean("mostrarEnderecos", d.mostrarEnderecos),
            mostrarMotivos = j.optBoolean("mostrarMotivos", d.mostrarMotivos),
            mostrarFrase = j.optBoolean("mostrarFrase", d.mostrarFrase),
            mostrarDinheiro = j.optBoolean("mostrarDinheiro", d.mostrarDinheiro),
            mostrarLucroHoje = j.optBoolean("mostrarLucroHoje", d.mostrarLucroHoje),
            tamanhoCartao = j.optString("tamanhoCartao", d.tamanhoCartao),
            tamanhoFonte = j.optString("tamanhoFonte", d.tamanhoFonte),
            mapaPadrao = j.optString("mapaPadrao", d.mapaPadrao),
            temaCartao = j.optString("temaCartao", d.temaCartao),
            avisoNotificacao = j.optBoolean("avisoNotificacao", d.avisoNotificacao),
            tempoCartao = j.optString("tempoCartao", d.tempoCartao),
            fecharAoAceitar = j.optBoolean("fecharAoAceitar", d.fecharAoAceitar),
            barraViagem = j.optBoolean("barraViagem", d.barraViagem),
            fecharAoRecusar = j.optBoolean("fecharAoRecusar", d.fecharAoRecusar),
            vozAtiva = j.optBoolean("vozAtiva", d.vozAtiva),
            vozValor = j.optBoolean("vozValor", d.vozValor),
            vozKm = j.optBoolean("vozKm", d.vozKm),
            vozHora = j.optBoolean("vozHora", d.vozHora),
            vozLucro = j.optBoolean("vozLucro", d.vozLucro),
            vozAlertas = j.optBoolean("vozAlertas", d.vozAlertas),
            vozFiltro = j.optString("vozFiltro", d.vozFiltro),
            vozVelocidade = j.optString("vozVelocidade", d.vozVelocidade),
            somAtivo = j.optBoolean("somAtivo", d.somAtivo),
            vibrar = j.optBoolean("vibrar", d.vibrar),
            cartaoFiltro = j.optString("cartaoFiltro", d.cartaoFiltro).takeIf { it in setOf("todas", "boasMedias", "boas") } ?: d.cartaoFiltro,
            metaLucroDia = j.optDouble("metaLucroDia", d.metaLucroDia).takeIf { !it.isNaN() && it >= 0 } ?: 0.0,
            capturaAutomatica = j.optBoolean("capturaAutomatica", d.capturaAutomatica),
            categoriasUber = j.optString("categoriasUber", d.categoriasUber),
            categorias99 = j.optString("categorias99", d.categorias99),
            compararCategoria = j.optBoolean("compararCategoria", d.compararCategoria),
            limiteCategoria = j.optInt("limiteCategoria", d.limiteCategoria),
            tarifasManuais = (j.optJSONObject("tarifasManuais") ?: JSONObject()).toString(),
            metaAtiva = j.optBoolean("metaAtiva", d.metaAtiva),
            metaNome = j.optString("metaNome", d.metaNome),
            metaTotal = j.optInt("metaTotal", d.metaTotal),
            metaFeitas = j.optInt("metaFeitas", d.metaFeitas),
            metaInicio = j.optLong("metaInicio", d.metaInicio),
            metaApp = j.optString("metaApp", d.metaApp),
            regiaoAtiva = j.optBoolean("regiaoAtiva", d.regiaoAtiva),
            regiaoOnde = j.optString("regiaoOnde", d.regiaoOnde),
            regioes = (j.optJSONObject("regioes") ?: JSONObject()).toString(),
        )
    }
}

/**
 * "Pausar" do Início: o leitor continua ligado em Acessibilidade, mas não mostra cartão nem fala.
 * Vale até a pessoa tocar em "Continuar" ou até o fim do dia (para ninguém esquecer pausado).
 */
object Pausa {
    private const val NOME = "pausa"
    fun ativa(ctx: Context): Boolean {
        val ate = ctx.getSharedPreferences(NOME, Context.MODE_PRIVATE).getLong("ate", 0L)
        return System.currentTimeMillis() < ate
    }
    fun definir(ctx: Context, pausar: Boolean) {
        val fimDoDia = java.util.Calendar.getInstance().apply {
            set(java.util.Calendar.HOUR_OF_DAY, 23); set(java.util.Calendar.MINUTE, 59); set(java.util.Calendar.SECOND, 59)
        }.timeInMillis
        ctx.getSharedPreferences(NOME, Context.MODE_PRIVATE).edit().putLong("ate", if (pausar) fimDoDia else 0L).apply()
    }
}

/** Histórico simples das ofertas vistas (para relatórios futuros). */
object Historico {
    private const val ARQ = "historico.csv"

    /** Linha: momento;valor;km;min;veredito;app (app = uber | 99 | manual). Devolve o momento (nome do print). */
    fun registrar(ctx: Context, o: RideOffer, a: Avaliacao, app: String, bairroDestino: String? = null, bairroEmbarque: String? = null): Long =
        registrarLinha(ctx, o.valor, o.kmTotal, o.minTotal, a.veredito.name, app, extra(o, bairroDestino, bairroEmbarque))

    /**
     * Campos 7 a 14 (status e valor pago ficam vazios até o desfecho):
     * categoria;kmViagem;minViagem;adicional;bairroDestino;bairroEmbarque.
     * Categoria e km/min: o Bizu aprende a tarifa (ver Tarifas). Bairros: para saber onde a corrida termina.
     */
    internal fun extra(o: RideOffer, bairroDestino: String? = null, bairroEmbarque: String? = null): String {
        fun limpo(s: String?) = s?.replace(';', ' ')?.replace('\n', ' ') ?: ""
        return ";;;${o.categoria ?: ""};${o.kmViagem};${o.minViagem};${o.adicional};${limpo(bairroDestino)};${limpo(bairroEmbarque)}"
    }

    @Synchronized
    fun registrarLinha(ctx: Context, valor: Double, km: Double, min: Int, veredito: String, app: String = "manual", extra: String = ""): Long {
        val momento = System.currentTimeMillis()
        val linha = "$momento;$valor;$km;$min;$veredito;$app$extra\n"
        ctx.openFileOutput(ARQ, Context.MODE_APPEND).use { it.write(linha.toByteArray()) }
        return momento
    }

    // Todas as operações são @Synchronized: o app lê o histórico a cada 5 s enquanto o leitor grava.

    @Synchronized
    fun ler(ctx: Context): String =
        runCatching { ctx.openFileInput(ARQ).bufferedReader().readText() }.getOrDefault("")

    @Synchronized
    fun limpar(ctx: Context) { ctx.deleteFile(ARQ); Capturas.limpar(ctx) }

    /**
     * Marca o desfecho da oferta (7º campo: aceita | interesse | perdida | cancelada | recusada)
     * e, se souber, o valor que a Uber realmente pagou (8º campo).
     */
    @Synchronized
    fun marcar(ctx: Context, momento: Long, status: String, valorFinal: Double? = null) {
        val atual = ler(ctx)
        if (!atual.contains("$momento;")) return // histórico foi limpo nesse meio-tempo
        val novo = atual.lines().filter { it.isNotBlank() }.joinToString("\n", postfix = "\n") { l ->
            if (!l.startsWith("$momento;")) l else linhaMarcada(l, status, valorFinal)
        }
        substituir(ctx, novo)
    }

    internal fun linhaMarcada(l: String, status: String, valorFinal: Double?): String {
        val c = l.split(';').toMutableList()
        while (c.size < 7) c += ""
        c[6] = status
        if (valorFinal != null) { if (c.size < 8) c += ""; c[7] = valorFinal.toString() }
        return c.joinToString(";")
    }

    /**
     * Troca o histórico inteiro (marcar e restaurar backup). Grava num arquivo temporário e só então
     * troca pelo original: se o celular fechar o app no meio, o histórico antigo continua inteiro.
     */
    @Synchronized
    fun substituir(ctx: Context, conteudo: String) {
        val tmp = java.io.File(ctx.filesDir, "$ARQ.tmp")
        tmp.writeText(conteudo)
        if (!tmp.renameTo(java.io.File(ctx.filesDir, ARQ))) {
            ctx.openFileOutput(ARQ, Context.MODE_PRIVATE).use { it.write(conteudo.toByteArray()) }
            tmp.delete()
        }
    }
}
