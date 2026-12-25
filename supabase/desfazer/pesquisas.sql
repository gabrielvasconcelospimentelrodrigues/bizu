drop function if exists public.admin_pesquisas();
-- Desfaz a pesquisa do primeiro acesso (tabela e função). Apaga as respostas guardadas.
drop function if exists public.salvar_pesquisa(jsonb);
drop table if exists public.pesquisas;
