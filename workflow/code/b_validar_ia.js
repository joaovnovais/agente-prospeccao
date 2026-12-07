// Salvaguardas 1 e 2: valida schema do JSON da IA; detecta recusa/desvio.
const ped = $('Pedido IA - e-mail').first().json;
let p = parseRespostaIA($input.first().json);

// Teste deliberado de resposta malformada (config modoTeste.forcarRespostaMalformadaNaTentativa).
if (CONFIG.modoTeste.forcarRespostaMalformadaNaTentativa === ped.tentativa) {
  p = parseTextoIA(RESPOSTA_MALFORMADA_TESTE);
  p.erro = '[TESTE FORÇADO] ' + p.erro;
}

const out = { lead: ped.lead, tentativa: ped.tentativa, messages: ped.messages, modelo: $input.first().json.model || null };
// 07/12 (pacote v3-fallback): na última tentativa reprovada do toque 1 v3, monta o texto fixo (sem IA) e passa pelo mesmo
// validador. Só no modo texto (e-mail já confirmado) ou com candidatos já aprovados: o texto fixo não sugere e-mails.
// Se o fixo também reprovar, a falha original segue para a revisão manual, como antes.
const ultima = ped.tentativa >= CONFIG.maxTentativasIA;
const fixoV3 = (falha, cands = []) => {
  const L0 = ped.lead;
  if (!ultima || !(L0.diag && L0.diag.elegivel) || (L0.fila?.modo !== 'texto' && !cands.length)) return falha;
  const corpo = textoFixoV3(L0, L0.diag);
  const e = checarCorpoV3(corpo, L0, L0.diag);
  if (e.length) return { ...falha, erro: `${falha.erro} | texto fixo também reprovado: ${e.join('; ')}` };
  return { ...out, ok: true, candidatos: cands.slice(0, CONFIG.maxCandidatosEmail), assunto: assuntoV3(L0, L0.diag), corpo,
    assunto_corrigido: true, versao_copy: 'v3', texto_fallback: true, erro_ia: String(falha.erro || '').slice(0, 500) };
};
if (!p.ok) return [{ json: fixoV3({ ...out, ok: false, tipo_falha: p.tipo_falha, erro: p.erro, raw: String(p.raw).slice(0, 3000) }) }];

