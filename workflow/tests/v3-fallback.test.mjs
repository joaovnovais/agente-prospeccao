// Pacote v3-fallback (pedido do João, 07/12): "nota 5" corrigida para "nota 5,0" antes de validar e texto fixo (sem IA)
// quando a IA falha nas 3 tentativas dos toques 1, 2 e 3 da v3. Offline, nomes e cidades fictícios.
// Uso: node workflow/tests/v3-fallback.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const CONFIG = JSON.parse(readFileSync(`${R}/config.json`, 'utf8'));
const LIB = readFileSync(`${R}/code/_lib.js`, 'utf8');
const lib = new Function('CONFIG', LIB + '; return { diagnosticoV3, assuntoV3, checarCorpoV3, checarCorpoFollowupV3, corrigirNotaInteira, textoFixoV3, textoFixoFollowupV3 };')(CONFIG);
const rodar = (file, { input = [], nodes = {} } = {}) => new Function('$input', '$', '$getWorkflowStaticData', 'CONFIG', LIB + '\n' + readFileSync(`${R}/code/${file}`, 'utf8'))(
  { first: () => input[0], all: () => input },
  (n) => { if (!(n in nodes)) throw new Error(`Node '${n}' hasn't been executed`); return { first: () => nodes[n][0], all: () => nodes[n] }; },
  () => ({}), CONFIG)[0].json;
let falhas = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) falhas++; };
const ia = (obj) => ({ model: 'teste', choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }] });
const MAX = CONFIG.maxTentativasIA;

// Fictícios: autoescola sem ramo (nota 5,0 com 81 avaliações), oficina com comparação, loja B sem telefone.
const auto = { id: 'F1', nome: 'Centro Exemplo Condutores', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'autoescola', tipo_google: 'Instituição educacional',
  tipos_google: ['educational_institution'], rating: 5.0, total_avaliacoes: 81, telefone: '1', fila: { modo: 'texto', email: 'a@exemplo.com' } };
auto.diag = lib.diagnosticoV3({ ...auto }, { n: 14, n_nota: 12, soma_aval: 1453, soma_nota: 45.3 });
const ofi = { id: 'F2', nome: 'Oficina Aurora Teste', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'oficina_mecanica', tipo_google: 'Oficina mecânica',
  tipos_google: ['car_repair'], rating: 4.2, total_avaliacoes: 8, telefone: '(00) 0000-0000', fila: { modo: 'texto', email: 'o@exemplo.com' } };
ofi.diag = lib.diagnosticoV3({ ...ofi }, { n: 11, n_nota: 11, soma_nota: 4.2 + 10 * 4.7, soma_aval: 8 + 10 * 60 });
const loja = { id: 'F3', nome: 'Boutique Lírio Fictícia', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'varejo_local', tipo_google: 'Loja de roupas',
  tipos_google: ['clothing_store'], rating: 4.9, total_avaliacoes: 30, telefone: null, fila: { modo: 'texto', email: 'l@exemplo.com' } };
loja.diag = lib.diagnosticoV3({ ...loja }, { n: 6, n_nota: 6, soma_nota: 6 * 4.8, soma_aval: 30 + 5 * 20 });
ok(auto.diag.elegivel && !auto.diag.busca && ofi.diag.elegivel && ofi.diag.compat && loja.diag.elegivel && loja.diag.versao === 'B', 'leads fictícios elegíveis à v3');

