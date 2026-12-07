const m = $('Montar e-mail final').first().json;
const c = $('Upsert contato').first().json;
const r = $input.first().json;
const ok = !!r.messageId && !r.error;
const d = m.lead.diag || {};
const v3 = d.elegivel === true;
// 07/12 (pacote v3-fallback): texto fixo, sem IA (a IA falhou nas 3 tentativas e o fixo passou no validador).
const fixo = (() => { try { return $('Validar resposta IA - e-mail').first().json.texto_fallback === true; } catch (e) { return false; } })();
return [{ json: {
  ok,
  lead: m.lead,
  destino: m.destino,
  envio: {
    lead_id: m.lead.id,
    contato_id: c.id,
    tipo: 'prospeccao',
    assunto: m.assunto,
    corpo: m.texto,
    message_id: r.messageId || null,
    status: ok ? 'enviado' : 'erro',
    erro: ok ? null : String(r.error?.message || JSON.stringify(r.error || r)).slice(0, 500),
    teste: m.teste,
    nicho: m.lead.nicho || null,
    // 05/12 (oferta v3): versão do texto e, na v3, versão da oferta e pontos do diagnóstico (toques 2/3 e "pediu_diagnostico").
    versao_copy: v3 ? 'v3' : 'v2',
    versao_oferta: v3 ? d.versao : null,
    texto_fallback: fixo,
    diagnostico: v3 ? { n: d.n, pontos: d.pontos, outros: d.outros, categoria: d.categoria, busca: d.busca, grupo: d.grupo } : null,
  },
  lead_patch: ok ? { status: 'email_enviado' } : { status: 'revisao_manual', motivo_revisao: 'falha no envio SMTP' },
  trello_lista: ok ? CONFIG.trello.emailEnviado : CONFIG.trello.revisaoManual,
  trello_nome: (m.teste ? '[TESTE] ' : '') + `${m.lead.nome} — ${m.lead.cidade}/${m.lead.estado}`,
  trello_desc: [
    `**Nicho:** ${m.lead.nicho}`,
    `**E-mail:** ${m.email_real}${m.teste ? ' (TESTE: enviado para ' + m.destino + ')' : ''}`,
    `**Telefone:** ${m.lead.telefone || '-'}`,
    `**Endereço:** ${m.lead.endereco || '-'}`,
    `**Google Maps:** ${m.lead.google_maps_url || '-'}`,
    `**Nota:** ${m.lead.rating ?? '-'} (${m.lead.total_avaliacoes ?? 0} avaliações)`,
    `**Texto:** ${v3 ? `v3 (versão ${d.versao}, ${d.n} pontos: ${d.pontos.map((p) => p.tipo).join(', ')})` : 'v2'}${fixo ? ' — texto fixo (IA falhou 3 vezes)' : ''}`,
    '', `**Assunto enviado:** ${m.assunto}`, '', m.texto,
  ].join('\n'),
} }];
