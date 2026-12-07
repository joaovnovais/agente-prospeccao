// Watchdog: resumo diário do Robson para o João (nunca para prospect). Se este e-mail não chegar, o silêncio é o alerta.
if (!CONFIG.alertaDestino) throw new Error('config.alertaDestino vazio: watchdog sem destinatário.');
const linhasDe = (no) => $(no).all().map((i) => i.json).filter((r) => r && Object.keys(r).length);
const j = $('Janela de hoje').first().json;
const st = linhasDe('W: status envio')[0] || {};
const envios = linhasDe('W: envios hoje').filter((e) => e.tipo === 'prospeccao');
const reais = envios.filter((e) => !e.teste && e.status === 'enviado').length;
const comErro = envios.filter((e) => e.status !== 'enviado').length;
const verificados = linhasDe('W: verificados hoje').length;
const contatos = linhasDe('W: contatos hoje');
const safeHoje = contatos.filter((c) => c.reacher_status === 'safe').length;
const ia = Number((linhasDe('W: uso API hoje').find((u) => u.servico === 'openrouter') || {}).chamadas || 0);
const respostas = linhasDe('W: respostas hoje').length;
const filaSemVerificacao = linhasDe('W: fila sem verificação').length;
const contatosPendentes = linhasDe('W: contatos pendentes').length;

// Limite do dia pela mesma regra de b_limite_dia.js, medida no horário do envio (09:30 BRT).
const r = CONFIG.rampUpEnviosPorDia;
let limite = r[0];
if (st.primeiro_envio) {
  const envio930 = new Date(`${j.dia}T09:30:00${CONFIG.agenda.fusoOffset}`).getTime();
  const semana = Math.floor((envio930 - new Date(st.primeiro_envio).getTime()) / (7 * 864e5)) + 1;
  limite = r[Math.min(Math.max(semana, 1), r.length) - 1];
}

// Bloco semanal (segundas): o gargalo é a oferta de e-mail confirmado, então o que importa por nicho é captado → safe.
let semanal = '';
let porNicho = [];
if (j.semanal) {
  porNicho = $('W: confirmação por nicho').all().map((i) => i.json).filter((r) => r && r.nicho != null);
  const pct = (v) => (v == null ? '-' : `${String(v).replace('.', ',')}%`);
  semanal = porNicho.length
    ? ['', 'Semana — e-mail confirmado por nicho (captados → verificados → safe; taxa principal = safe/captados):',
       ...porNicho.map((n) => `- ${n.nicho}: ${n.captados} → ${n.verificados} → ${n.com_safe} (safe/captados ${pct(n.pct_safe_captados)} · safe/verificados ${pct(n.pct_safe_verificados)}) · últimos 7 dias: +${n.captados_7d} captados, +${n.com_safe_7d} safe`)].join('\n')
    : '\nSemana — taxa por nicho indisponível (view prospeccao_confirmacao_nicho ausente ou com erro).';
}

// 09/10: Reacher — orçamento global (migration 007) e disjuntor registrado pelo Robson.
const reacherUsadas = Number((linhasDe('W: uso API hoje').find((u) => u.servico === 'reacher') || {}).chamadas || 0);
const reservas = $('W: Reacher hoje').all().map((i) => i.json).filter((r) => r && r.origem);
// 05/12: o disjuntor registra o motivo na origem (robson:disjuntor:<motivo>); "robson:disjuntor" puro = builds antigos.
const regsDisjuntor = reservas.filter((r) => String(r.origem).startsWith('robson:disjuntor'));
const disjuntores = regsDisjuntor.length;
const MOTIVO_DISJ = { autenticacao: 'Verifalia recusou a autenticação (disjuntor)', creditos: 'Verifalia sem créditos antes do teto do dia (HTTP 402, disjuntor)',
  erros: `Verifalia com erro de API em ${CONFIG.reacherFalhasSeguidasMax} leads seguidos (disjuntor)` };
const motivosDisj = [...new Set(regsDisjuntor.map((r) => MOTIVO_DISJ[String(r.origem).split(':')[2]] || 'disjuntor da verificação abriu'))];
const negadas = reservas.filter((r) => r.ok === false && r.qtd > 0).length;
const porOrigem = {};
for (const r of reservas.filter((x) => x.ok && x.qtd > 0)) porOrigem[r.origem] = (porOrigem[r.origem] || 0) + r.qtd;