console.log('Nota sem casa decimal (item 1)');
ok(lib.corrigirNotaInteira('Vocês têm nota 5 com 81 avaliações.') === 'Vocês têm nota 5,0 com 81 avaliações.', '"nota 5" → "nota 5,0"');
ok(lib.corrigirNotaInteira('nota de 4 no Google') === 'nota de 4,0 no Google', '"nota de 4" → "nota de 4,0"');
ok(lib.corrigirNotaInteira('nota 4,8 e nota 4.8. Fim nota 5.') === 'nota 4,8 e nota 4.8. Fim nota 5,0.', 'nota com decimal fica igual; "nota 5." no fim da frase vira "5,0."');
const pedA = (tentativa, lead = auto) => ({ lead, tentativa, messages: [] });
const corpoNota5 = 'Olá! Analisei o perfil da Centro Exemplo Condutores no Google. Vocês têm nota 5 com 81 avaliações. '
  + `Encontrei ${auto.diag.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
const vNota = rodar('b_validar_ia.js', { input: [{ json: ia({ assunto: 'x', corpo: corpoNota5 }) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(1) }] } });
ok(vNota.ok && /nota 5,0 com 81/.test(vNota.corpo) && !vNota.texto_fallback, 'toque 1: "nota 5" da IA é corrigida e aprovada (sem texto fixo)' + (vNota.ok ? '' : ' → ' + vNota.erro));

console.log('Toque 1: texto fixo na 3ª falha (item 2)');
const ruim = { assunto: 'x', corpo: 'Olá! Texto curto demais.' };
const v1 = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(1) }] } });
ok(!v1.ok && !v1.texto_fallback, '1ª tentativa reprovada → retry normal (sem texto fixo)');
const v3 = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX) }] } });
ok(v3.ok && v3.texto_fallback === true && v3.versao_copy === 'v3' && v3.assunto === lib.assuntoV3(auto, auto.diag), `${MAX}ª reprovada → texto fixo aprovado, assunto v3`);
ok(/^Olá! Analisei o perfil da Centro Exemplo Condutores no Google. Vocês têm nota 5,0 com 81 avaliações\. Encontrei \d pontos que podem fazer o cliente escolher o concorrente\. Posso te mandar\?$/.test(v3.corpo),
  'sem ramo: "Analisei o perfil…", frase da nota, frase fixa e pergunta → ' + v3.corpo);
ok(/Texto curto|palavras/.test(v3.erro_ia || ''), 'motivo da IA guardado em erro_ia');
const vParse = rodar('b_validar_ia.js', { input: [{ json: ia('desculpe, não consigo') }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX) }] } });
ok(vParse.ok && vParse.texto_fallback === true, 'resposta sem JSON na última tentativa → texto fixo');
const vOfi = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX, ofi) }] } });
ok(vOfi.ok && /^Olá! Comparei o perfil da Oficina Aurora Teste no Google com outros 10 negócios de .+ em Vila Exemplo\. Encontrei 3 pontos/.test(vOfi.corpo),
  'com comparação: abertura de comparação (sem nota: só 8 avaliações) → ' + vOfi.corpo);
const vLoja = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX, loja) }] } });
ok(vLoja.ok && vLoja.texto_fallback === true, 'loja (B): texto fixo aprovado' + (vLoja.ok ? '' : ' → ' + vLoja.erro));
for (const [lead, nome] of [[auto, 'autoescola'], [ofi, 'oficina'], [loja, 'loja']]) {
  const e = lib.checarCorpoV3(lib.textoFixoV3(lead, lead.diag), lead, lead.diag);
  ok(!e.length, `texto fixo do toque 1 passa no validador (${nome})` + (e.length ? ' → ' + e.join('; ') : ''));
}
const fb = { ...auto, fila: { modo: 'fallback' } };
const vFb = rodar('b_validar_ia.js', { input: [{ json: ia('sem json') }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX, fb) }] } });
ok(!vFb.ok, 'modo fallback (sem e-mail confirmado) e sem candidatos → sem texto fixo, segue a falha');
const quebrado = { ...loja, diag: { ...loja.diag, compat: true, outros: 3, busca: 'roupa', categoria: 'agendamento de consultas e serviços' } };
const vQ = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX, quebrado) }] } }); // categoria de serviço numa loja (B): o fixo reprova
ok(!vQ.ok && /texto fixo também reprovado/.test(vQ.erro), 'texto fixo reprovado → falha segue para a revisão manual, com os dois motivos');
const v2lead = { ...auto, diag: { ...auto.diag, elegivel: false } };
const vV2 = rodar('b_validar_ia.js', { input: [{ json: ia(ruim) }], nodes: { 'Pedido IA - e-mail': [{ json: pedA(MAX, v2lead) }] } });
ok(!vV2.ok && !vV2.texto_fallback, 'copy v2: sem texto fixo (só v3)');

console.log('Toques 2 e 3: texto fixo na 3ª falha (item 2)');
const t1 = { versao_copy: 'v3' };
const casos = [[ofi, 'oficina (1º ponto: avaliações)'], [auto, 'autoescola (1º ponto: categoria)'], [loja, 'loja (1º ponto: telefone)'],
  [{ ...ofi, rating: 4.1, total_avaliacoes: 70, diag: lib.diagnosticoV3({ ...ofi, rating: 4.1, total_avaliacoes: 70 }, { n: 11, n_nota: 11, soma_nota: 4.1 + 10 * 4.7, soma_aval: 70 + 10 * 60 }) }, 'oficina (1º ponto: nota)']];
for (const [lead, nome] of casos) {
  const diag = { n: lead.diag.n, pontos: lead.diag.pontos, outros: lead.diag.outros, versao: lead.diag.versao };
  const inicial = { ...t1, diagnostico: diag };
  const primeiro = 'Olá! ' + lib.textoFixoV3(lead, lead.diag).slice(5);
  for (const toque of [2, 3]) {
    const it = { lead, toque, anteriores: toque === 2 ? [primeiro] : [primeiro, lib.textoFixoFollowupV3(lead, 2, diag)], inicial };
    const r = rodar('f_validar_ia.js', { input: [{ json: ia('{"corpo": "curto"}') }], nodes: { 'FU: pedido IA': [{ json: { tentativa: MAX, messages: [] } }], 'FU: loop': [{ json: it }] } });
    ok(r.ok && r.texto_fallback === true, `toque ${toque} fixo aprovado — ${nome}` + (r.ok ? '' : ' → ' + r.erro));
  }
}
ok(lib.textoFixoFollowupV3(ofi, 2, { n: 2, pontos: ofi.diag.pontos }).includes('O outro ponto é') && lib.textoFixoFollowupV3(ofi, 3, { n: 2 }).includes('o outro ponto'), 'concordância: resta 1 → "o outro ponto"');
const itNorm = { lead: ofi, toque: 2, anteriores: ['x'], inicial: { ...t1, diagnostico: { n: 3, pontos: ofi.diag.pontos, outros: 10, versao: 'A' } } };
ok(!rodar('f_validar_ia.js', { input: [{ json: ia('{"corpo": "curto"}') }], nodes: { 'FU: pedido IA': [{ json: { tentativa: 1, messages: [] } }], 'FU: loop': [{ json: itNorm }] } }).ok, 'toque 2: 1ª tentativa reprovada → retry normal');
const itV2 = { ...itNorm, inicial: { versao_copy: 'v2', assunto: 'x' } };
ok(!rodar('f_validar_ia.js', { input: [{ json: ia('{"corpo": "curto"}') }], nodes: { 'FU: pedido IA': [{ json: { tentativa: MAX, messages: [] } }], 'FU: loop': [{ json: itV2 }] } }).texto_fallback, 'follow-up da v2: sem texto fixo');

console.log('Marcação e watchdog (item 2)');
const base = { assunto: 'a', texto: 't', destino: 'd', email_real: 'e', teste: false, lead: ofi };
const env = (fix) => rodar('b_resultado_envio.js', { input: [{ json: { messageId: '<m@x>' } }], nodes: { 'Montar e-mail final': [{ json: base }], 'Upsert contato': [{ json: { id: 'C' } }],
  'Validar resposta IA - e-mail': [{ json: { texto_fallback: fix } }] } });
ok(env(true).envio.texto_fallback === true && env(undefined).envio.texto_fallback === false && /texto fixo/.test(env(true).trello_desc), 'toque 1: envio grava texto_fallback e o card do Trello avisa');
const it2 = { lead: ofi, toque: 2, pai: { id: 'P' }, inicial: { contato_id: 'C' }, estagio: 'ligado' };
const fr = (fix) => rodar('f_resultado.js', { input: [{ json: { statusCode: 200, body: { id: 'g', threadId: 't' } } }], nodes: { 'FU: loop': [{ json: it2 }], 'FU: pode enviar?': [{ json: { assunto: 'a', texto: 't' } }], 'FU: validar texto': [{ json: { texto_fallback: fix } }] } });
ok(fr(true).envio.texto_fallback === true && fr(false).envio.texto_fallback === false, 'follow-up: envio grava texto_fallback');
const wd = JSON.parse(readFileSync(`${R}/dist/novax-robson-watchdog.json`, 'utf8'));
const nf = wd.nodes.find((n) => n.name === 'W: textos fixos');
ok(nf && /texto_fallback=is\.true/.test(nf.parameters.url) && nf.executeOnce === true && wd.connections['W: textos fixos'].main[0][0].node === 'Montar resumo', 'watchdog consulta os textos fixos antes do resumo');
ok(/Textos fixos/.test(readFileSync(`${R}/code/w_resumo.js`, 'utf8')), 'resumo do watchdog mostra a contagem de textos fixos');
ok(/texto_fallback boolean not null default false/.test(readFileSync(`${R}/../supabase/012_texto_fallback.sql`, 'utf8')), 'migration 012 cria a coluna com default false');

console.log(`\nfalhas: ${falhas}`); process.exit(falhas ? 1 : 0);
