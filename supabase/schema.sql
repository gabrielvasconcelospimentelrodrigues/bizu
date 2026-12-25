-- Bizu: contas no Supabase.
-- Como usar: Supabase → SQL Editor → New query → cole este arquivo inteiro → Run.
-- Pode rodar de novo sem problema (só cria o que ainda não existe).

-- ===== Perfil de cada motorista (o login fica em auth.users, do próprio Supabase) =====
create table if not exists public.perfis (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  nome       text,
  telefone   text unique,            -- +55DDDNÚMERO; um celular por conta
  criado     timestamptz not null default now(),
  atualizado timestamptz not null default now()
);

alter table public.perfis enable row level security;

-- Cada pessoa só vê e só muda o próprio perfil.
drop policy if exists "ver o próprio perfil" on public.perfis;
create policy "ver o próprio perfil" on public.perfis
  for select to authenticated using (auth.uid() = id);

drop policy if exists "criar o próprio perfil" on public.perfis;
create policy "criar o próprio perfil" on public.perfis
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "mudar o próprio perfil" on public.perfis;
create policy "mudar o próprio perfil" on public.perfis
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

create or replace function public.perfis_atualizado() returns trigger
language plpgsql set search_path = public as $$
begin
  new.atualizado := now();
  return new;
end $$;

drop trigger if exists perfis_atualizado on public.perfis;
create trigger perfis_atualizado before update on public.perfis
  for each row execute function public.perfis_atualizado();

-- ===== Pedidos de suporte (o app grava pela função abaixo; ninguém lê pelo app) =====
create table if not exists public.suporte (
  id         bigint generated always as identity primary key,
  protocolo  text unique not null,
  email      text not null,
  assunto    text not null default 'outro',
  mensagem   text not null,
  nome       text,
  telefone   text,
  usuario    uuid references auth.users (id) on delete set null,
  status     text not null default 'aberto',
  criado     timestamptz not null default now()
);

alter table public.suporte enable row level security;   -- sem políticas: só a função grava

create or replace function public.abrir_suporte(
  p_email text, p_assunto text, p_mensagem text, p_nome text default null, p_telefone text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  p text;
begin
  if p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'e-mail inválido'; end if;
  if length(coalesce(p_mensagem, '')) not between 10 and 2000 then raise exception 'mensagem muito curta ou longa'; end if;
  -- Contra quem tenta encher a tabela: no máximo 5 pedidos por e-mail por hora
  if (select count(*) from public.suporte where email = lower(p_email) and criado > now() - interval '1 hour') >= 5 then
    raise exception 'muitos pedidos seguidos, tente mais tarde';
  end if;
  p := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
  insert into public.suporte (protocolo, email, assunto, mensagem, nome, telefone, usuario)
  values (p, lower(p_email), coalesce(nullif(p_assunto, ''), 'outro'), p_mensagem,
          left(p_nome, 120), left(p_telefone, 30), auth.uid());
  return p;
end $$;

revoke all on function public.abrir_suporte(text, text, text, text, text) from public;
grant execute on function public.abrir_suporte(text, text, text, text, text) to anon, authenticated;

-- ===== LGPD: a pessoa apaga a própria conta (o perfil vai junto, pelo "on delete cascade") =====
create or replace function public.apagar_minha_conta() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;

revoke all on function public.apagar_minha_conta() from public, anon;
grant execute on function public.apagar_minha_conta() to authenticated;

-- ===== Teste grátis: começa uma vez só, no primeiro cadastro (sair/entrar ou reinstalar não renova) =====
alter table public.perfis add column if not exists teste_inicio timestamptz not null default now();

-- O app só pode gravar nome, celular e e-mail; a data do teste é do servidor.
revoke insert, update on public.perfis from authenticated;
grant insert (id, email, nome, telefone) on public.perfis to authenticated;
-- "id" entra porque o upsert do app regrava a chave; o RLS (auth.uid() = id) impede trocar para outra pessoa.
grant update (id, email, nome, telefone) on public.perfis to authenticated;

-- =====================================================================
-- v2 (02/12/2026): painel admin, cupons no servidor, suspensão e teste que não renova
-- =====================================================================

-- Dias a mais de teste (cupom ou cortesia do admin), suspensão e o cupom usado. Só o servidor grava.
alter table public.perfis add column if not exists extra_dias int not null default 0;
alter table public.perfis add column if not exists suspenso boolean not null default false;
alter table public.perfis add column if not exists cupom text;

-- ===== Quem é admin (só dá para incluir pelo SQL Editor do Supabase) =====
create table if not exists public.admins (id uuid primary key references auth.users (id) on delete cascade);
alter table public.admins enable row level security;   -- sem políticas: ninguém lê nem grava pelo app

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where id = auth.uid());
$$;
revoke all on function public.eh_admin() from public, anon;
grant execute on function public.eh_admin() to authenticated;

-- ===== Proteção do perfil =====
-- 1) O e-mail do perfil vem do login (o app não consegue gravar um e-mail falso).
-- 2) As colunas do servidor (teste, dias extras, suspensão, cupom) só mudam pelas funções abaixo.
-- 3) Quem apagou a conta e voltou com o mesmo e-mail ou celular continua com o teste antigo.
create table if not exists public.testes_usados (
  chave        text primary key,          -- md5 do e-mail ou do celular (não guarda o dado em si)
  teste_inicio timestamptz not null,
  extra_dias   int not null default 0,
  cupom        text
);
alter table public.testes_usados enable row level security;   -- sem políticas: só as funções mexem

create or replace function public.perfis_conferir() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u record;
begin
  select email into new.email from auth.users where id = new.id;
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('bizu.servidor', true), '') <> '1' then
      new.teste_inicio := old.teste_inicio; new.extra_dias := old.extra_dias;
      new.suspenso := old.suspenso; new.cupom := old.cupom;
    end if;
    if new.telefone is not distinct from old.telefone then return new; end if;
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
end $$;

drop trigger if exists perfis_conferir on public.perfis;
create trigger perfis_conferir before insert or update on public.perfis
  for each row execute function public.perfis_conferir();

-- Apagar a conta: os dados vão embora, mas fica a marca (md5) de que o teste já foi usado.
create or replace function public.apagar_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
declare
  p record;
begin
  select * into p from public.perfis where id = auth.uid();
  if found then
    insert into public.testes_usados (chave, teste_inicio, extra_dias, cupom)
    select k, p.teste_inicio, p.extra_dias, p.cupom
      from unnest(array[md5('e:' || lower(coalesce(p.email, ''))), md5('t:' || coalesce(p.telefone, ''))]) k
    on conflict (chave) do update set teste_inicio = least(testes_usados.teste_inicio, excluded.teste_inicio),
      extra_dias = greatest(testes_usados.extra_dias, excluded.extra_dias), cupom = coalesce(testes_usados.cupom, excluded.cupom);
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.apagar_minha_conta() from public, anon;
grant execute on function public.apagar_minha_conta() to authenticated;

-- ===== Cupons (o app não sabe quais existem: só pergunta se um código vale) =====
create table if not exists public.cupons (
  codigo    text primary key check (codigo = upper(codigo) and length(codigo) between 3 and 20),
  dias      int not null check (dias between 1 and 365),   -- dias de teste grátis com o cupom (em vez de 7)
  limite    int not null default 100 check (limite > 0),
  usos      int not null default 0,
  ativo     boolean not null default true,
  descricao text,
  criado    timestamptz not null default now()
);
alter table public.cupons enable row level security;   -- sem políticas: só as funções mexem

-- O motorista (logado e com cadastro) usa um cupom; vale um por conta. Devolve os dias de teste.
create or replace function public.usar_cupom(p_codigo text) returns int
language plpgsql security definer set search_path = public as $$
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
end $$;
revoke all on function public.usar_cupom(text) from public, anon;
grant execute on function public.usar_cupom(text) to authenticated;

