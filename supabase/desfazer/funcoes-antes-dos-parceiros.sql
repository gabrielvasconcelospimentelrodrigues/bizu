CREATE OR REPLACE FUNCTION public.admin_confirmar_pix(p_id bigint)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  x record; ate timestamptz;
begin
  perform public.admin_checar();
  select * into x from public.pix_pedidos where id = p_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if x.status <> 'pendente' then raise exception 'Esse pedido já foi %.', x.status; end if;
  update public.pix_pedidos set status = 'confirmado', confirmado_em = now() where id = p_id;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set pago_ate = greatest(coalesce(pago_ate, now()), now())
                                      + case x.plano when 'anual' then interval '365 days' when 'semestral' then interval '183 days' else interval '30 days' end
   where id = x.usuario returning pago_ate into ate;
  perform public.liberar_indicacao(x.usuario);
  return ate;
end $function$
;

CREATE OR REPLACE FUNCTION public.liberar_indicacao(p_indicado uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c record; n text;
begin
  select * into c from public.config_app where id = 1;
  if not c.indicacao_ativa then return; end if;
  update public.indicacoes set status = 'a_pagar', valor = c.indicacao_valor, liberado_em = now()
   where indicado = p_indicado and status = 'cadastrou'
  returning (select nome from public.perfis where id = indicador) into n;
  if found then
    perform public.avisar_admin('Indicação a pagar', coalesce(n, 'Alguém') || ' tem R$ ' || replace(c.indicacao_valor::text, '.', ',')
                                || ' para receber.', 'https://admin.bizu.site/#indicacoes');
  end if;
exception when others then null;   -- o aviso nunca impede a confirmação do pagamento
end $function$
;

CREATE OR REPLACE FUNCTION public.perfis_conferir()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  u record;
begin
  select email into new.email from auth.users where id = new.id;
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('bizu.servidor', true), '') <> '1' then
      new.teste_inicio := old.teste_inicio; new.extra_dias := old.extra_dias;
      new.suspenso := old.suspenso; new.cupom := old.cupom; new.pago_ate := old.pago_ate;
      new.codigo := old.codigo; new.indicado_por := old.indicado_por; new.pix_indicacao := old.pix_indicacao;
      new.config := old.config; new.config_em := old.config_em;
    end if;
    if new.telefone is not distinct from old.telefone then return new; end if;
  else
    new.pago_ate := null; new.indicado_por := null; new.pix_indicacao := null; new.config := null; new.config_em := null;
    new.codigo := public.gerar_codigo();
    new.extra_dias := greatest(coalesce(new.extra_dias, 0), coalesce((select teste_extra from public.config_app where id = 1), 0));
  end if;
  select * into u from public.testes_usados
   where chave in (md5('e:' || lower(coalesce(new.email, ''))), md5('t:' || coalesce(new.telefone, '')))
   order by teste_inicio limit 1;
  if found and u.teste_inicio < new.teste_inicio then
    new.teste_inicio := u.teste_inicio;
    new.extra_dias := greatest(new.extra_dias, u.extra_dias);
    new.cupom := coalesce(new.cupom, u.cupom);
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.preco_plano(p_plano text, p_usuario uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  pl record; virada timestamptz;
begin
  select * into pl from public.planos where id = p_plano and ativo;
  if not found then return null; end if;
  select precos_novos_em into virada from public.config_app where id = 1;
  if virada is null or now() < virada then return pl.legado_centavos; end if;   -- antes da virada: só os planos antigos
  if pl.legado_centavos is not null and p_usuario is not null and exists (
       select 1 from public.pix_pedidos x join public.perfis p on p.id = x.usuario
        where x.usuario = p_usuario and x.plano = p_plano and x.status = 'confirmado' and round(x.valor * 100) = pl.legado_centavos
          and p.pago_ate >= now() - interval '3 days') then
    return pl.legado_centavos;                                                   -- assinante antigo que não deixou vencer
  end if;
  return pl.centavos;
end $function$
;

CREATE OR REPLACE FUNCTION public.usar_cupom(p_codigo text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p record; c record;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into p from public.perfis where id = auth.uid() for update;
  if not found then raise exception 'Complete seu cadastro primeiro.'; end if;
  if p.cupom is not null then raise exception 'Você já usou o cupom %.', p.cupom; end if;
  select * into c from public.cupons where codigo = upper(trim(p_codigo)) for update;
  if not found or not c.ativo or c.usos >= c.limite then raise exception 'Esse cupom não existe ou já venceu.'; end if;
  update public.cupons set usos = usos + 1 where codigo = c.codigo;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set cupom = c.codigo, extra_dias = greatest(extra_dias, c.dias - 7) where id = p.id;
  return c.dias;
end $function$
;

CREATE OR REPLACE FUNCTION public.usar_indicacao(p_codigo text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare eu record; ind record;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into eu from public.perfis where id = auth.uid();
  if not found then raise exception 'Complete o cadastro primeiro.'; end if;
  if eu.indicado_por is not null or exists (select 1 from public.indicacoes where indicado = auth.uid()) then
    raise exception 'Sua conta já tem uma indicação.'; end if;
  if eu.pago_ate is not null then raise exception 'A indicação vale só para contas novas.'; end if;
  if eu.teste_inicio < now() - interval '3 days' then raise exception 'O código vale só nos 3 primeiros dias da conta.'; end if;
  select * into ind from public.perfis where codigo = upper(trim(p_codigo));
  if not found then raise exception 'Código não encontrado. Confira as letras.'; end if;
  if ind.id = auth.uid() then raise exception 'Esse é o seu próprio código.'; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set indicado_por = ind.id where id = auth.uid();
  insert into public.indicacoes (indicador, indicado, nome) values (ind.id, auth.uid(), split_part(coalesce(eu.nome, ''), ' ', 1));
  return split_part(coalesce(ind.nome, ''), ' ', 1);
end $function$
;
