-- Pacote v3-fallback (pedido do João, 07/12). Aditiva: uma coluna com default; nada muda nos envios que já existem.
-- Aplicar ANTES do deploy: o Robson e o follow-up passam a gravar texto_fallback em todo envio.
alter table public.prospeccao_envios add column if not exists texto_fallback boolean not null default false;
comment on column public.prospeccao_envios.texto_fallback is
  'true = texto fixo montado pelo código com os dados do diagnóstico (a IA falhou nas 3 tentativas e o texto fixo passou no validador).';