const o = p.obj || {};
const erros = [];
const L = ped.lead;
const fallback = L.fila?.modo !== 'texto';
let cands = [];
if (fallback) {
  const limparEmail = (e) => String(e).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toLowerCase();
  if (!Array.isArray(o.candidatos_email)) erros.push('candidatos_email ausente');
  const jaTestadas = new Set(variantesEmail(L.nome, L.cidade));
  // Só e-mails novos (as variações do nome já falharam na fase 1), sem duplicatas e sem Gmail impossível.
  cands = [...new Set((o.candidatos_email || []).map(limparEmail))]
    .filter((e) => EMAIL_RE.test(e) && emailPossivel(e) && !jaTestadas.has(e) && emailIdentificaEmpresa(e, L.nome, L.cidade));
  // 13/10 (a): sem candidato aproveitável o lead vira sem_email de qualquer jeito; reprovar o texto só gastaria nova chamada
  // (11 das 18 novas tentativas de 07/10 foram assim). Segue direto para "Há candidatos novos?" → descarte.
  if (!cands.length) return [{ json: { ...out, ok: true, sem_candidato: true, candidatos: [], assunto: null, corpo: null } }];
}
// 05/12 (oferta v3): assunto montado pelo código (formato da versão A/B/C) e corpo pelas regras do item 1.4 do pedido.
if (L.diag && L.diag.elegivel) {
  let corrigido = false;
  if (typeof o.assunto !== 'string' || checarAssuntoV3(o.assunto.trim(), L, L.diag).length) { o.assunto = assuntoV3(L, L.diag); corrigido = true; }
  if (typeof o.corpo !== 'string' || !o.corpo.trim()) erros.push('corpo ausente');
  else { o.corpo = corrigirNotaInteira(o.corpo); erros.push(...checarCorpoV3(o.corpo, L, L.diag)); }
  if (erros.length) return [{ json: fixoV3({ ...out, ok: false, tipo_falha: 'schema', erro: 'schema inválido (v3): ' + erros.join('; '), raw: String(p.raw).slice(0, 3000) }, cands) }];
  return [{ json: { ...out, ok: true, candidatos: cands.slice(0, CONFIG.maxCandidatosEmail), assunto: o.assunto.trim(), corpo: o.corpo.trim(),
    assunto_corrigido: corrigido, versao_copy: 'v3' } }];
}
// 13/10 (b): assunto "Presença digital para …" (8 das 18 novas tentativas de 07/10, apesar da regra no prompt) é trocado
// por um assunto padrão, sem nova chamada à IA. Copy v2: vale para qualquer assunto reprovado (formato, nota, padrão antigo)
// quando o nome tem até 4 palavras e o código monta sozinho o formato sorteado. As demais checagens valem para o assunto novo.
let assuntoCorrigido = false;
// 21/10: palavra inteira em maiúsculas vira Título antes de checar; assunto ausente também é montado pelo código.
if (typeof o.assunto === 'string') o.assunto = normalizarCaixa(o.assunto.trim());
if (typeof o.assunto !== 'string' || /^presenca digital para/.test(norm(o.assunto)) || checarAssuntoV2(o.assunto, L).length) {
  o.assunto = assuntoPadrao(L); assuntoCorrigido = true;
}
if (typeof o.assunto !== 'string' || o.assunto.trim().length < 5 || o.assunto.length > 90) erros.push('assunto ausente ou fora de 5-90 caracteres');
// Copy v2: limites do corpo (caracteres e palavras) vêm de CONFIG.corpoLimites, em checarCorpoV2.
if (typeof o.corpo !== 'string' || !o.corpo.trim()) erros.push('corpo ausente');
if (typeof o.corpo === 'string') o.corpo = corrigirNotaInteira(o.corpo); // 07/12: "nota 5" → "nota 5,0"
if (typeof o.corpo === 'string' && o.corpo.trim()) {
  erros.push(...checarCorpoV2(o.corpo, L));
  if (/[\[\]{}]/.test(o.corpo)) erros.push('corpo contém placeholder entre colchetes/chaves');
  if (!/site/i.test(o.corpo)) erros.push('corpo não menciona a lacuna (site)');
  if (RECUSA_RE.test(o.corpo)) erros.push('corpo contém texto de recusa/meta-comentário da IA');
  const primeiroNome = norm(L.nome).split(' ').find((w) => w.length > 3) || '';
  if (primeiroNome && !norm(o.corpo).includes(primeiroNome)) erros.push('corpo não cita o nome da empresa');
  if (!norm(o.corpo).includes(norm(L.cidade))) erros.push('corpo não cita a cidade');
  erros.push(...checarFatos(o.corpo, L).map((e) => 'corpo ' + e));
}
if (typeof o.assunto === 'string') {
  const a = norm(o.assunto);
  // Copy v2: o assunto usa a forma curta do nome, então vale qualquer palavra do nome (nota e avaliações saíram do assunto).
  const dados = [norm(L.cidade), ...norm(L.nome).split(' ').filter((w) => w.length > 3)].filter(Boolean);
  if (!dados.some((d) => a.includes(d))) erros.push('assunto sem dado específico do lead (cidade, nome, nota ou avaliações)');
  if (/^presenca digital para/.test(a)) erros.push('assunto no padrão repetitivo "Presença digital para"');
  if (ASSUNTO_SITE_EXISTE_RE.test(o.assunto)) erros.push('assunto sugere que a empresa já tem site');
  erros.push(...checarFatos(o.assunto, L).map((e) => 'assunto ' + e));
  erros.push(...checarAssuntoV2(o.assunto, L));
}
if (erros.length) {
  return [{ json: { ...out, ok: false, tipo_falha: 'schema', erro: 'schema inválido: ' + erros.join('; '), raw: String(p.raw).slice(0, 3000) } }];
}
return [{ json: { ...out, ok: true, candidatos: cands.slice(0, CONFIG.maxCandidatosEmail),
                  assunto: o.assunto.trim(), corpo: o.corpo.trim(), assunto_corrigido: assuntoCorrigido } }];