const alertas = [];
// 05/12 (item 1.7): o Reacher não é mais usado; a cota diária esgotada não é falha e o alerta diz o que houve.
alertas.push(...motivosDisj);
if (negadas) alertas.push(`Cota diária da Verifalia esgotada (${reacherUsadas} de ${CONFIG.reacherLimiteDiario} consultas): ${verificados} lead(s) verificado(s), ${safeHoje} confirmado(s)`);
if (j.diaUtil && reais === 0) alertas.push('0 e-mails hoje');
if (j.diaUtil && verificados === 0) alertas.push('0 leads verificados hoje');
if (comErro) alertas.push(`${comErro} envio(s) com erro`);
if (ia >= CONFIG.limiteDiarioOpenRouter) alertas.push('cota de IA esgotada');
// 05/12 (oferta v3, item 1.9): toque 1 por versão desde o deploy da v3 e respostas de leads por versão (A/B/C).
const enviosVer = $('W: envios por versão').all().map((i) => i.json).filter((r) => r && r.lead_id);
const respVer = $('W: respostas por versão').all().map((i) => i.json).filter((r) => r && r.lead_id);
const respondeu = new Set(respVer.map((r) => r.lead_id));
const pediuDiag = respVer.filter((r) => r.acao_v1 === 'pediu_diagnostico').length;
const grupos = [['v2', (e) => e.versao_copy === 'v2'], ['v3 A', (e) => e.versao_copy === 'v3' && e.versao_oferta === 'A'],
  ['v3 B', (e) => e.versao_copy === 'v3' && e.versao_oferta === 'B'], ['v3 C', (e) => e.versao_copy === 'v3' && e.versao_oferta === 'C'],
  ['v3 total', (e) => e.versao_copy === 'v3']];
const pctV = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toString().replace('.', ',')}%` : '-');
const porVersao = grupos.map(([nome, f]) => { const es = enviosVer.filter(f); const leads = new Set(es.map((e) => e.lead_id));
  const r = [...leads].filter((id) => respondeu.has(id)).length; return { nome, envios: es.length, respostas: r, taxa: pctV(r, leads.size) }; });
const blocoV3 = enviosVer.length
  ? ['', 'Oferta v3 — toque 1 desde o deploy (respostas de leads, sem bounce):',
     ...porVersao.map((v) => `- ${v.nome}: ${v.envios} envio(s), ${v.respostas} resposta(s) (${v.taxa})`),
     `- pediu_diagnostico: ${pediuDiag}`].join('\n')
  : '\nOferta v3 — ainda sem envios com versão gravada.';
// 07/12 (pacote v3-fallback): textos fixos (sem IA) hoje e desde o deploy, por toque.
const fixos = $('W: textos fixos').all().map((i) => i.json).filter((r) => r && r.tipo);
const iniHoje = new Date(j.inicio).getTime();
const fixosHoje = fixos.filter((r) => new Date(r.enviado_em).getTime() >= iniHoje);
const porToque = (rs) => [1, 2, 3].map((t) => `toque ${t}: ${rs.filter((r) => (r.tipo === 'prospeccao' ? 1 : Number(r.toque)) === t).length}`).join(', ');
const blocoFixos = `
Textos fixos (IA falhou 3 vezes; texto do código): ${fixosHoje.length} hoje (${porToque(fixosHoje)}) · ${fixos.length} desde 07/12 (${porToque(fixos)})`;
const assunto = alertas.length ? `[ALERTA Robson] ${alertas.join(' · ')}` : `[Robson] ${reais} e-mail${reais === 1 ? '' : 's'} hoje`;

const texto = [
  `Resumo do Robson — ${j.dia.split('-').reverse().join('/')}${j.diaUtil ? '' : ' (fim de semana)'}`,
  '',
  `E-mails enviados (reais): ${reais} de ${limite} (limite do ramp-up)`,
  `Envios com erro: ${comErro}`,
  `Leads verificados: ${verificados}`,
  `Contatos confirmados (safe) hoje: ${safeHoje}`,
  `Chamadas de IA: ${ia} de ${CONFIG.limiteDiarioOpenRouter}`,
  `Verifalia: ${reacherUsadas} de ${CONFIG.reacherLimiteDiario} consultas${Object.keys(porOrigem).length ? ' (' + Object.entries(porOrigem).map(([o, n]) => `${o} ${n}`).join(', ') + ')' : ''}${disjuntores ? ' · disjuntor abriu' : ''}`,
  `Respostas recebidas: ${respostas}`,
  '',
  `Fila para o próximo envio: ${contatosPendentes} contato(s) confirmado(s) · ${filaSemVerificacao} lead(s) sem verificação`,
  alertas.length ? `\nALERTAS: ${alertas.join('; ')}` : '',
  blocoV3,
  blocoFixos,
  semanal,
  '',
  'Painel de execuções: https://hooks.novax.ia.br/workflow/prspAgenteProsp1/executions',
].join('\n');

return [{ json: { destino: CONFIG.alertaDestino, assunto, texto, html: textoParaHtml(texto), alertas,
  numeros: { reais, comErro, limite, verificados, safeHoje, ia, respostas, filaSemVerificacao, contatosPendentes, reacherUsadas, disjuntores, negadas, pediuDiag }, porVersao, porNicho } }];
