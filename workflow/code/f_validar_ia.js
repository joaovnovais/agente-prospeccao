// Mesmos guardas do envio frio (parse/recusa, fatos, elogio, acento) + regras do follow-up (checarCorpoFollowup).
const ped = $('FU: pedido IA').first().json;
const it = $('FU: loop').first().json;
const p = parseRespostaIA($input.first().json);
const out = { tentativa: ped.tentativa, messages: ped.messages, modelo: $input.first().json.model || null };
if (!p.ok) return [{ json: { ...out, ok: false, tipo_falha: p.tipo_falha, erro: p.erro, raw: String(p.raw).slice(0, 3000) } }];
const corpo = typeof (p.obj || {}).corpo === 'string' ? p.obj.corpo.trim() : '';
// 05/12 (oferta v3): toque 1 na v3 → regras próprias dos toques 2/3 (1º ponto com o dado real; despedida).
const diag = it.inicial && it.inicial.versao_copy === 'v3' ? it.inicial.diagnostico : null;
const erros = !corpo ? ['corpo ausente'] : diag ? checarCorpoFollowupV3(corpo, it.lead, it.toque, diag, it.anteriores)
  : checarCorpoFollowup(corpo, it.lead, it.toque, it.anteriores);
if (erros.length) return [{ json: { ...out, ok: false, tipo_falha: 'schema', erro: 'texto inválido: ' + erros.join('; '), raw: String(p.raw).slice(0, 3000) } }];
return [{ json: { ...out, ok: true, corpo } }];
