// 05/12 (oferta v3): o lead respondeu ao toque 1 v3 pedindo os pontos ("pode mandar"). Nesta etapa o Robson NÃO responde:
// card no Trello (lista Respondeu) com a conversa, os pontos guardados no envio e o rascunho; o e-mail ao João sai em
// "Montar aviso de revisão" (mesmo formato do aviso de revisão). O João revisa e envia pelo próprio Gmail.
const ctx = $('Contexto da resposta').first().json;
const d = $('Decidir próxima ação').first().json;
const diag = ctx.envio.diagnostico || { pontos: [] };
const pontos = diag.pontos.map((p, i) => `${i + 1}. ${p.frase}.`).join('\n');
return [{ json: {
  acao_v1: 'pediu_diagnostico',
  lead: ctx.lead,
  lead_patch: { status: 'respondeu' },
  trello_lista: CONFIG.trello.respondeu,
  trello_nome: `[DIAGNÓSTICO] ${ctx.lead.nome} — ${ctx.lead.cidade}/${ctx.lead.estado}`,
  trello_desc: [
    `**Pediu o diagnóstico** (versão ${ctx.envio.versao_oferta || '-'}). Responder pelo Gmail, na mesma conversa.`,
    `**Resumo da resposta:** ${d.q.resumo}`,
    '', `**Pontos (${diag.n || diag.pontos.length}):**`, pontos,
    '', '**Rascunho (revisar antes de enviar):**', d.q.resposta_sugerida,
    '', `**Resposta do lead (${ctx.resposta.from}):**`, String(ctx.resposta.texto || '').slice(0, 3000),
    '', `**E-mail enviado (assunto: ${ctx.envio.assunto}):**`, String(ctx.envio.corpo || '').slice(0, 2000),
  ].join('\n'),
  aviso: { pontos, rascunho: d.q.resposta_sugerida, resumo: d.q.resumo },
} }];
