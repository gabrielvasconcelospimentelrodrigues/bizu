// Regras do negócio (sem rede, fácil de testar): usuários, cupons, estado da assinatura e painel do admin.
export const DIA = 864e5;
export const DIAS_TESTE = 7, CARENCIA = 3;
export const PRECO = { mensal: 10.9, anual: 118.8 };

export const cuponsIniciais = () => ({
  BIZU30: { dias: 30, limite: 100, usos: 0, ativo: true, descricao: "30 dias de teste, em vez de 7" },
  NATAL: { dias: 14, limite: 50, usos: 0, ativo: false, descricao: "14 dias de teste, em vez de 7" },
});

/** Traduz a resposta do Google (subscriptionsv2) para o estado do Bizu. */
export function estadoDoGoogle(g, { agora = Date.now(), diasTeste = DIAS_TESTE } = {}) {
  const item = g?.lineItems?.[0];
  if (!item) return { estado: "nenhuma" };
  const fim = Date.parse(item.expiryTime);
  const inicio = Date.parse(g.startTime) || agora;
  const plano = item.offerDetails?.basePlanId === "anual" ? "anual" : "mensal";
  const base = { plano, inicio, fim, produto: item.productId };
  switch (g.subscriptionState) {
    case "SUBSCRIPTION_STATE_ACTIVE":
      return { ...base, estado: agora < inicio + diasTeste * DIA ? "teste" : "ativa" };
    case "SUBSCRIPTION_STATE_CANCELED":
      return { ...base, estado: agora < fim ? "cancelada" : "vencida" };
    case "SUBSCRIPTION_STATE_IN_GRACE_PERIOD":
    case "SUBSCRIPTION_STATE_ON_HOLD":
      return { ...base, estado: "falha" };
    case "SUBSCRIPTION_STATE_EXPIRED":
      return { ...base, estado: "vencida" };
    default:
      return { estado: "nenhuma" };   // PENDING e desconhecidos: ainda não vale
  }
}

/** Tem acesso agora? (a carência de 3 dias vale só para cobrança recusada) */
export function temAcesso(u, agora = Date.now()) {
  if (!u) return false;
  if (u.extraAte && agora < u.extraAte) return true;          // cortesia do admin
  if (u.suspenso) return false;
  if (["teste", "ativa", "cancelada"].includes(u.estado)) return agora < u.fim;
  if (u.estado === "falha") return agora < u.fim + CARENCIA * DIA;
  return false;
}

export function validarCupom(cupons, codigo) {
  const c = cupons[String(codigo || "").trim().toUpperCase()];
  if (!c) return { ok: false, erro: "Esse cupom não existe." };
  if (!c.ativo) return { ok: false, erro: "Esse cupom foi encerrado." };
  if (c.usos >= c.limite) return { ok: false, erro: "Esse cupom esgotou." };
  return { ok: true, dias: c.dias };
}

export function resumo(usuarios, agora = Date.now()) {
  const l = Object.values(usuarios), por = e => l.filter(u => u.estado === e);
  const ativos = por("ativa"), testes = por("teste");
  const mrr = ativos.reduce((s, u) => s + (u.plano === "anual" ? PRECO.anual / 12 : PRECO.mensal), 0);
  const fimTeste3d = testes.filter(u => u.fim - agora <= 3 * DIA && u.fim > agora).length;
  const convertidos = l.filter(u => u.estado === "ativa" || u.estado === "cancelada" || u.estado === "falha").length;
  const acabaram = l.filter(u => u.estado !== "teste" && u.estado !== "nenhuma").length;
  return {
    total: l.length, ativos: ativos.length, emTeste: testes.length, comCupom: testes.filter(u => u.cupom).length,
    falhas: por("falha").length, cancelados: por("cancelada").length + por("vencida").length,
    mrr: +mrr.toFixed(2), testesTerminam3Dias: fimTeste3d,
    conversao: acabaram ? Math.round(convertidos / acabaram * 100) : null,
  };
}