-- ===== Suporte: além do limite por e-mail, um limite geral para pedidos sem login =====
create or replace function public.abrir_suporte(
  p_email text, p_assunto text, p_mensagem text, p_nome text default null, p_telefone text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  p text;
begin
  if p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'e-mail inválido'; end if;
  if length(coalesce(p_mensagem, '')) not between 10 and 2000 then raise exception 'mensagem muito curta ou longa'; end if;
  if (select count(*) from public.suporte where email = lower(p_email) and criado > now() - interval '1 hour') >= 5 then
    raise exception 'muitos pedidos seguidos, tente mais tarde';
  end if;
  if auth.uid() is null and (select count(*) from public.suporte where usuario is null and criado > now() - interval '1 hour') >= 60 then
    raise exception 'muitos pedidos agora, tente mais tarde';
  end if;
  p := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
  insert into public.suporte (protocolo, email, assunto, mensagem, nome, telefone, usuario)
  values (p, lower(p_email), coalesce(nullif(p_assunto, ''), 'outro'), p_mensagem,
          left(p_nome, 120), left(p_telefone, 30), auth.uid());
  return p;
end $$;
revoke all on function public.abrir_suporte(text, text, text, text, text) from public;
grant execute on function public.abrir_suporte(text, text, text, text, text) to anon, authenticated;

-- ===== Funções do painel admin (todas conferem eh_admin) =====
create or replace function public.admin_checar() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Só para admin.' using errcode = '42501'; end if;
end $$;
revoke all on function public.admin_checar() from public, anon;

create or replace function public.admin_usuarios()
returns table (id uuid, email text, nome text, telefone text, criado timestamptz, teste_inicio timestamptz,
               extra_dias int, suspenso boolean, cupom text, ultimo_acesso timestamptz, cadastro_completo boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query
    select u.id, u.email::text, p.nome, p.telefone, u.created_at, coalesce(p.teste_inicio, u.created_at),
           coalesce(p.extra_dias, 0), coalesce(p.suspenso, false), p.cupom, u.last_sign_in_at,
           (p.nome is not null and p.telefone is not null)
      from auth.users u left join public.perfis p on p.id = u.id
     order by u.created_at desc;
end $$;

create or replace function public.admin_estender(p_id uuid, p_dias int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  if p_dias not between -365 and 365 then raise exception 'Dias fora do limite.'; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set extra_dias = greatest(extra_dias + p_dias, -7) where id = p_id;
  if not found then raise exception 'Essa pessoa ainda não completou o cadastro.'; end if;
end $$;

create or replace function public.admin_suspender(p_id uuid, p_suspenso boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set suspenso = p_suspenso where id = p_id;
  if not found then raise exception 'Essa pessoa ainda não completou o cadastro.'; end if;
end $$;

create or replace function public.admin_suporte(p_todos boolean default false)
returns setof public.suporte
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query select * from public.suporte s where p_todos or s.status = 'aberto' order by s.criado desc limit 500;
end $$;

create or replace function public.admin_resolver_suporte(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.suporte set status = 'resolvido' where id = p_id;
end $$;

create or replace function public.admin_cupons() returns setof public.cupons
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query select * from public.cupons c order by c.criado desc;
end $$;

create or replace function public.admin_salvar_cupom(p_codigo text, p_dias int, p_limite int, p_descricao text, p_ativo boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  insert into public.cupons (codigo, dias, limite, descricao, ativo)
  values (upper(trim(p_codigo)), p_dias, p_limite, nullif(trim(p_descricao), ''), p_ativo)
  on conflict (codigo) do update set dias = excluded.dias, limite = excluded.limite,
    descricao = excluded.descricao, ativo = excluded.ativo;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_usuarios()', 'admin_estender(uuid, int)', 'admin_suspender(uuid, boolean)',
    'admin_suporte(boolean)', 'admin_resolver_suporte(bigint)', 'admin_cupons()',
    'admin_salvar_cupom(text, int, int, text, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- O cupom de lançamento que antes ficava escrito no app
insert into public.cupons (codigo, dias, limite, descricao) values ('BIZU30', 30, 100, '30 dias de teste, em vez de 7')
on conflict (codigo) do nothing;

-- =====================================================================
-- v3 (02/12/2026): assinatura por Pix direto na conta (sem gateway) + aviso no painel admin
-- O motorista gera o pedido no site (bizu.site/assinar), paga o QR Code e o admin confirma no painel.
-- =====================================================================

-- Até quando o Pix pago libera o app (só o servidor grava)
alter table public.perfis add column if not exists pago_ate timestamptz;

-- A chave Pix fica aqui, fora do código (o repositório é público). Trocar: update public.config_pix set chave = '...';
create table if not exists public.config_pix (
  id     int primary key default 1 check (id = 1),
  chave  text not null,
  nome   text not null,        -- até 25 letras, sem acento (padrão do Pix)
  cidade text not null         -- até 15 letras, sem acento
);
alter table public.config_pix enable row level security;   -- sem políticas: só as funções leem

create table if not exists public.pix_pedidos (
  id            bigint generated always as identity primary key,
  codigo        text unique not null,                    -- vai no Pix (identificador) e aparece no extrato
  usuario       uuid not null references auth.users (id) on delete cascade,
  plano         text not null check (plano in ('mensal', 'anual')),
  valor         numeric(10, 2) not null,
  status        text not null default 'pendente' check (status in ('pendente', 'confirmado', 'cancelado')),
  criado        timestamptz not null default now(),
  confirmado_em timestamptz
);
alter table public.pix_pedidos enable row level security;
drop policy if exists "ver os próprios pedidos" on public.pix_pedidos;
create policy "ver os próprios pedidos" on public.pix_pedidos for select to authenticated using (usuario = auth.uid());

-- Celulares do admin que recebem o aviso (notificação do painel)
create table if not exists public.push_admin (
  endpoint  text primary key,
  admin     uuid not null references auth.users (id) on delete cascade,
  inscricao jsonb not null,
  criado    timestamptz not null default now()
);
alter table public.push_admin enable row level security;   -- sem políticas: só as funções mexem

-- A proteção do perfil passa a travar também o pago_ate
create or replace function public.perfis_conferir() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u record;
begin
  select email into new.email from auth.users where id = new.id;
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('bizu.servidor', true), '') <> '1' then
      new.teste_inicio := old.teste_inicio; new.extra_dias := old.extra_dias;
      new.suspenso := old.suspenso; new.cupom := old.cupom; new.pago_ate := old.pago_ate;
    end if;
    if new.telefone is not distinct from old.telefone then return new; end if;
  else
    new.pago_ate := null;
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
end $$;

-- Avisa o celular do admin (Edge Function avisar-admin). O segredo fica no Vault do Supabase.
create or replace function public.avisar_admin(p_titulo text, p_corpo text, p_url text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  segredo text;
begin
  select decrypted_secret into segredo from vault.decrypted_secrets where name = 'aviso_admin' limit 1;
  if segredo is null then return; end if;
  perform net.http_post(
    url := 'https://qetlpvcwwfqggprvrizb.supabase.co/functions/v1/avisar-admin',
    headers := jsonb_build_object('content-type', 'application/json', 'x-bizu-segredo', segredo),
    body := jsonb_build_object('titulo', p_titulo, 'corpo', p_corpo, 'url', p_url)
  );
exception when others then null;   -- o aviso nunca impede o pedido
end $$;
revoke all on function public.avisar_admin(text, text, text) from public, anon, authenticated;

-- O motorista pede um Pix. Devolve o código e os dados para montar o QR Code.
create or replace function public.criar_pedido_pix(p_plano text) returns json
language plpgsql security definer set search_path = public as $$
declare
  p record; c record; ped record; v numeric(10, 2);
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into p from public.perfis where id = auth.uid();
  if not found or p.nome is null or p.telefone is null then raise exception 'Complete seu cadastro no app primeiro.'; end if;
  if p.suspenso then raise exception 'Sua conta está suspensa. Fale com o suporte.'; end if;
  if p_plano not in ('mensal', 'anual') then raise exception 'Plano inválido.'; end if;
  select * into c from public.config_pix where id = 1;
  if not found then raise exception 'O Pix ainda não está disponível.'; end if;
  v := case p_plano when 'anual' then 118.80 else 10.90 end;
  -- Mesmo plano pedido nas últimas 24 h e ainda pendente: reaproveita (não avisa de novo)
  select * into ped from public.pix_pedidos
   where usuario = p.id and plano = p_plano and status = 'pendente' and criado > now() - interval '24 hours'
   order by criado desc limit 1;
  if not found then
    if (select count(*) from public.pix_pedidos where usuario = p.id and criado > now() - interval '24 hours') >= 5 then
      raise exception 'Muitos pedidos hoje. Use o último QR Code ou fale com o suporte.';
    end if;
    insert into public.pix_pedidos (codigo, usuario, plano, valor)
    values ('BZ' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)), p.id, p_plano, v)
    returning * into ped;
    perform public.avisar_admin(
      'Novo Pix: ' || coalesce(split_part(p.nome, ' ', 1), 'motorista') || ' · ' || p_plano,
      'R$ ' || replace(to_char(v, 'FM9990.00'), '.', ',') || ' · código ' || ped.codigo || ' · confira o extrato e confirme',
      'https://admin.bizu.site/#pix');
  end if;
  return json_build_object('codigo', ped.codigo, 'plano', ped.plano, 'valor', ped.valor,
    'chave', c.chave, 'nome', c.nome, 'cidade', c.cidade, 'pagoAte', p.pago_ate);
end $$;
revoke all on function public.criar_pedido_pix(text) from public, anon;
grant execute on function public.criar_pedido_pix(text) to authenticated;

-- ===== Painel admin =====
create or replace function public.admin_pix(p_todos boolean default false)
returns table (id bigint, codigo text, plano text, valor numeric, status text, criado timestamptz, confirmado_em timestamptz,
               usuario uuid, nome text, email text, telefone text, pago_ate timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query
    select x.id, x.codigo, x.plano, x.valor, x.status, x.criado, x.confirmado_em, x.usuario, p.nome, u.email::text, p.telefone, p.pago_ate
      from public.pix_pedidos x join auth.users u on u.id = x.usuario left join public.perfis p on p.id = x.usuario
     where p_todos or x.status = 'pendente'
     order by x.criado desc limit 300;
end $$;

-- Confirma: libera 30 dias (mensal) ou 365 (anual) a partir de hoje, ou somados ao que ainda falta
create or replace function public.admin_confirmar_pix(p_id bigint) returns timestamptz
language plpgsql security definer set search_path = public as $$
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
                                      + case x.plano when 'anual' then interval '365 days' else interval '30 days' end
   where id = x.usuario returning pago_ate into ate;
  return ate;
end $$;

create or replace function public.admin_cancelar_pix(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.pix_pedidos set status = 'cancelado' where id = p_id and status = 'pendente';
end $$;

create or replace function public.admin_salvar_push(p_inscricao jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  if coalesce(p_inscricao ->> 'endpoint', '') !~ '^https://' then raise exception 'Inscrição inválida.'; end if;
  insert into public.push_admin (endpoint, admin, inscricao) values (p_inscricao ->> 'endpoint', auth.uid(), p_inscricao)
  on conflict (endpoint) do update set admin = excluded.admin, inscricao = excluded.inscricao;
end $$;

-- Teste do botão "Ativar notificações"
create or replace function public.admin_testar_aviso() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  perform public.avisar_admin('Bizu admin', 'Notificações ligadas. Os novos Pix vão aparecer aqui.', 'https://admin.bizu.site/#pix');
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_pix(boolean)', 'admin_confirmar_pix(bigint)', 'admin_cancelar_pix(bigint)',
    'admin_salvar_push(jsonb)', 'admin_testar_aviso()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- admin_usuarios passa a mostrar até quando o Pix pago libera o app
drop function if exists public.admin_usuarios();
create or replace function public.admin_usuarios()
returns table (id uuid, email text, nome text, telefone text, criado timestamptz, teste_inicio timestamptz,
               extra_dias int, suspenso boolean, cupom text, ultimo_acesso timestamptz, cadastro_completo boolean, pago_ate timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query
    select u.id, u.email::text, p.nome, p.telefone, u.created_at, coalesce(p.teste_inicio, u.created_at),
           coalesce(p.extra_dias, 0), coalesce(p.suspenso, false), p.cupom, u.last_sign_in_at,
           (p.nome is not null and p.telefone is not null), p.pago_ate
      from auth.users u left join public.perfis p on p.id = u.id
     order by u.created_at desc;
end $$;
revoke all on function public.admin_usuarios() from public, anon;
grant execute on function public.admin_usuarios() to authenticated;

-- Apagar a conta também apaga os pedidos de suporte da pessoa (página bizu.site/apagar-conta)
create or replace function public.apagar_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
declare
  p record;
begin
  select * into p from public.perfis where id = auth.uid();
  if found then
    insert into public.testes_usados (chave, teste_inicio, extra_dias, cupom)
    select k, p.teste_inicio, p.extra_dias, p.cupom
      from unnest(array[md5('e:' || lower(coalesce(p.email, ''))), md5('t:' || coalesce(p.telefone, ''))]) k
    on conflict (chave) do update set teste_inicio = least(testes_usados.teste_inicio, excluded.teste_inicio),
      extra_dias = greatest(testes_usados.extra_dias, excluded.extra_dias), cupom = coalesce(testes_usados.cupom, excluded.cupom);
    delete from public.suporte where usuario = auth.uid() or email = lower(p.email);
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.apagar_minha_conta() from public, anon;
grant execute on function public.apagar_minha_conta() to authenticated;

-- ===== Motoristas online (mapa do painel admin) =====
-- O app manda só a CIDADE e o BAIRRO do embarque da oferta que acabou de ler (o motorista está perto dele).
-- Sem GPS, sem endereço completo, sem corridas. O admin só vê a CONTAGEM por região, nunca quem é.
-- O serviço do Android roda horas sem abrir a tela do app (o login de 1 hora venceria), por isso usa uma
-- chave própria: o app pede ao entrar (logado) e guarda; o servidor só guarda o hash dela.
create table if not exists public.presenca (
  usuario    uuid primary key references auth.users (id) on delete cascade,
  chave_hash text unique not null,
  cidade     text,
  bairro     text,
  app        text,
  visto      timestamptz
);
alter table public.presenca enable row level security;   -- sem políticas: só as funções mexem

create or replace function public.presenca_chave() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'login'; end if;
  k := encode(gen_random_bytes(24), 'hex');
  insert into presenca (usuario, chave_hash) values (auth.uid(), encode(digest(k, 'sha256'), 'hex'))
  on conflict (usuario) do update set chave_hash = excluded.chave_hash;
  return k;
end $$;
revoke all on function public.presenca_chave() from public, anon;
grant execute on function public.presenca_chave() to authenticated;

create or replace function public.presenca_ping(p_chave text, p_cidade text, p_bairro text, p_app text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_chave is null or length(p_chave) <> 48 then return false; end if;
  update presenca set cidade = nullif(left(trim(p_cidade), 60), ''), bairro = nullif(left(trim(p_bairro), 60), ''),
         app = case when p_app in ('uber', '99') then p_app end, visto = now()
   where chave_hash = encode(digest(p_chave, 'sha256'), 'hex');
  return found;
end $$;
revoke all on function public.presenca_ping(text, text, text, text) from public;
grant execute on function public.presenca_ping(text, text, text, text) to anon, authenticated;

-- Admin: quantos online (vistos nos últimos p_minutos) por cidade e bairro. Só a contagem.
create or replace function public.admin_presenca(p_minutos int default 15)
returns table (cidade text, bairro text, uber int, noventa_e_nove int, total int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_admin() then raise exception 'sem permissão'; end if;
  return query
    select p.cidade, p.bairro,
           count(*) filter (where p.app = 'uber')::int, count(*) filter (where p.app = '99')::int, count(*)::int
      from presenca p
     where p.visto > now() - make_interval(mins => greatest(1, least(p_minutos, 1440))) and p.cidade is not null
     group by p.cidade, p.bairro;
end $$;
revoke all on function public.admin_presenca(int) from public, anon;
grant execute on function public.admin_presenca(int) to authenticated;

-- ===== Fase de testes (teste fechado do Google Play): teste grátis maior para quem entra agora =====
-- teste_extra = dias somados aos 7 de todo cadastro novo. 23 = 30 dias. Ao lançar: update config_app set teste_extra = 0;
create table if not exists public.config_app (
  id          int primary key default 1 check (id = 1),
  teste_extra int not null default 0 check (teste_extra between 0 and 365)
);
alter table public.config_app enable row level security;   -- sem políticas: só as funções leem
insert into public.config_app (id, teste_extra) values (1, 23) on conflict (id) do update set teste_extra = 23;

create or replace function public.perfis_conferir() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u record;
begin
  select email into new.email from auth.users where id = new.id;
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('bizu.servidor', true), '') <> '1' then
      new.teste_inicio := old.teste_inicio; new.extra_dias := old.extra_dias;
      new.suspenso := old.suspenso; new.cupom := old.cupom; new.pago_ate := old.pago_ate;
    end if;
    if new.telefone is not distinct from old.telefone then return new; end if;
  else
    new.pago_ate := null;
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
end $$;

-- ===== Configurações do admin, indicações pagas em dinheiro e ajustes salvos na conta =====
-- Dias grátis de conta nova = 7 + teste_extra (o admin muda no painel: 60 no teste fechado, 30 no lançamento, depois 7).
-- Indicação: quem indica recebe indicacao_valor em dinheiro (Pix, pago pelo admin) quando o indicado faz o 1º pagamento.
alter table public.config_app add column if not exists indicacao_valor numeric(10, 2) not null default 10
  check (indicacao_valor between 0 and 1000);
alter table public.config_app add column if not exists indicacao_ativa boolean not null default true;
update public.config_app set teste_extra = 53 where id = 1;   -- 60 dias no teste fechado

alter table public.perfis add column if not exists codigo text unique;          -- código de indicação da pessoa
alter table public.perfis add column if not exists indicado_por uuid references auth.users (id) on delete set null;
alter table public.perfis add column if not exists pix_indicacao text;          -- onde a pessoa quer receber as indicações
alter table public.perfis add column if not exists config jsonb;                -- ajustes do app (carro, metas, cartão...)
alter table public.perfis add column if not exists config_em timestamptz;

-- Código curto e fácil de ditar: 6 letras/números sem 0/O/1/I/L
create or replace function public.gerar_codigo() returns text
language plpgsql volatile set search_path = public as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.perfis where codigo = c);
  end loop;
  return c;
end $$;
revoke all on function public.gerar_codigo() from public, anon, authenticated;

create table if not exists public.indicacoes (
  id          bigint generated always as identity primary key,
  indicador   uuid not null references auth.users (id) on delete cascade,
  indicado    uuid unique references auth.users (id) on delete set null,
  nome        text,                                          -- primeiro nome do indicado (fica se ele apagar a conta)
  status      text not null default 'cadastrou' check (status in ('cadastrou', 'a_pagar', 'pago', 'cancelada')),
  valor       numeric(10, 2),
  criado      timestamptz not null default now(),
  liberado_em timestamptz,
  pago_em     timestamptz
);
alter table public.indicacoes enable row level security;   -- sem políticas: só as funções mexem

create or replace function public.perfis_conferir() returns trigger
language plpgsql security definer set search_path = public as $$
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
end $$;

do $$ begin
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set codigo = public.gerar_codigo() where codigo is null;
  update public.perfis set extra_dias = greatest(extra_dias, 53) where pago_ate is null;   -- testadores: 60 dias
end $$;

-- Público (site e app): quantos dias grátis e quanto vale a indicação
create or replace function public.config_publica() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('dias_teste', 7 + teste_extra, 'indicacao_valor', indicacao_valor, 'indicacao_ativa', indicacao_ativa)
    from public.config_app where id = 1;
$$;
revoke all on function public.config_publica() from public;
grant execute on function public.config_publica() to anon, authenticated;

-- Quem acabou de criar a conta digita o código de quem indicou (até 3 dias depois, uma vez só, antes de pagar)
create or replace function public.usar_indicacao(p_codigo text) returns text
language plpgsql security definer set search_path = public as $$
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
end $$;
revoke all on function public.usar_indicacao(text) from public, anon;
grant execute on function public.usar_indicacao(text) to authenticated;

-- Tela "Indique e ganhe" do app
create or replace function public.minhas_indicacoes() returns json
language plpgsql stable security definer set search_path = public as $$
declare eu record; c record;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into eu from public.perfis where id = auth.uid();
  select * into c from public.config_app where id = 1;
  return json_build_object(
    'codigo', eu.codigo, 'pix', eu.pix_indicacao, 'valor', c.indicacao_valor, 'ativa', c.indicacao_ativa,
    'indicado_por', (select split_part(coalesce(p.nome, ''), ' ', 1) from public.perfis p where p.id = eu.indicado_por),
    'lista', coalesce((select json_agg(json_build_object('nome', i.nome, 'status', i.status, 'valor', i.valor, 'criado', i.criado,
                                                        'pago_em', i.pago_em) order by i.criado desc)
                         from public.indicacoes i where i.indicador = auth.uid()), '[]'::json));
end $$;
revoke all on function public.minhas_indicacoes() from public, anon;
grant execute on function public.minhas_indicacoes() to authenticated;

create or replace function public.salvar_pix_indicacao(p_pix text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set pix_indicacao = nullif(left(trim(p_pix), 120), '') where id = auth.uid();
end $$;
revoke all on function public.salvar_pix_indicacao(text) from public, anon;
grant execute on function public.salvar_pix_indicacao(text) to authenticated;

-- Ajustes do app guardados na conta (para voltar ao trocar de celular)
create or replace function public.salvar_config(p_config jsonb) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz := now();
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  if jsonb_typeof(p_config) <> 'object' or length(p_config::text) > 30000 then raise exception 'Ajustes inválidos.'; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set config = p_config, config_em = t where id = auth.uid();
  return t;
end $$;
revoke all on function public.salvar_config(jsonb) from public, anon;
grant execute on function public.salvar_config(jsonb) to authenticated;

-- Primeiro pagamento do indicado: a indicação fica "a pagar" e o admin recebe o aviso
create or replace function public.liberar_indicacao(p_indicado uuid) returns void
language plpgsql security definer set search_path = public as $$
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
end $$;
revoke all on function public.liberar_indicacao(uuid) from public, anon, authenticated;

create or replace function public.admin_confirmar_pix(p_id bigint) returns timestamptz
language plpgsql security definer set search_path = public as $$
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
                                      + case x.plano when 'anual' then interval '365 days' else interval '30 days' end
   where id = x.usuario returning pago_ate into ate;
  perform public.liberar_indicacao(x.usuario);
  return ate;
end $$;

-- Admin: configurações
create or replace function public.admin_config() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return (select json_build_object('dias_teste', 7 + teste_extra, 'indicacao_valor', indicacao_valor, 'indicacao_ativa', indicacao_ativa)
            from public.config_app where id = 1);
end $$;

create or replace function public.admin_salvar_config(p_dias_teste int, p_indicacao_valor numeric, p_indicacao_ativa boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  if p_dias_teste < 7 or p_dias_teste > 372 then raise exception 'Dias grátis: de 7 a 372.'; end if;
  if p_indicacao_valor < 0 or p_indicacao_valor > 1000 then raise exception 'Valor da indicação: de R$ 0 a R$ 1.000.'; end if;
  update public.config_app set teste_extra = p_dias_teste - 7, indicacao_valor = round(p_indicacao_valor, 2),
         indicacao_ativa = p_indicacao_ativa where id = 1;
end $$;

-- Admin: indicações
create or replace function public.admin_indicacoes(p_todos boolean default false)
returns table (id bigint, status text, valor numeric, criado timestamptz, liberado_em timestamptz, pago_em timestamptz,
               indicador uuid, indicador_nome text, indicador_telefone text, indicador_pix text, indicado_nome text, indicado_email text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query
    select i.id, i.status, i.valor, i.criado, i.liberado_em, i.pago_em, i.indicador, p.nome, p.telefone, p.pix_indicacao,
           coalesce(q.nome, i.nome), u.email::text
      from public.indicacoes i
      left join public.perfis p on p.id = i.indicador
      left join public.perfis q on q.id = i.indicado
      left join auth.users u on u.id = i.indicado
     where p_todos or i.status = 'a_pagar'
     order by (i.status = 'a_pagar') desc, coalesce(i.liberado_em, i.criado) desc limit 500;
end $$;

create or replace function public.admin_pagar_indicacao(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.indicacoes set status = 'pago', pago_em = now() where id = p_id and status = 'a_pagar';
  if not found then raise exception 'Essa indicação não está a pagar.'; end if;
end $$;

create or replace function public.admin_cancelar_indicacao(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.indicacoes set status = 'cancelada' where id = p_id and status in ('cadastrou', 'a_pagar');
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_config()', 'admin_salvar_config(int, numeric, boolean)', 'admin_indicacoes(boolean)',
    'admin_pagar_indicacao(bigint)', 'admin_cancelar_indicacao(bigint)', 'admin_confirmar_pix(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== Avisos para os clientes: o admin escreve no painel e o Bizu entrega como notificação no app e/ou por e-mail =====
-- O app pergunta de tempos em tempos (comunicados_novos) e mostra a notificação; o e-mail sai pela Edge Function enviar-comunicado.
create table if not exists public.comunicados (
  id        bigint generated always as identity primary key,
  titulo    text not null check (char_length(titulo) between 1 and 80),
  corpo     text not null check (char_length(corpo) between 1 and 600),
  url       text check (url is null or url ~ '^https://'),
  publico   text not null default 'todos' check (publico in ('todos', 'teste', 'assinantes', 'vencidos')),
  no_app    boolean not null default true,
  por_email boolean not null default false,
  emails    int not null default 0,
  criado    timestamptz not null default now()
);
alter table public.comunicados enable row level security;   -- sem políticas: só pelas funções

create or replace function public.admin_enviar_comunicado(p_titulo text, p_corpo text, p_url text, p_publico text, p_app boolean, p_email boolean)
returns bigint language plpgsql security definer set search_path = public as $$
declare novo bigint;
begin
  perform public.admin_checar();
  insert into public.comunicados (titulo, corpo, url, publico, no_app, por_email)
  values (trim(p_titulo), trim(p_corpo), nullif(trim(coalesce(p_url, '')), ''), p_publico, p_app, p_email) returning id into novo;
  return novo;
end $$;

create or replace function public.admin_comunicados() returns setof public.comunicados
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query select * from public.comunicados order by id desc limit 100;
end $$;

create or replace function public.admin_apagar_comunicado(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  delete from public.comunicados where id = p_id;
end $$;

-- Quantos e-mails saíram (gravado pela Edge Function, que roda com a sessão do admin)
create or replace function public.admin_contar_emails(p_id bigint, p_n int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.comunicados set emails = emails + greatest(p_n, 0) where id = p_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['admin_enviar_comunicado(text, text, text, text, boolean, boolean)', 'admin_comunicados()',
    'admin_apagar_comunicado(bigint)', 'admin_contar_emails(bigint, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- O app pergunta: "tem aviso novo depois do id X para quem está em <estado>?" (teste | ativa | cancelada | falha | vencida | nenhuma).
-- Os avisos não são segredo; só os dos últimos 7 dias, no máximo 3 por vez.
create or replace function public.comunicados_novos(p_desde bigint, p_estado text)
returns table (id bigint, titulo text, corpo text, url text, criado timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.titulo, c.corpo, c.url, c.criado from public.comunicados c
   where c.no_app and c.id > coalesce(p_desde, 0) and c.criado > now() - interval '7 days'
     and (c.publico = 'todos'
       or (c.publico = 'teste' and p_estado = 'teste')
       or (c.publico = 'assinantes' and p_estado in ('ativa', 'cancelada', 'falha'))
       or (c.publico = 'vencidos' and p_estado in ('vencida', 'nenhuma')))
   order by c.id limit 3;
$$;
revoke all on function public.comunicados_novos(bigint, text) from public;
grant execute on function public.comunicados_novos(bigint, text) to anon, authenticated;

-- ===== Leitura no Android: acessibilidade ou gravação de tela (o admin escolhe; o app confere ao abrir e a cada 10 min) =====
alter table public.config_app add column if not exists leitura_android text not null default 'acessibilidade'
  check (leitura_android in ('acessibilidade', 'gravacao'));

create or replace function public.config_publica() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('dias_teste', 7 + teste_extra, 'indicacao_valor', indicacao_valor, 'indicacao_ativa', indicacao_ativa,
                           'leitura_android', leitura_android)
    from public.config_app where id = 1;
$$;

create or replace function public.admin_config() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return (select json_build_object('dias_teste', 7 + teste_extra, 'indicacao_valor', indicacao_valor, 'indicacao_ativa', indicacao_ativa,
                                   'leitura_android', leitura_android)
            from public.config_app where id = 1);
end $$;

create or replace function public.admin_salvar_leitura(p_modo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  if p_modo is null or p_modo not in ('acessibilidade', 'gravacao') then raise exception 'Modo de leitura inválido.'; end if;
  update public.config_app set leitura_android = p_modo where id = 1;
end $$;
revoke all on function public.admin_salvar_leitura(text) from public, anon;
grant execute on function public.admin_salvar_leitura(text) to authenticated;

-- ===== Planos e preços: fonte única (site, Pix e painel leem daqui; os apps mostram o preço que a loja devolve) =====
-- Valores em centavos. Os preços novos só valem a partir de config_app.precos_novos_em (vazio = continua o preço antigo).
-- Quem já pagava o preço antigo pelo Pix continua nele enquanto não deixar vencer (mais 3 dias de folga).
create table if not exists public.planos (
  id               text primary key,                       -- mensal, semestral, anual (parceiro_* entra na etapa 2)
  nome             text not null,
  meses            int  not null check (meses in (1, 6, 12)),
  centavos         int  not null check (centavos > 0),     -- preço novo
  legado_centavos  int  check (legado_centavos > 0),       -- preço antigo (null = plano não existia)
  ordem            int  not null default 0,
  destaque         boolean not null default false,
  ativo            boolean not null default true
);
alter table public.planos enable row level security;      -- sem políticas: só as funções leem
insert into public.planos (id, nome, meses, centavos, legado_centavos, ordem, destaque) values
  ('mensal',    'Mensal',    1,  1990,  1090, 1, false),
  ('semestral', 'Semestral', 6,  7990,  null, 2, false),
  ('anual',     'Anual',     12, 12990, 11880, 3, true)
on conflict (id) do nothing;
alter table public.config_app add column if not exists precos_novos_em timestamptz;

-- Preço de um plano para a pessoa (centavos); null = plano não disponível para ela agora.
create or replace function public.preco_plano(p_plano text, p_usuario uuid) returns int
language plpgsql stable security definer set search_path = public as $$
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
end $$;
revoke all on function public.preco_plano(text, uuid) from public, anon, authenticated;

-- Para o site: os planos com o preço que a pessoa pagaria hoje (sem login: o preço de quem chega agora).
create or replace function public.planos_publicos() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'nome', nome, 'meses', meses, 'destaque', destaque,
           'centavos', public.preco_plano(id, auth.uid()), 'mensalCentavos', mensal_centavos) order by ordem), '[]'::json)
    from (select pl.*, public.preco_plano('mensal', auth.uid()) as mensal_centavos from public.planos pl where ativo) t
   where public.preco_plano(id, auth.uid()) is not null;
$$;
revoke all on function public.planos_publicos() from public;
grant execute on function public.planos_publicos() to anon, authenticated;

alter table public.pix_pedidos drop constraint if exists pix_pedidos_plano_check;
alter table public.pix_pedidos add constraint pix_pedidos_plano_check check (plano in ('mensal', 'semestral', 'anual'));
alter table public.pix_pedidos add column if not exists centavos int;

create or replace function public.criar_pedido_pix(p_plano text) returns json
language plpgsql security definer set search_path = public as $$
declare
  p record; c record; ped record; cent int; v numeric(10, 2);
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into p from public.perfis where id = auth.uid();
  if not found or p.nome is null or p.telefone is null then raise exception 'Complete seu cadastro no app primeiro.'; end if;
  if p.suspenso then raise exception 'Sua conta está suspensa. Fale com o suporte.'; end if;
  cent := public.preco_plano(p_plano, p.id);
  if cent is null then raise exception 'Plano inválido.'; end if;
  v := cent / 100.0;
  select * into c from public.config_pix where id = 1;
  if not found then raise exception 'O Pix ainda não está disponível.'; end if;
  -- Mesmo plano e mesmo valor pedido nas últimas 24 h e ainda pendente: reaproveita (não avisa de novo)
  select * into ped from public.pix_pedidos
   where usuario = p.id and plano = p_plano and valor = v and status = 'pendente' and criado > now() - interval '24 hours'
   order by criado desc limit 1;
  if not found then
    if (select count(*) from public.pix_pedidos where usuario = p.id and criado > now() - interval '24 hours') >= 5 then
      raise exception 'Muitos pedidos hoje. Use o último QR Code ou fale com o suporte.';
    end if;
    insert into public.pix_pedidos (codigo, usuario, plano, valor, centavos)
    values ('BZ' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)), p.id, p_plano, v, cent)
    returning * into ped;
    perform public.avisar_admin(
      'Novo Pix: ' || coalesce(split_part(p.nome, ' ', 1), 'motorista') || ' · ' || p_plano,
      'R$ ' || replace(to_char(v, 'FM9990.00'), '.', ',') || ' · código ' || ped.codigo || ' · confira o extrato e confirme',
      'https://admin.bizu.site/#pix');
  end if;
  return json_build_object('codigo', ped.codigo, 'plano', ped.plano, 'valor', ped.valor,
    'chave', c.chave, 'nome', c.nome, 'cidade', c.cidade, 'pagoAte', p.pago_ate);
end $$;
revoke all on function public.criar_pedido_pix(text) from public, anon;
grant execute on function public.criar_pedido_pix(text) to authenticated;

-- Confirma: libera 30 dias (mensal), 183 (semestral) ou 365 (anual), somados ao que ainda falta
create or replace function public.admin_confirmar_pix(p_id bigint) returns timestamptz
language plpgsql security definer set search_path = public as $$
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
end $$;

-- Painel: ver e trocar os preços e a data da virada
create or replace function public.admin_planos() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return json_build_object('virada', (select precos_novos_em from public.config_app where id = 1),
    'planos', (select coalesce(json_agg(row_to_json(pl) order by ordem), '[]'::json) from public.planos pl));
end $$;
create or replace function public.admin_salvar_virada(p_quando timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.config_app set precos_novos_em = p_quando where id = 1;
end $$;
revoke all on function public.admin_planos() from public, anon;
revoke all on function public.admin_salvar_virada(timestamptz) from public, anon;
grant execute on function public.admin_planos() to authenticated;
grant execute on function public.admin_salvar_virada(timestamptz) to authenticated;

-- =====================================================================
-- Parceiros (23/12/2026): cupom e link do parceiro, atribuição, comissão, repasses e auditoria
-- Regras (decididas com o dono do Bizu; ver docs/parceiros.md):
--  * Venda de parceiro é só pelo site (Pix). Nas lojas ficam só os preços públicos.
--  * O cupom do parceiro dá o teste dele (padrão 30 dias) e o preço exclusivo dele (mensal/anual) no Pix.
--  * Um cupom por conta. Cupom de parceiro vence a indicação (Indique e ganhe): os dois nunca pagam pela mesma pessoa.
--  * Quem cancela (deixa vencer mais de 3 dias) perde o vínculo; se voltar sozinho, não é do parceiro (configurável).
--  * Comissão = % do líquido (bruto − taxa) de cada Pix confirmado; pendente por N dias (padrão 30), depois liberada.
--  * Repasse mensal só a partir do mínimo (padrão R$ 50); abaixo disso acumula. Tudo em centavos;
--    arredondamento: meio centavo para cima (round() do Postgres em numeric).
-- =====================================================================

create table if not exists public.parceiros (
  id               bigint generated always as identity primary key,
  nome             text not null check (char_length(nome) between 2 and 60),
  slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40),
  logo_url         text check (logo_url is null or logo_url ~ '^https://'),
  logo_autorizado  boolean not null default false,         -- só mostra nome/logo em público depois da autorização do parceiro
  contato_nome     text,
  contato_email    text,                                   -- e-mail do login do parceiro (área do parceiro)
  contato_telefone text,
  pix              text,                                   -- chave Pix para o repasse
  status           text not null default 'ativo' check (status in ('ativo', 'pausado')),
  comissao_pct     numeric(5, 2) not null default 30 check (comissao_pct between 0 and 90),
  dias_teste       int not null default 30 check (dias_teste between 7 and 90),
  mensal_centavos  int not null default 1490 check (mensal_centavos > 0),
  anual_centavos   int not null default 10990 check (anual_centavos > 0),
  cupom_padrao     text,                                   -- cupom que o link/QR aplica sozinho
  inicio           date,
  fim              date,
  obs              text,
  usuario          uuid unique references auth.users (id) on delete set null,
  termos_versao    text,
  termos_aceitos_em timestamptz,
  criado           timestamptz not null default now()
);
alter table public.parceiros enable row level security;   -- sem políticas: só as funções

alter table public.cupons add column if not exists parceiro_id bigint references public.parceiros (id) on delete set null;
alter table public.cupons add column if not exists tipo text not null default 'teste';
alter table public.cupons drop constraint if exists cupons_tipo_check;
alter table public.cupons add constraint cupons_tipo_check check (tipo in ('teste', 'preco', 'ambos'));
alter table public.cupons add column if not exists valido_ate timestamptz;
alter table public.cupons add column if not exists planos text[] not null default array['mensal', 'anual'];

alter table public.perfis add column if not exists parceiro_id bigint references public.parceiros (id) on delete set null;
alter table public.perfis add column if not exists ativado_em timestamptz;   -- 1ª oferta lida (permissão dada e funcionando)

-- Histórico de atribuição (fica mesmo se a pessoa perder o vínculo: é a base dos números do parceiro)
create table if not exists public.atribuicoes (
  id          bigint generated always as identity primary key,
  usuario     uuid not null unique references auth.users (id) on delete cascade,
  parceiro_id bigint not null references public.parceiros (id) on delete cascade,
  cupom       text,
  origem      text not null check (origem in ('cupom', 'link', 'qr', 'referrer')),
  criado      timestamptz not null default now(),
  perdido_em  timestamptz
);
alter table public.atribuicoes enable row level security;

create table if not exists public.parceiro_cliques (
  id          bigint generated always as identity primary key,
  parceiro_id bigint not null references public.parceiros (id) on delete cascade,
  origem      text not null check (origem in ('link', 'qr')),
  chave       text not null,                               -- md5(quem + parceiro + hora): não guarda o IP
  criado      timestamptz not null default now()
);
alter table public.parceiro_cliques enable row level security;
create index if not exists parceiro_cliques_p on public.parceiro_cliques (parceiro_id, criado);

create table if not exists public.repasses (
  id             bigint generated always as identity primary key,
  parceiro_id    bigint not null references public.parceiros (id) on delete cascade,
  referencia     text not null,                            -- mês do fechamento, ex.: 2027-01
  valor_centavos int not null,
  status         text not null default 'aguardando' check (status in ('aguardando', 'aprovado', 'pago', 'cancelado')),
  criado         timestamptz not null default now(),
  aprovado_em    timestamptz,
  pago_em        timestamptz,
  comprovante    text,
  obs            text
);
alter table public.repasses enable row level security;

create table if not exists public.comissoes (
  id                bigint generated always as identity primary key,
  parceiro_id       bigint not null references public.parceiros (id) on delete cascade,
  usuario           uuid references auth.users (id) on delete set null,
  pedido_id         bigint references public.pix_pedidos (id) on delete set null,
  tipo              text not null default 'venda' check (tipo in ('venda', 'estorno')),
  plano             text,
  bruto_centavos    int not null,
  taxa_centavos     int not null default 0,
  liquido_centavos  int not null,
  pct               numeric(5, 2) not null,
  comissao_centavos int not null,
  status            text not null default 'pendente' check (status in ('pendente', 'liberada', 'paga', 'estornada')),
  libera_em         timestamptz not null,
  repasse_id        bigint references public.repasses (id) on delete set null,
  criado            timestamptz not null default now()
);
alter table public.comissoes enable row level security;
create unique index if not exists comissoes_venda_pedido on public.comissoes (pedido_id) where tipo = 'venda';

create table if not exists public.auditoria (
  id     bigint generated always as identity primary key,
  quem   uuid,
  papel  text not null,
  acao   text not null,
  alvo   text,
  dados  jsonb,
  criado timestamptz not null default now()
);
alter table public.auditoria enable row level security;

create table if not exists public.tentativas (
  chave  text not null,
  tipo   text not null,
  criado timestamptz not null default now()
);
alter table public.tentativas enable row level security;
create index if not exists tentativas_k on public.tentativas (tipo, chave, criado);

create table if not exists public.pedidos_parceria (
  id       bigint generated always as identity primary key,
  nome     text not null,
  contato  text not null,
  canal    text,
  mensagem text,
  status   text not null default 'novo' check (status in ('novo', 'respondido', 'arquivado')),
  criado   timestamptz not null default now()
);
alter table public.pedidos_parceria enable row level security;

alter table public.config_app add column if not exists repasse_minimo_centavos int not null default 5000 check (repasse_minimo_centavos >= 0);
alter table public.config_app add column if not exists comissao_janela_dias int not null default 30 check (comissao_janela_dias between 0 and 120);
alter table public.config_app add column if not exists taxa_pix_pct numeric(5, 2) not null default 0 check (taxa_pix_pct between 0 and 20);
alter table public.config_app add column if not exists parceiro_volta text not null default 'perde' check (parceiro_volta in ('perde', 'mantem'));
alter table public.config_app add column if not exists termos_parceiro_versao text not null default '2026-12-23';

alter table public.pix_pedidos drop constraint if exists pix_pedidos_status_check;
alter table public.pix_pedidos add constraint pix_pedidos_status_check check (status in ('pendente', 'confirmado', 'cancelado', 'estornado'));

-- Perfil: as colunas de parceiro e ativação também são só do servidor
create or replace function public.perfis_conferir() returns trigger
language plpgsql security definer set search_path = public as $$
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
      new.parceiro_id := old.parceiro_id; new.ativado_em := old.ativado_em;
    end if;
    if new.telefone is not distinct from old.telefone then return new; end if;
  else
    new.pago_ate := null; new.indicado_por := null; new.pix_indicacao := null; new.config := null; new.config_em := null;
    new.parceiro_id := null; new.ativado_em := null;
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
end $$;

-- ===== Utilitários =====
create or replace function public.auditar(p_papel text, p_acao text, p_alvo text, p_dados jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.auditoria (quem, papel, acao, alvo, dados) values (auth.uid(), p_papel, p_acao, p_alvo, p_dados);
$$;
revoke all on function public.auditar(text, text, text, jsonb) from public, anon, authenticated;

-- Quem está chamando (para limitar tentativas): o usuário logado ou um md5 do IP (o IP não fica guardado)
create or replace function public.quem_chama() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid()::text, md5('ip:' || coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
    nullif(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1), ''),
    'sem-ip')));
$$;
revoke all on function public.quem_chama() from public, anon, authenticated;

-- Conta uma tentativa e barra quem passou do limite na janela (proteção contra força bruta)
create or replace function public.limitar(p_tipo text, p_max int, p_janela interval) returns void
language plpgsql security definer set search_path = public as $$
declare k text := public.quem_chama();
begin
  delete from public.tentativas where criado < now() - interval '1 day';
  if (select count(*) from public.tentativas where tipo = p_tipo and chave = k and criado > now() - p_janela) >= p_max then
    raise exception 'Muitas tentativas. Espere alguns minutos e tente de novo.';
  end if;
  insert into public.tentativas (chave, tipo) values (k, p_tipo);
end $$;
revoke all on function public.limitar(text, int, interval) from public, anon, authenticated;

-- Parceiro que vale para a pessoa agora (null = nenhum). Quem deixou a assinatura vencer perde o vínculo.
create or replace function public.parceiro_da_pessoa(p_usuario uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare p record; volta text;
begin
  select pf.parceiro_id, pf.pago_ate into p from public.perfis pf where pf.id = p_usuario;
  if not found or p.parceiro_id is null then return null; end if;
  select parceiro_volta into volta from public.config_app where id = 1;
  if volta = 'perde' and p.pago_ate is not null and p.pago_ate < now() - interval '3 days' then return null; end if;
  return p.parceiro_id;
end $$;
revoke all on function public.parceiro_da_pessoa(uuid) from public, anon, authenticated;

-- Tira o vínculo de quem cancelou (chamado antes de cobrar)
create or replace function public.conferir_vinculo(p_usuario uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.parceiro_da_pessoa(p_usuario) is null and exists (select 1 from public.perfis where id = p_usuario and parceiro_id is not null) then
    perform set_config('bizu.servidor', '1', true);
    update public.perfis set parceiro_id = null where id = p_usuario;
    update public.atribuicoes set perdido_em = now() where usuario = p_usuario and perdido_em is null;
  end if;
end $$;
revoke all on function public.conferir_vinculo(uuid) from public, anon, authenticated;

-- ===== Preço: assinante antigo > preço do parceiro (cupom com preço) > preço público =====
create or replace function public.preco_plano(p_plano text, p_usuario uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  pl record; virada timestamptz; parc record; tipo text;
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
  if p_usuario is not null and p_plano in ('mensal', 'anual') then
    select pa.* into parc from public.parceiros pa where pa.id = public.parceiro_da_pessoa(p_usuario);
    if found then
      select c.tipo into tipo from public.cupons c join public.perfis pf on pf.cupom = c.codigo where pf.id = p_usuario;
      if coalesce(tipo, 'ambos') in ('preco', 'ambos') then
        return least(pl.centavos, case p_plano when 'mensal' then parc.mensal_centavos else parc.anual_centavos end);
      end if;
    end if;
  end if;
  return pl.centavos;
end $$;
revoke all on function public.preco_plano(text, uuid) from public, anon, authenticated;

-- ===== Cupom: conferir (antes ou depois do login) e usar =====
create or replace function public.situacao_cupom(p_codigo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare c record; pa record; d int; precos json;
begin
  select * into c from public.cupons where codigo = upper(trim(coalesce(p_codigo, '')));
  if not found then return json_build_object('ok', false, 'motivo', 'invalido', 'erro', 'Cupom não encontrado. Confira as letras.'); end if;
  if not c.ativo then return json_build_object('ok', false, 'motivo', 'invalido', 'erro', 'Esse cupom não está mais valendo.'); end if;
  if c.valido_ate is not null and c.valido_ate < now() then return json_build_object('ok', false, 'motivo', 'expirado', 'erro', 'Esse cupom expirou.'); end if;
  if c.usos >= c.limite then return json_build_object('ok', false, 'motivo', 'limite', 'erro', 'Esse cupom já atingiu o limite de usos.'); end if;
  d := c.dias;
  if c.parceiro_id is not null then
    select * into pa from public.parceiros where id = c.parceiro_id;
    if pa.status <> 'ativo' or (pa.inicio is not null and pa.inicio > current_date) or (pa.fim is not null and pa.fim < current_date) then
      return json_build_object('ok', false, 'motivo', 'expirado', 'erro', 'Esse cupom de parceiro não está valendo agora.');
    end if;
    if c.tipo = 'preco' then d := 7; else d := pa.dias_teste; end if;
    if c.tipo in ('preco', 'ambos') then precos := json_build_object('mensal', pa.mensal_centavos, 'anual', pa.anual_centavos); end if;
    return json_build_object('ok', true, 'codigo', c.codigo, 'dias', d, 'tipo', c.tipo, 'precos', precos,
      'parceiro', json_build_object('nome', case when pa.logo_autorizado then pa.nome end, 'logo', case when pa.logo_autorizado then pa.logo_url end));
  end if;
  return json_build_object('ok', true, 'codigo', c.codigo, 'dias', d, 'tipo', 'teste');
end $$;
revoke all on function public.situacao_cupom(text) from public, anon, authenticated;

create or replace function public.validar_cupom(p_codigo text) returns json
language plpgsql security definer set search_path = public as $$
declare r json; p record;
begin
  perform public.limitar('cupom', 30, interval '10 minutes');
  r := public.situacao_cupom(p_codigo);
  if (r ->> 'ok')::boolean and auth.uid() is not null then
    select * into p from public.perfis where id = auth.uid();
    if found and p.cupom is not null then
      return json_build_object('ok', false, 'motivo', 'usado', 'erro', 'Sua conta já usou o cupom ' || p.cupom || '. Vale um por conta.');
    end if;
  end if;
  return r;
end $$;
revoke all on function public.validar_cupom(text) from public;
grant execute on function public.validar_cupom(text) to anon, authenticated;

drop function if exists public.usar_cupom(text);
create or replace function public.usar_cupom(p_codigo text, p_origem text default 'cupom') returns int
language plpgsql security definer set search_path = public as $$
declare
  p record; c record; r json; d int; pa record; email text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  perform public.limitar('usar_cupom', 10, interval '10 minutes');
  select * into p from public.perfis where id = auth.uid() for update;
  if not found then raise exception 'Complete seu cadastro primeiro.'; end if;
  if p.cupom is not null then raise exception 'Sua conta já usou o cupom %. Vale um por conta.', p.cupom; end if;
  r := public.situacao_cupom(p_codigo);
  if not (r ->> 'ok')::boolean then raise exception '%', r ->> 'erro'; end if;
  select * into c from public.cupons where codigo = r ->> 'codigo' for update;
  if c.usos >= c.limite then raise exception 'Esse cupom já atingiu o limite de usos.'; end if;
  d := (r ->> 'dias')::int;
  perform set_config('bizu.servidor', '1', true);
  if c.parceiro_id is not null then
    select * into pa from public.parceiros where id = c.parceiro_id;
    select u.email into email from auth.users u where u.id = auth.uid();
    if pa.usuario = auth.uid() or lower(coalesce(pa.contato_email, '-')) = lower(coalesce(email, '')) then
      raise exception 'O parceiro não pode usar o próprio cupom.';
    end if;
    if p.pago_ate is not null and p.pago_ate >= now() then raise exception 'O cupom de parceiro vale para quem ainda não assina.'; end if;
    if exists (select 1 from public.atribuicoes where usuario = p.id) then raise exception 'Sua conta já teve um parceiro.'; end if;
    -- cupom de parceiro vence a indicação: a indicação ainda não paga é cancelada
    if p.indicado_por is not null then
      update public.indicacoes set status = 'cancelada' where indicado = p.id and status = 'cadastrou';
      update public.perfis set indicado_por = null where id = p.id;
    end if;
    update public.perfis set parceiro_id = c.parceiro_id where id = p.id;
    insert into public.atribuicoes (usuario, parceiro_id, cupom, origem)
    values (p.id, c.parceiro_id, c.codigo, case when p_origem in ('cupom', 'link', 'qr', 'referrer') then p_origem else 'cupom' end);
  end if;
  update public.cupons set usos = usos + 1 where codigo = c.codigo;
  update public.perfis set cupom = c.codigo, extra_dias = greatest(extra_dias, d - 7) where id = p.id;
  return d;
end $$;
revoke all on function public.usar_cupom(text, text) from public, anon;
grant execute on function public.usar_cupom(text, text) to authenticated;

-- Indicação: quem já tem parceiro não entra no Indique e ganhe
create or replace function public.usar_indicacao(p_codigo text) returns text
language plpgsql security definer set search_path = public as $$
declare eu record; ind record;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  perform public.limitar('indicacao', 10, interval '10 minutes');
  select * into eu from public.perfis where id = auth.uid();
  if not found then raise exception 'Complete o cadastro primeiro.'; end if;
  if eu.parceiro_id is not null or exists (select 1 from public.atribuicoes where usuario = auth.uid()) then
    raise exception 'Sua conta já tem o benefício de um parceiro. Não dá para somar com indicação.'; end if;
  if eu.indicado_por is not null or exists (select 1 from public.indicacoes where indicado = auth.uid()) then
    raise exception 'Sua conta já tem uma indicação.'; end if;
  if eu.pago_ate is not null then raise exception 'A indicação vale só para contas novas.'; end if;
  if eu.teste_inicio < now() - interval '3 days' then raise exception 'O código vale só nos 3 primeiros dias da conta.'; end if;
  select * into ind from public.perfis where codigo = upper(trim(p_codigo));
  if not found then raise exception 'Código não encontrado. Confira as letras.'; end if;
  if ind.id = auth.uid() then raise exception 'Esse é o seu próprio código.'; end if;
  if ind.telefone is not null and ind.telefone = eu.telefone then raise exception 'Esse é o seu próprio código.'; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set indicado_por = ind.id where id = auth.uid();
  insert into public.indicacoes (indicador, indicado, nome) values (ind.id, auth.uid(), split_part(coalesce(eu.nome, ''), ' ', 1));
  return split_part(coalesce(ind.nome, ''), ' ', 1);
end $$;
revoke all on function public.usar_indicacao(text) from public, anon;
grant execute on function public.usar_indicacao(text) to authenticated;

create or replace function public.liberar_indicacao(p_indicado uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record; n text;
begin
  select * into c from public.config_app where id = 1;
  if not c.indicacao_ativa then return; end if;
  if exists (select 1 from public.atribuicoes where usuario = p_indicado) then   -- parceiro vence a indicação
    update public.indicacoes set status = 'cancelada' where indicado = p_indicado and status = 'cadastrou';
    return;
  end if;
  update public.indicacoes set status = 'a_pagar', valor = c.indicacao_valor, liberado_em = now()
   where indicado = p_indicado and status = 'cadastrou'
  returning (select nome from public.perfis where id = indicador) into n;
  if found then
    perform public.avisar_admin('Indicação a pagar', coalesce(n, 'Alguém') || ' tem R$ ' || replace(c.indicacao_valor::text, '.', ',')
                                || ' para receber.', 'https://admin.bizu.site/#indicacoes');
  end if;
exception when others then null;   -- o aviso nunca impede a confirmação do pagamento
end $$;
revoke all on function public.liberar_indicacao(uuid) from public, anon, authenticated;

-- ===== Conta: o app sabe se a pessoa tem benefício de parceiro e marca a ativação =====
create or replace function public.meu_parceiro() returns json
language plpgsql stable security definer set search_path = public as $$
declare pa record; c record;
begin
  if auth.uid() is null then return null; end if;
  select * into pa from public.parceiros where id = public.parceiro_da_pessoa(auth.uid());
  if not found then return null; end if;
  select cu.* into c from public.cupons cu join public.perfis p on p.cupom = cu.codigo where p.id = auth.uid();
  return json_build_object('nome', case when pa.logo_autorizado then pa.nome end, 'logo', case when pa.logo_autorizado then pa.logo_url end,
    'dias', case when coalesce(c.tipo, 'ambos') = 'preco' then 7 else pa.dias_teste end,
    'precos', case when coalesce(c.tipo, 'ambos') in ('preco', 'ambos') then json_build_object('mensal', pa.mensal_centavos, 'anual', pa.anual_centavos) end);
end $$;
revoke all on function public.meu_parceiro() from public, anon;
grant execute on function public.meu_parceiro() to authenticated;

create or replace function public.marcar_ativacao() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set ativado_em = now() where id = auth.uid() and ativado_em is null;
end $$;
revoke all on function public.marcar_ativacao() from public, anon;
grant execute on function public.marcar_ativacao() to authenticated;

-- ===== Público: página do parceiro (bizu.site/slug), clique no link/QR e pedido de parceria =====
create or replace function public.parceiro_publico(p_slug text) returns json
language plpgsql stable security definer set search_path = public as $$
declare pa record; c record;
begin
  select * into pa from public.parceiros where slug = lower(trim(coalesce(p_slug, ''))) and status = 'ativo'
     and (inicio is null or inicio <= current_date) and (fim is null or fim >= current_date);
  if not found then return null; end if;
  select * into c from public.cupons where codigo = pa.cupom_padrao and ativo and parceiro_id = pa.id
     and (valido_ate is null or valido_ate > now()) and usos < limite;
  return json_build_object('slug', pa.slug, 'nome', case when pa.logo_autorizado then pa.nome end,
    'logo', case when pa.logo_autorizado then pa.logo_url end, 'dias', pa.dias_teste,
    'precos', json_build_object('mensal', pa.mensal_centavos, 'anual', pa.anual_centavos),
    'cupom', c.codigo);
end $$;
revoke all on function public.parceiro_publico(text) from public;
grant execute on function public.parceiro_publico(text) to anon, authenticated;

create or replace function public.registrar_clique(p_slug text, p_origem text) returns void
language plpgsql security definer set search_path = public as $$
declare pid bigint; k text;
begin
  select id into pid from public.parceiros where slug = lower(trim(coalesce(p_slug, ''))) and status = 'ativo';
  if pid is null then return; end if;
  k := md5(public.quem_chama() || ':' || pid || ':' || to_char(now(), 'YYYYMMDDHH24'));
  if exists (select 1 from public.parceiro_cliques where chave = k) then return; end if;   -- a mesma pessoa conta 1 vez por hora
  insert into public.parceiro_cliques (parceiro_id, origem, chave) values (pid, case when p_origem = 'qr' then 'qr' else 'link' end, k);
end $$;
revoke all on function public.registrar_clique(text, text) from public;
grant execute on function public.registrar_clique(text, text) to anon, authenticated;

create or replace function public.solicitar_parceria(p_nome text, p_contato text, p_canal text, p_mensagem text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.limitar('parceria', 3, interval '1 hour');
  if char_length(trim(coalesce(p_nome, ''))) < 2 or char_length(trim(coalesce(p_contato, ''))) < 6 then
    raise exception 'Preencha seu nome e um contato (WhatsApp ou e-mail).'; end if;
  if (select count(*) from public.pedidos_parceria where criado > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos agora. Tente de novo mais tarde.'; end if;
  insert into public.pedidos_parceria (nome, contato, canal, mensagem)
  values (left(trim(p_nome), 80), left(trim(p_contato), 120), left(trim(coalesce(p_canal, '')), 200), left(trim(coalesce(p_mensagem, '')), 1000));
  perform public.avisar_admin('Pedido de parceria', left(trim(p_nome), 60) || ' quer ser parceiro do Bizu.', 'https://admin.bizu.site/#parceiros');
end $$;
revoke all on function public.solicitar_parceria(text, text, text, text) from public;
grant execute on function public.solicitar_parceria(text, text, text, text) to anon, authenticated;

-- ===== Comissão: nasce em cada Pix confirmado de quem tem parceiro =====
create or replace function public.gerar_comissao(p_pedido bigint) returns void
language plpgsql security definer set search_path = public as $$
declare x record; pa record; cfg record; bruto int; taxa int; liq int;
begin
  select * into x from public.pix_pedidos where id = p_pedido;
  if not found or x.status <> 'confirmado' then return; end if;
  select * into pa from public.parceiros where id = public.parceiro_da_pessoa(x.usuario);
  if not found then return; end if;
  select * into cfg from public.config_app where id = 1;
  bruto := coalesce(x.centavos, round(x.valor * 100)::int);
  taxa := round(bruto * cfg.taxa_pix_pct / 100)::int;
  liq := bruto - taxa;
  insert into public.comissoes (parceiro_id, usuario, pedido_id, plano, bruto_centavos, taxa_centavos, liquido_centavos, pct, comissao_centavos, libera_em)
  values (pa.id, x.usuario, x.id, x.plano, bruto, taxa, liq, pa.comissao_pct, round(liq * pa.comissao_pct / 100)::int,
          now() + make_interval(days => cfg.comissao_janela_dias))
  on conflict do nothing;
end $$;
revoke all on function public.gerar_comissao(bigint) from public, anon, authenticated;

create or replace function public.admin_confirmar_pix(p_id bigint) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  x record; ate timestamptz;
begin
  perform public.admin_checar();
  select * into x from public.pix_pedidos where id = p_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if x.status <> 'pendente' then raise exception 'Esse pedido já foi %.', x.status; end if;
  perform public.conferir_vinculo(x.usuario);      -- quem tinha deixado vencer perde o parceiro antes desta cobrança
  update public.pix_pedidos set status = 'confirmado', confirmado_em = now() where id = p_id;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set pago_ate = greatest(coalesce(pago_ate, now()), now())
                                      + case x.plano when 'anual' then interval '365 days' when 'semestral' then interval '183 days' else interval '30 days' end
   where id = x.usuario returning pago_ate into ate;
  perform public.gerar_comissao(p_id);
  perform public.liberar_indicacao(x.usuario);
  return ate;
end $$;

-- Reembolso/chargeback de um Pix: tira os dias pagos e estorna a comissão (se já foi paga, entra um desconto no próximo repasse)
create or replace function public.admin_estornar_pix(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare x record; c record;
begin
  perform public.admin_checar();
  select * into x from public.pix_pedidos where id = p_id for update;
  if not found or x.status <> 'confirmado' then raise exception 'Só dá para estornar um Pix confirmado.'; end if;
  update public.pix_pedidos set status = 'estornado' where id = p_id;
  perform set_config('bizu.servidor', '1', true);
  update public.perfis set pago_ate = pago_ate - case x.plano when 'anual' then interval '365 days' when 'semestral' then interval '183 days' else interval '30 days' end
   where id = x.usuario and pago_ate is not null;
  select * into c from public.comissoes where pedido_id = p_id and tipo = 'venda' for update;
  if found then
    if c.status = 'paga' then
      insert into public.comissoes (parceiro_id, usuario, pedido_id, tipo, plano, bruto_centavos, taxa_centavos, liquido_centavos, pct, comissao_centavos, status, libera_em)
      values (c.parceiro_id, c.usuario, null, 'estorno', c.plano, -c.bruto_centavos, -c.taxa_centavos, -c.liquido_centavos, c.pct, -c.comissao_centavos, 'liberada', now());
    else
      if c.repasse_id is not null then
        update public.repasses set valor_centavos = valor_centavos - c.comissao_centavos where id = c.repasse_id;
      end if;
      update public.comissoes set status = 'estornada', repasse_id = null where id = c.id;
    end if;
  end if;
  perform public.auditar('admin', 'estornar_pix', 'pix:' || x.codigo, jsonb_build_object('motivo', left(coalesce(p_motivo, ''), 300), 'valor', x.valor));
end $$;

-- Comissões pendentes cuja janela passou viram "liberadas"
create or replace function public.liberar_comissoes() returns void
language sql security definer set search_path = public as $$
  update public.comissoes set status = 'liberada' where status = 'pendente' and libera_em <= now();
$$;
revoke all on function public.liberar_comissoes() from public, anon, authenticated;

-- ===== Números de um parceiro (mesma conta para o admin e para o próprio parceiro; nunca traz dado pessoal) =====
create or replace function public.numeros_parceiro(p_id bigint, p_dias int) returns json
language plpgsql security definer set search_path = public as $$
declare de timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 400)) - 1);
        mes timestamptz := date_trunc('month', now());
begin
  perform public.liberar_comissoes();
  return json_build_object(
    'cliques', (select count(*) from public.parceiro_cliques where parceiro_id = p_id and criado >= de),
    'cadastros', (select count(*) from public.atribuicoes where parceiro_id = p_id and criado >= de),
    'testes', (select count(*) from public.atribuicoes a join public.cupons c on c.codigo = a.cupom
                where a.parceiro_id = p_id and a.criado >= de and c.tipo in ('teste', 'ambos')),
    'ativacoes', (select count(*) from public.atribuicoes a join public.perfis p on p.id = a.usuario
                   where a.parceiro_id = p_id and a.criado >= de and p.ativado_em is not null),
    'pagantes', (select count(distinct usuario) from public.comissoes where parceiro_id = p_id and tipo = 'venda' and status <> 'estornada' and criado >= de),
    'ativos', (select count(*) from public.perfis where parceiro_id = p_id and pago_ate >= now()),
    'cancelados', (select count(*) from public.atribuicoes where parceiro_id = p_id and perdido_em is not null),
    'bruto', (select coalesce(sum(bruto_centavos), 0) from public.comissoes where parceiro_id = p_id and status <> 'estornada' and criado >= de),
    'taxas', (select coalesce(sum(taxa_centavos), 0) from public.comissoes where parceiro_id = p_id and status <> 'estornada' and criado >= de),
    'liquido', (select coalesce(sum(liquido_centavos), 0) from public.comissoes where parceiro_id = p_id and status <> 'estornada' and criado >= de),
    'comissao_mes', (select coalesce(sum(comissao_centavos), 0) from public.comissoes where parceiro_id = p_id and status <> 'estornada' and criado >= mes),
    'comissao_total', (select coalesce(sum(comissao_centavos), 0) from public.comissoes where parceiro_id = p_id and status <> 'estornada'),
    'pendente', (select coalesce(sum(comissao_centavos), 0) from public.comissoes where parceiro_id = p_id and status = 'pendente'),
    'liberada', (select coalesce(sum(comissao_centavos), 0) from public.comissoes where parceiro_id = p_id and status = 'liberada' and repasse_id is null),
    'paga', (select coalesce(sum(valor_centavos), 0) from public.repasses where parceiro_id = p_id and status = 'pago'),
    'a_repassar', (select coalesce(sum(valor_centavos), 0) from public.repasses where parceiro_id = p_id and status in ('aguardando', 'aprovado')),
    'serie', (select coalesce(json_agg(json_build_object('dia', d::date,
        'cliques', (select count(*) from public.parceiro_cliques where parceiro_id = p_id and criado >= d and criado < d + interval '1 day'),
        'cadastros', (select count(*) from public.atribuicoes where parceiro_id = p_id and criado >= d and criado < d + interval '1 day'),
        'pagos', (select count(*) from public.comissoes where parceiro_id = p_id and tipo = 'venda' and criado >= d and criado < d + interval '1 day')) order by d), '[]'::json)
        from generate_series(de, date_trunc('day', now()), interval '1 day') d),
    'cupons', (select coalesce(json_agg(json_build_object('codigo', c.codigo, 'tipo', c.tipo, 'ativo', c.ativo, 'usos', c.usos, 'limite', c.limite,
        'valido_ate', c.valido_ate,
        'pagos', (select count(distinct cm.usuario) from public.comissoes cm join public.atribuicoes a on a.usuario = cm.usuario
                   where a.cupom = c.codigo and cm.tipo = 'venda' and cm.status <> 'estornada')) order by c.criado), '[]'::json)
        from public.cupons c where c.parceiro_id = p_id),
    'extrato', (select coalesce(json_agg(json_build_object('id', cm.id,
        'assinante', 'Assinante ' || upper(substr(md5(coalesce(cm.usuario::text, 'x') || ':' || p_id), 1, 6)),
        'tipo', cm.tipo, 'plano', cm.plano, 'bruto', cm.bruto_centavos, 'taxa', cm.taxa_centavos, 'liquido', cm.liquido_centavos,
        'pct', cm.pct, 'comissao', cm.comissao_centavos, 'status', cm.status, 'data', cm.criado, 'libera_em', cm.libera_em) order by cm.criado desc), '[]'::json)
        from (select * from public.comissoes where parceiro_id = p_id order by criado desc limit 300) cm),
    'repasses', (select coalesce(json_agg(json_build_object('id', r.id, 'referencia', r.referencia, 'valor', r.valor_centavos, 'status', r.status,
        'criado', r.criado, 'pago_em', r.pago_em, 'comprovante', r.comprovante) order by r.criado desc), '[]'::json)
        from public.repasses r where r.parceiro_id = p_id));
end $$;
revoke all on function public.numeros_parceiro(bigint, int) from public, anon, authenticated;

-- ===== Área do parceiro (login próprio; só enxerga os números dele) =====
alter table public.parceiros add column if not exists convite_hash text;       -- sha256 do código de acesso (o código não fica guardado)
alter table public.parceiros add column if not exists convite_expira timestamptz;

-- Parceiro ligado a esta conta (a ligação só acontece com o convite gerado pelo admin)
create or replace function public.parceiro_atual() returns bigint
language plpgsql security definer set search_path = public as $$
declare pid bigint;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select id into pid from public.parceiros where usuario = auth.uid();
  if pid is null then raise exception 'Esta conta ainda não é de um parceiro. Use o código de acesso que o Bizu te mandou.'; end if;
  return pid;
end $$;
revoke all on function public.parceiro_atual() from public, anon, authenticated;

-- 1º acesso: o parceiro cria a conta com o e-mail combinado e digita o código de acesso (vale 7 dias, uma vez)
create or replace function public.parceiro_entrar(p_codigo text) returns void
language plpgsql security definer set search_path = public as $$
declare pa record; email text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  perform public.limitar('convite', 8, interval '30 minutes');
  if exists (select 1 from public.parceiros where usuario = auth.uid()) then return; end if;
  select u.email into email from auth.users u where u.id = auth.uid();
  select * into pa from public.parceiros
   where convite_hash = encode(sha256(convert_to(upper(trim(coalesce(p_codigo, ''))), 'UTF8')), 'hex') and convite_expira > now();
  if not found then raise exception 'Código de acesso errado ou vencido. Peça um novo ao Bizu.'; end if;
  if lower(coalesce(pa.contato_email, '-')) <> lower(coalesce(email, '')) then
    raise exception 'Entre com o e-mail que você combinou com o Bizu (%).', regexp_replace(coalesce(pa.contato_email, ''), '^(.).*(@.*)$', '\1…\2');
  end if;
  update public.parceiros set usuario = auth.uid(), convite_hash = null, convite_expira = null where id = pa.id;
  perform public.auditar('parceiro', 'primeiro_acesso', 'parceiro:' || pa.id, null);
end $$;
revoke all on function public.parceiro_entrar(text) from public, anon;
grant execute on function public.parceiro_entrar(text) to authenticated;

create or replace function public.parceiro_painel(p_dias int default 30) returns json
language plpgsql security definer set search_path = public as $$
declare pid bigint := public.parceiro_atual(); pa record; cfg record;
begin
  select * into pa from public.parceiros where id = pid;
  select * into cfg from public.config_app where id = 1;
  return json_build_object(
    'parceiro', json_build_object('nome', pa.nome, 'slug', pa.slug, 'logo', pa.logo_url, 'status', pa.status, 'comissao_pct', pa.comissao_pct,
      'dias_teste', pa.dias_teste, 'mensal', pa.mensal_centavos, 'anual', pa.anual_centavos, 'cupom_padrao', pa.cupom_padrao,
      'contato_nome', pa.contato_nome, 'contato_telefone', pa.contato_telefone, 'pix', pa.pix,
      'termos_ok', pa.termos_versao is not distinct from cfg.termos_parceiro_versao, 'termos_versao', cfg.termos_parceiro_versao),
    'regras', json_build_object('minimo', cfg.repasse_minimo_centavos, 'janela', cfg.comissao_janela_dias),
    'numeros', case when pa.termos_versao is not distinct from cfg.termos_parceiro_versao then public.numeros_parceiro(pid, p_dias) end);
end $$;
revoke all on function public.parceiro_painel(int) from public, anon;
grant execute on function public.parceiro_painel(int) to authenticated;

create or replace function public.parceiro_aceitar_termos(p_versao text) returns void
language plpgsql security definer set search_path = public as $$
declare pid bigint := public.parceiro_atual(); v text;
begin
  select termos_parceiro_versao into v from public.config_app where id = 1;
  if p_versao is distinct from v then raise exception 'Os termos mudaram. Recarregue a página.'; end if;
  update public.parceiros set termos_versao = v, termos_aceitos_em = now() where id = pid;
  perform public.auditar('parceiro', 'aceitou_termos', 'parceiro:' || pid, jsonb_build_object('versao', v));
end $$;
revoke all on function public.parceiro_aceitar_termos(text) from public, anon;
grant execute on function public.parceiro_aceitar_termos(text) to authenticated;

create or replace function public.parceiro_salvar_dados(p_contato_nome text, p_telefone text, p_pix text) returns void
language plpgsql security definer set search_path = public as $$
declare pid bigint := public.parceiro_atual(); antes record;
begin
  select contato_nome, contato_telefone, pix into antes from public.parceiros where id = pid;
  if char_length(trim(coalesce(p_pix, ''))) < 5 then raise exception 'Digite a chave Pix para receber os repasses.'; end if;
  update public.parceiros set contato_nome = left(nullif(trim(p_contato_nome), ''), 80), contato_telefone = left(nullif(trim(p_telefone), ''), 30),
         pix = left(trim(p_pix), 120) where id = pid;
  perform public.auditar('parceiro', 'alterou_dados', 'parceiro:' || pid,
    jsonb_build_object('antes', to_jsonb(antes), 'depois', jsonb_build_object('contato_nome', p_contato_nome, 'contato_telefone', p_telefone, 'pix', p_pix)));
end $$;
revoke all on function public.parceiro_salvar_dados(text, text, text) from public, anon;
grant execute on function public.parceiro_salvar_dados(text, text, text) to authenticated;

-- ===== Admin: parceiros, cupons, repasses, regras e auditoria =====
create or replace function public.admin_parceiros() returns json
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  perform public.liberar_comissoes();
  return json_build_object(
    'parceiros', (select coalesce(json_agg(json_build_object('p', to_jsonb(pa) - 'usuario' - 'convite_hash', 'tem_login', pa.usuario is not null,
        'convite_ate', pa.convite_expira,
        'cadastros', (select count(*) from public.atribuicoes a where a.parceiro_id = pa.id),
        'ativos', (select count(*) from public.perfis p where p.parceiro_id = pa.id and p.pago_ate >= now()),
        'cliques', (select count(*) from public.parceiro_cliques k where k.parceiro_id = pa.id),
        'comissao_total', (select coalesce(sum(comissao_centavos), 0) from public.comissoes cm where cm.parceiro_id = pa.id and cm.status <> 'estornada'),
        'a_pagar', (select coalesce(sum(comissao_centavos), 0) from public.comissoes cm where cm.parceiro_id = pa.id and cm.status in ('pendente', 'liberada'))
      ) order by pa.criado desc), '[]'::json) from public.parceiros pa),
    'cupons', (select coalesce(json_agg(to_jsonb(c) order by c.criado desc), '[]'::json) from public.cupons c),
    'repasses', (select coalesce(json_agg(json_build_object('id', r.id, 'parceiro_id', r.parceiro_id, 'parceiro', pa.nome, 'pix', pa.pix,
        'referencia', r.referencia, 'valor', r.valor_centavos, 'status', r.status, 'criado', r.criado, 'aprovado_em', r.aprovado_em,
        'pago_em', r.pago_em, 'comprovante', r.comprovante, 'obs', r.obs) order by r.criado desc), '[]'::json)
        from public.repasses r join public.parceiros pa on pa.id = r.parceiro_id),
    'pedidos', (select coalesce(json_agg(to_jsonb(x) order by x.criado desc), '[]'::json)
        from (select * from public.pedidos_parceria where status = 'novo' order by criado desc limit 50) x),
    'regras', (select json_build_object('minimo', repasse_minimo_centavos, 'janela', comissao_janela_dias, 'taxa_pix', taxa_pix_pct,
        'volta', parceiro_volta, 'termos', termos_parceiro_versao) from public.config_app where id = 1));
end $$;

create or replace function public.admin_parceiro(p_id bigint, p_dias int default 30) returns json
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return public.numeros_parceiro(p_id, p_dias);
end $$;

create or replace function public.admin_salvar_parceiro(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare pid bigint := nullif(p ->> 'id', '')::bigint; antes jsonb; s text := lower(trim(coalesce(p ->> 'slug', '')));
        email text := nullif(lower(trim(coalesce(p ->> 'contato_email', ''))), '');
begin
  perform public.admin_checar();
  if s in ('admin', 'app', 'api', 'assinar', 'cadastro', 'parceiro', 'parceiros', 'termos', 'privacidade', 'apagar-conta', 'img', 'js', 'css',
           'index', 'suporte', 'entrar', 'login', 'kit', 'blog', 'ajuda', 'contato', 'planos', 'precos', 'bizu', '404') then
    raise exception 'Esse endereço é reservado do site. Escolha outro.'; end if;
  if pid is null then
    insert into public.parceiros (nome, slug) values (trim(p ->> 'nome'), s) returning id into pid;
  else
    select to_jsonb(x) - 'usuario' - 'convite_hash' into antes from public.parceiros x where id = pid;
    if antes is null then raise exception 'Parceiro não encontrado.'; end if;
  end if;
  update public.parceiros set
    nome = trim(p ->> 'nome'), slug = s,
    logo_url = nullif(trim(coalesce(p ->> 'logo_url', '')), ''),
    logo_autorizado = coalesce((p ->> 'logo_autorizado')::boolean, false),
    contato_nome = nullif(trim(coalesce(p ->> 'contato_nome', '')), ''),
    contato_email = email,
    contato_telefone = nullif(trim(coalesce(p ->> 'contato_telefone', '')), ''),
    pix = nullif(trim(coalesce(p ->> 'pix', '')), ''),
    status = coalesce(nullif(p ->> 'status', ''), 'ativo'),
    comissao_pct = coalesce(nullif(p ->> 'comissao_pct', '')::numeric, 30),
    dias_teste = coalesce(nullif(p ->> 'dias_teste', '')::int, 30),
    mensal_centavos = coalesce(nullif(p ->> 'mensal_centavos', '')::int, 1490),
    anual_centavos = coalesce(nullif(p ->> 'anual_centavos', '')::int, 10990),
    cupom_padrao = nullif(upper(trim(coalesce(p ->> 'cupom_padrao', ''))), ''),
    inicio = nullif(p ->> 'inicio', '')::date, fim = nullif(p ->> 'fim', '')::date,
    obs = nullif(trim(coalesce(p ->> 'obs', '')), '')
   where id = pid;
  -- e-mail do login mudou: desliga o login antigo (o novo se liga no primeiro acesso)
  if antes is not null and (antes ->> 'contato_email') is distinct from email then
    update public.parceiros set usuario = null where id = pid;
  end if;
  -- os cupons do parceiro acompanham os dias de teste dele
  update public.cupons set dias = (select dias_teste from public.parceiros where id = pid) where parceiro_id = pid;
  perform public.auditar('admin', case when antes is null then 'criou_parceiro' else 'alterou_parceiro' end, 'parceiro:' || pid,
    jsonb_build_object('antes', antes, 'depois', (select to_jsonb(x) - 'usuario' - 'convite_hash' from public.parceiros x where id = pid)));
  return pid;
end $$;

create or replace function public.admin_salvar_cupom_parceiro(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text := upper(trim(coalesce(p ->> 'codigo', ''))); antes jsonb; pid bigint := nullif(p ->> 'parceiro_id', '')::bigint; pa record; t text;
begin
  perform public.admin_checar();
  if k !~ '^[A-Z0-9]{3,20}$' then raise exception 'Código: de 3 a 20 letras ou números, sem espaço.'; end if;
  t := coalesce(nullif(p ->> 'tipo', ''), case when pid is null then 'teste' else 'ambos' end);
  if pid is null and t <> 'teste' then raise exception 'Cupom com preço exclusivo precisa de um parceiro.'; end if;
  if pid is not null then
    select * into pa from public.parceiros where id = pid;
    if not found then raise exception 'Parceiro não encontrado.'; end if;
  end if;
  select to_jsonb(c) into antes from public.cupons c where codigo = k;
  insert into public.cupons (codigo, dias, limite, descricao, ativo, parceiro_id, tipo, valido_ate, planos)
  values (k, coalesce(case when pid is not null then pa.dias_teste end, nullif(p ->> 'dias', '')::int, 30),
          coalesce(nullif(p ->> 'limite', '')::int, 1000), nullif(trim(coalesce(p ->> 'descricao', '')), ''),
          coalesce((p ->> 'ativo')::boolean, true), pid, t, nullif(p ->> 'valido_ate', '')::timestamptz,
          coalesce((select array_agg(x) from jsonb_array_elements_text(p -> 'planos') x where x in ('mensal', 'semestral', 'anual')), array['mensal', 'anual']))
  on conflict (codigo) do update set dias = excluded.dias, limite = excluded.limite, descricao = excluded.descricao, ativo = excluded.ativo,
     parceiro_id = excluded.parceiro_id, tipo = excluded.tipo, valido_ate = excluded.valido_ate, planos = excluded.planos;
  if pid is not null and pa.cupom_padrao is null then update public.parceiros set cupom_padrao = k where id = pid; end if;
  perform public.auditar('admin', case when antes is null then 'criou_cupom' else 'alterou_cupom' end, 'cupom:' || k,
    jsonb_build_object('antes', antes, 'depois', (select to_jsonb(c) from public.cupons c where codigo = k)));
end $$;

-- Fechamento do mês: junta as comissões liberadas de cada parceiro; abaixo do mínimo, acumula para o mês seguinte
create or replace function public.admin_fechar_mes() returns int
language plpgsql security definer set search_path = public as $$
declare cfg record; r record; rid bigint; n int := 0;
begin
  perform public.admin_checar();
  perform public.liberar_comissoes();
  select * into cfg from public.config_app where id = 1;
  for r in select parceiro_id, sum(comissao_centavos)::int total from public.comissoes
            where status = 'liberada' and repasse_id is null group by parceiro_id loop
    if r.total >= greatest(cfg.repasse_minimo_centavos, 1) then
      insert into public.repasses (parceiro_id, referencia, valor_centavos) values (r.parceiro_id, to_char(now(), 'YYYY-MM'), r.total) returning id into rid;
      update public.comissoes set repasse_id = rid where parceiro_id = r.parceiro_id and status = 'liberada' and repasse_id is null;
      n := n + 1;
    end if;
  end loop;
  perform public.auditar('admin', 'fechou_mes', to_char(now(), 'YYYY-MM'), jsonb_build_object('repasses', n));
  return n;
end $$;

create or replace function public.admin_repasse(p_id bigint, p_acao text, p_comprovante text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public.admin_checar();
  select * into r from public.repasses where id = p_id for update;
  if not found then raise exception 'Repasse não encontrado.'; end if;
  if p_acao = 'aprovar' then
    if r.status <> 'aguardando' then raise exception 'Esse repasse não está aguardando conferência.'; end if;
    update public.repasses set status = 'aprovado', aprovado_em = now() where id = p_id;
  elsif p_acao = 'pagar' then
    if r.status <> 'aprovado' then raise exception 'Aprove o repasse antes de marcar como pago.'; end if;
    if char_length(trim(coalesce(p_comprovante, ''))) < 3 then raise exception 'Anote o comprovante (ex.: ID do Pix).'; end if;
    update public.repasses set status = 'pago', pago_em = now(), comprovante = left(trim(p_comprovante), 300) where id = p_id;
    update public.comissoes set status = 'paga' where repasse_id = p_id and status = 'liberada';
  elsif p_acao = 'cancelar' then
    if r.status = 'pago' then raise exception 'Repasse pago não pode ser cancelado.'; end if;
    update public.repasses set status = 'cancelado', obs = left(coalesce(p_comprovante, ''), 300) where id = p_id;
    update public.comissoes set repasse_id = null where repasse_id = p_id;
  else raise exception 'Ação inválida.';
  end if;
  perform public.auditar('admin', p_acao || '_repasse', 'repasse:' || p_id, jsonb_build_object('valor', r.valor_centavos, 'comprovante', p_comprovante));
end $$;

create or replace function public.admin_salvar_regras_parceria(p_minimo int, p_janela int, p_taxa numeric, p_volta text) returns void
language plpgsql security definer set search_path = public as $$
declare antes jsonb;
begin
  perform public.admin_checar();
  select jsonb_build_object('minimo', repasse_minimo_centavos, 'janela', comissao_janela_dias, 'taxa', taxa_pix_pct, 'volta', parceiro_volta)
    into antes from public.config_app where id = 1;
  update public.config_app set repasse_minimo_centavos = p_minimo, comissao_janela_dias = p_janela, taxa_pix_pct = p_taxa, parceiro_volta = p_volta where id = 1;
  perform public.auditar('admin', 'alterou_regras_parceria', 'config', jsonb_build_object('antes', antes,
    'depois', jsonb_build_object('minimo', p_minimo, 'janela', p_janela, 'taxa', p_taxa, 'volta', p_volta)));
end $$;

-- Código de acesso para o parceiro entrar na área dele (o admin manda pelo WhatsApp). Gerar de novo desliga o login antigo.
create or replace function public.admin_gerar_convite(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text := '';
begin
  perform public.admin_checar();
  if not exists (select 1 from public.parceiros where id = p_id and contato_email is not null) then
    raise exception 'Preencha o e-mail do login do parceiro antes.'; end if;
  for i in 1..8 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
  update public.parceiros set convite_hash = encode(sha256(convert_to(c, 'UTF8')), 'hex'), convite_expira = now() + interval '7 days', usuario = null where id = p_id;
  perform public.auditar('admin', 'gerou_convite', 'parceiro:' || p_id, null);
  return c;
end $$;

create or replace function public.admin_pedido_parceria(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  update public.pedidos_parceria set status = p_status where id = p_id;
end $$;

create or replace function public.admin_auditoria(p_limite int default 200) returns json
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return (select coalesce(json_agg(json_build_object('id', a.id, 'papel', a.papel, 'acao', a.acao, 'alvo', a.alvo, 'dados', a.dados, 'criado', a.criado,
            'quem', coalesce((select email from auth.users u where u.id = a.quem), '—')) order by a.id desc), '[]'::json)
            from (select * from public.auditoria order by id desc limit least(greatest(p_limite, 1), 1000)) a);
end $$;

-- Antifraude para o admin: o mesmo celular em mais de uma conta atribuída a parceiro
create or replace function public.admin_suspeitas_parceria() returns json
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return (select coalesce(json_agg(json_build_object('telefone', '…' || right(telefone, 4), 'contas', n, 'parceiros', ps)), '[]'::json) from (
    select p.telefone, count(*) n, array_agg(distinct pa.nome) ps from public.atribuicoes a
      join public.perfis p on p.id = a.usuario join public.parceiros pa on pa.id = a.parceiro_id
     where p.telefone is not null group by p.telefone having count(*) > 1) t);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_parceiros()', 'admin_parceiro(bigint, int)', 'admin_salvar_parceiro(jsonb)', 'admin_salvar_cupom_parceiro(jsonb)',
    'admin_fechar_mes()', 'admin_repasse(bigint, text, text)', 'admin_salvar_regras_parceria(int, int, numeric, text)',
    'admin_pedido_parceria(bigint, text)', 'admin_auditoria(int)', 'admin_gerar_convite(bigint)', 'admin_suspeitas_parceria()', 'admin_estornar_pix(bigint, text)',
    'admin_confirmar_pix(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== Pesquisa do primeiro acesso (apps que o motorista já usou, nota e o que faltou) =====
-- Gravada pelo app no fim da configuração guiada. Só o próprio usuário grava; só admin lê.
-- Desfazer: supabase/desfazer/pesquisas.sql
create table if not exists public.pesquisas (
  id bigserial primary key,
  usuario uuid not null default auth.uid() references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now(),
  respostas jsonb not null
);
alter table public.pesquisas enable row level security;
drop policy if exists pesquisas_admin_le on public.pesquisas;
create policy pesquisas_admin_le on public.pesquisas for select using (public.eh_admin());

create or replace function public.salvar_pesquisa(p_respostas jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'precisa entrar'; end if;
  if octet_length(p_respostas::text) > 8000 then raise exception 'resposta grande demais'; end if;
  -- uma pesquisa por pessoa: refazer substitui a anterior
  delete from public.pesquisas where usuario = auth.uid();
  insert into public.pesquisas (usuario, respostas) values (auth.uid(), p_respostas);
end $$;
revoke all on function public.salvar_pesquisa(jsonb) from public, anon;
grant execute on function public.salvar_pesquisa(jsonb) to authenticated;

-- Painel admin: respostas da pesquisa do começo guiado
create or replace function public.admin_pesquisas()
returns table (id bigint, usuario uuid, email text, nome text, criado_em timestamptz, respostas jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_checar();
  return query
    select q.id, q.usuario, u.email::text, p.nome, q.criado_em, q.respostas
      from public.pesquisas q join auth.users u on u.id = q.usuario left join public.perfis p on p.id = q.usuario
     order by q.criado_em desc limit 1000;
end $$;
revoke all on function public.admin_pesquisas() from public, anon;
grant execute on function public.admin_pesquisas() to authenticated;
