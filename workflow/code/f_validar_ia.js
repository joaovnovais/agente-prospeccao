// Mesmos guardas do envio frio (parse/recusa, fatos, elogio, acento) + regras do follow-up (checarCorpoFollowup).
const ped = $('FU: pedido IA').first().json;
const it = $('FU: loop').first().json;
const p = parseRespostaIA($input.first().json);
const out = { tentativa: ped.tentativa, messages: ped.messages, modelo: $input.first().json.model || null };
// 05/12 (oferta v3): toque 1 na v3 → regras próprias dos toques 2/3 (1º ponto com o dado real; despedida).
const diag = it.inicial && it.inicial.versao_copy === 'v3' ? it.inicial.diagnostico : null;
// 07/12 (pacote v3-fallback): na última tentativa reprovada de um toque 2/3 da v3, texto fixo (sem IA) com os dados do
// diagnóstico, pelo mesmo validador. Se o fixo também reprovar, a falha original segue para o registro/revisão, como antes.
const fixo = (falha) => {
  if (ped.tentativa < CONFIG.maxTentativasIA || !diag || !(diag.pontos || []).length) return falha;
  const corpo = textoFixoFollowupV3(it.lead, it.toque, diag);
  const e = checarCorpoFollowupV3(corpo, it.lead, it.toque, diag, it.anteriores);
  if (e.length) return { ...falha, erro: `${falha.erro} | texto fixo também reprovado: ${e.join('; ')}` };
  return { ...out, ok: true, corpo, texto_fallback: true, erro_ia: String(falha.erro || '').slice(0, 500) };
};
if (!p.ok) return [{ json: fixo({ ...out, ok: false, tipo_falha: p.tipo_falha, erro: p.erro, raw: String(p.raw).slice(0, 3000) }) }];
// 07/12: "nota 5" vira "nota 5,0" antes de validar.
const corpo = typeof (p.obj || {}).corpo === 'string' ? corrigirNotaInteira(p.obj.corpo.trim()) : '';
const erros = !corpo ? ['corpo ausente'] : diag ? checarCorpoFollowupV3(corpo, it.lead, it.toque, diag, it.anteriores)
  : checarCorpoFollowup(corpo, it.lead, it.toque, it.anteriores);
if (erros.length) return [{ json: fixo({ ...out, ok: false, tipo_falha: 'schema', erro: 'texto inválido: ' + erros.join('; '), raw: String(p.raw).slice(0, 3000) }) }];
return [{ json: { ...out, ok: true, corpo } }];
