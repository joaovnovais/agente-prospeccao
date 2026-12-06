-- Oferta v3 ("SDR vendedor", pedido do João em 05/12). Aditiva: só colunas novas (nulas ou com default) e uma view.
-- Aplicar ANTES do deploy do pacote oferta-v3. Nada muda de significado para os envios e leads que já existem.

-- 1) Envios: versão do texto (v2 = copy atual; v3 = oferta vendedor), versão da oferta (A serviço, B loja, C alimentação)
--    e os pontos do diagnóstico usados no toque 1 (o toque 2 entrega o 1º; a resposta "pode mandar" leva todos ao João).
alter table public.prospeccao_envios add column if not exists versao_copy text;
alter table public.prospeccao_envios add column if not exists versao_oferta text;
alter table public.prospeccao_envios add column if not exists diagnostico jsonb;
comment on column public.prospeccao_envios.versao_copy is 'Toque 1: v2 (copy de 29/10) ou v3 (oferta vendedor, 05/12). Nulo = envios antigos (v2 ou anteriores).';
comment on column public.prospeccao_envios.versao_oferta is 'Toque 1 v3: A (serviço), B (loja) ou C (alimentação).';
comment on column public.prospeccao_envios.diagnostico is 'Toque 1 v3: pontos do diagnóstico (dados reais do lead e da concorrência na base), em ordem.';

-- 2) Leads: Verifalia "unknown" volta para a fila uma vez; no 2º "unknown" o lead vira sem_email (decisão do João, 05/12).
alter table public.prospeccao_leads add column if not exists verificacao_unknown smallint not null default 0;
-- Places (captação nova): horário de funcionamento cadastrado e número de fotos (máx. 10 na Text Search).
-- Nulos nos leads antigos: esses pontos só entram no diagnóstico quando o dado existe.
alter table public.prospeccao_leads add column if not exists tem_horario boolean;
alter table public.prospeccao_leads add column if not exists total_fotos smallint;

-- 2b) A fila de verificação (migration 008) usa "l.*", que o Postgres fixa na criação da view: recriada igual, para
--     trazer verificacao_unknown (o Robson lê esse contador ao decidir o 2º unknown). Mesma definição e permissões.
drop view if exists public.prospeccao_fila_verificacao;
create view public.prospeccao_fila_verificacao
with (security_invoker = true) as
select l.*,
       coalesce(t.taxa_suavizada,
                (select coalesce(avg(case when exists (select 1 from public.prospeccao_contatos c
                                                       where c.lead_id = x.id and c.origem = 'codigo_nome' and c.reacher_status = 'safe')
                                          then 1.0 else 0.0 end), 0.2)
                   from public.prospeccao_leads x where x.verificacao_codigo_em is not null)) as taxa_nicho
  from public.prospeccao_leads l
  left join public.prospeccao_taxa_variacao_nicho t on t.nicho = l.nicho
 where l.status = 'novo' and l.verificacao_codigo_em is null;
revoke all on public.prospeccao_fila_verificacao from anon, authenticated;

-- 3) Concorrência na nossa base, por nicho e cidade (todos os status). O Robson tira o próprio lead da conta.
--    Sem avaliações no Google = 0 avaliações (o Places omite userRatingCount quando não há nenhuma).
create or replace view public.prospeccao_concorrencia
with (security_invoker = true) as
select nicho, cidade,
       count(*)::int                                        as n,
       count(*) filter (where rating is not null)::int      as n_nota,
       coalesce(sum(rating), 0)::numeric                    as soma_nota,
       coalesce(sum(coalesce(total_avaliacoes, 0)), 0)::int as soma_aval
  from public.prospeccao_leads
 group by nicho, cidade;
revoke all on public.prospeccao_concorrencia from anon, authenticated;

-- Reversão (só se o João pedir; apaga os dados das colunas):
-- drop view if exists public.prospeccao_concorrencia;
-- alter table public.prospeccao_leads drop column if exists total_fotos;
-- alter table public.prospeccao_leads drop column if exists tem_horario;
-- alter table public.prospeccao_leads drop column if exists verificacao_unknown;
-- alter table public.prospeccao_envios drop column if exists diagnostico;
-- alter table public.prospeccao_envios drop column if exists versao_oferta;
-- alter table public.prospeccao_envios drop column if exists versao_copy;
