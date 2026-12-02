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
