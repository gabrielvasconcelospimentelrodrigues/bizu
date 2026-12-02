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
