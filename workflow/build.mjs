// Gera workflow/dist/novax-agente-prospeccao.json a partir de config.json + code/*.js.
// Uso: node workflow/build.mjs   (não contém nenhum segredo — credenciais são referenciadas por ID)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(readFileSync(join(DIR, 'config.json'), 'utf8'));
const LIB = readFileSync(join(DIR, 'code', '_lib.js'), 'utf8');
const REST = CONFIG.supabaseRest;
// Impressão digital do build (auditoria 2026-10-05): o deploy.sh confere que a versão no banco do n8n é ESTE build.
const BUILD_ID = (() => {
  // 07/10: fim de linha normalizado. Com core.autocrlf=true o mesmo commit dava IDs diferentes conforme o checkout.
  const ler = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const h = createHash('sha256').update(ler(join(DIR, 'config.json'))).update(ler(fileURLToPath(import.meta.url)));
  for (const f of readdirSync(join(DIR, 'code')).sort()) h.update(f).update(ler(join(DIR, 'code', f)));
  return h.digest('hex').slice(0, 12);
})();

// 21/10: teto de gasto da IA no lugar da trava ":free" (mesma regra do nó "Calcular limite do dia", em _lib.js).
const GASTO_IA = new Function('CONFIG', LIB + '; return gastoMaximoMensalIA(CONFIG);')(CONFIG);
if (!GASTO_IA.ok) throw new Error('config: ' + GASTO_IA.motivo);
// Robson 2.0: flags de módulo/motor validadas no build (valor inesperado nunca chega à produção).
const ESTAGIOS = ['desligado', 'sombra', 'teste', 'ligado'];
for (const [m, v] of Object.entries(CONFIG.modulos || {})) if (!ESTAGIOS.includes(v.estagio)) throw new Error(`modulos.${m}.estagio inválido: ${v.estagio}`);
if (!['v1', 'v2'].includes(CONFIG.respostas?.motor)) throw new Error('respostas.motor precisa ser "v1" ou "v2"');
const MOTOR_V1 = CONFIG.respostas.motor === 'v1';

const CRED = {
  supabase: { supabaseApi: { id: 'prspSupabase0001', name: 'Supabase - Prospeccao' } },
  openrouter: { openRouterApi: { id: 'prspOpenRouter01', name: 'OpenRouter - Prospeccao' } },
  places: { httpHeaderAuth: { id: 'prspPlacesKey001', name: 'Google Places - Prospeccao' } },
  smtp: { smtp: { id: 'prspSmtpGmail001', name: 'Gmail SMTP - Prospeccao' } },
  imap: { imap: { id: 'prspImapGmail001', name: 'Gmail IMAP - Prospeccao' } },
  gcal: { googleCalendarOAuth2Api: { id: 'prspGCalendar001', name: 'Google Calendar - Prospeccao' } },
  trello: { trelloApi: { id: 'prspTrello000001', name: 'Trello - Prospeccao' } },
  verifalia: { httpBasicAuth: { id: 'prspVerifalia001', name: 'Verifalia - Prospeccao' } },
  // 07/10 (criada pelo João na UI): só o escopo gmail.send. Usada pelo follow-up (prspFollowUp001) para enviar na mesma conversa.
  gmail: { googleOAuth2Api: { id: 'FkmazYel2pQxKksn', name: 'Gmail API - Prospeccao' } },
};

const nodes = [];
const connections = {};
const X = 240, Y = 180;

function add(name, type, typeVersion, parameters, [col, row], extra = {}) {
  if (nodes.some((n) => n.name === name)) throw new Error('nome duplicado: ' + name);
  nodes.push({ id: randomUUID(), name, type, typeVersion, position: [col * X, row * Y], parameters, ...extra });
  return name;
}
function link(from, to, out = 0) {
  if (!nodes.some((n) => n.name === from)) throw new Error('link de nó inexistente: ' + from);
  if (!nodes.some((n) => n.name === to)) throw new Error('link para nó inexistente: ' + to);
  connections[from] ??= { main: [] };
  while (connections[from].main.length <= out) connections[from].main.push([]);
  connections[from].main[out].push({ node: to, type: 'main', index: 0 });
}
const chain = (...names) => names.slice(1).forEach((n, i) => link(names[i], n));

// ---------- fábricas de nós ----------
function code(name, file, pos, pre = '') {
  const src = readFileSync(join(DIR, 'code', file), 'utf8');
  const jsCode = `// ⚠ Gerado por workflow/build.mjs — edite o repo (config.json / code/${file}) e reimporte. build: ${BUILD_ID}\n` +
    `const CONFIG = ${JSON.stringify(CONFIG)};\n${pre}\n${LIB}\n${src}`;
  return add(name, 'n8n-nodes-base.code', 2, { mode: 'runOnceForAllItems', jsCode }, pos);
}
function http(name, pos, { method = 'GET', url, cred, credType, body, query, headers, timeout = 30000, always = false, soft = false, intervaloMs = 0, retry = false, completa = false }) {
  const p = { method, url: url.includes('{{') && !url.startsWith('=') ? '=' + url : url, options: { timeout } };
  // Uma requisição por vez com pausa entre elas (rajadas de consulta SMTP fazem o Gmail segurar o IP: 141 timeouts/258 consultas).
  if (intervaloMs) p.options.batching = { batch: { batchSize: 1, batchInterval: intervaloMs } };
  // 26/10: resposta completa (statusCode) sem erro em 4xx/5xx, para distinguir 200/202/402 da Verifalia no código.
  if (completa) p.options.response = { response: { fullResponse: true, neverError: true } };
  if (cred === 'places' || cred === 'verifalia') Object.assign(p, { authentication: 'genericCredentialType', genericAuthType: Object.keys(CRED[cred])[0] });
  else if (credType) Object.assign(p, { authentication: 'predefinedCredentialType', nodeCredentialType: credType });
  if (query) Object.assign(p, { sendQuery: true, queryParameters: { parameters: Object.entries(query).map(([name, value]) => ({ name, value })) } });
  if (headers) Object.assign(p, { sendHeaders: true, headerParameters: { parameters: Object.entries(headers).map(([name, value]) => ({ name, value })) } });
  if (body) Object.assign(p, { sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: body });
  const extra = {};
  if (cred) extra.credentials = CRED[cred];
  if (always) extra.alwaysOutputData = true;
  if (soft) extra.onError = 'continueRegularOutput';
  if (retry) Object.assign(extra, { retryOnFail: true, maxTries: 3, waitBetweenTries: 3000 });
  return add(name, 'n8n-nodes-base.httpRequest', 4.2, p, pos, extra);
}
// 03/11: todo nó do Supabase tenta 3 vezes (3 s entre elas). Em 03/11 um EHOSTUNREACH de ~2 s numa reserva derrubou a
// execução das 09:30 inteira (#602: 0 envios, com 1 contato já confirmado).
const supa = (name, pos, o) => http(name, pos, { ...o, url: REST + o.path, cred: 'supabase', credType: 'supabaseApi', retry: o.retry ?? true,
  headers: { Prefer: o.prefer || 'return=representation', ...(o.headers || {}) }, always: o.always ?? true });
// Reserva de cota/orçamento que ainda falha depois das tentativas segue adiante sem "ok" → cai no ramo "sem cota/orçamento"
// do IF seguinte (fechado: nada é consultado sem reserva). O dia termina limpo e os já confirmados continuam sendo enviados.
const reserva = (name, pos, o) => supa(name, pos, { ...o, soft: true });
function iff(name, expr, pos) {
  return add(name, 'n8n-nodes-base.if', 2.2, {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: randomUUID(), leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    },
    looseTypeValidation: true,
    options: {},
  }, pos);
}
const noop = (name, pos) => add(name, 'n8n-nodes-base.noOp', 1, {}, pos);
const wait = (name, amountExpr, pos) => add(name, 'n8n-nodes-base.wait', 1.1, { resume: 'timeInterval', amount: amountExpr, unit: 'seconds' }, pos, { webhookId: randomUUID() });
const loop = (name, pos) => add(name, 'n8n-nodes-base.splitInBatches', 3, { batchSize: 1, options: {} }, pos);
const schedule = (name, cron, pos) => add(name, 'n8n-nodes-base.scheduleTrigger', 1.2, { rule: { interval: [{ field: 'cronExpression', expression: cron }] } }, pos);
function smtp(name, ref, pos) {
  return add(name, 'n8n-nodes-base.emailSend', 2.1, {
    fromEmail: `${CONFIG.remetente.nome} <${CONFIG.remetente.email}>`,
    toEmail: `={{ $('${ref}').first().json.destino }}`,
    subject: `={{ $('${ref}').first().json.assunto }}`,
    emailFormat: 'both',
    text: `={{ $('${ref}').first().json.texto }}`,
    html: `={{ $('${ref}').first().json.html }}`,
    options: { appendAttribution: false, replyTo: CONFIG.remetente.email },
  }, pos, { credentials: CRED.smtp, onError: 'continueRegularOutput' });
}
const openrouter = (name, pedido, pos) => http(name, pos, {
  method: 'POST', url: CONFIG.openRouterUrl, cred: 'openrouter', credType: 'openRouterApi', timeout: 90000, soft: true,
  headers: { 'HTTP-Referer': 'https://novax.ia.br', 'X-Title': 'NOVAX - Agente de Prospeccao' },
  body: `={{ JSON.stringify({ models: ${JSON.stringify(CONFIG.modelos)}, messages: $('${pedido}').first().json.messages, temperature: 0.4, max_tokens: ${CONFIG.maxTokensIA}, reasoning: { enabled: false }, provider: { data_collection: 'deny' } }) }}`,
});
const reservarIA = (name, pos) => reserva(name, pos, { method: 'POST', path: '/rpc/prospeccao_reservar_cota',
  body: `={{ JSON.stringify({ p_servico: 'openrouter', p_limite: ${CONFIG.limiteDiarioOpenRouter} }) }}` });

// Cauda comum B/C: grava envio (se houver) → atualiza lead → Trello (mover ou criar) → salva id do card.
function cauda(sfx, saida, row, fimLoop, depoisTrello, antes = null, depoisCard = depoisTrello) {
  const S = `$('${saida}').first().json`;
  const regQ = iff(`Registrar envio? ${sfx}`, `!!${S}.envio`, [1, row]);
  const reg = supa(`Registrar envio ${sfx}`, [2, row - 0.5], { method: 'POST', path: '/prospeccao_envios', body: `={{ JSON.stringify(${S}.envio) }}` });
  const upd = supa(`Atualizar lead ${sfx}`, [3, row], { method: 'PATCH', path: `/prospeccao_leads?id=eq.{{ ${S}.lead.id }}`, body: `={{ JSON.stringify(${S}.lead_patch) }}` });
  const trQ = iff(`Registrar no Trello? ${sfx}`, `!!${S}.trello_lista`, [4, row]);
  const cardQ = iff(`Tem card? ${sfx}`, `!!${S}.lead.trello_card_id`, [5, row]);
  const mover = add(`Trello - mover card ${sfx}`, 'n8n-nodes-base.trello', 1, {
    resource: 'card', operation: 'update',
    id: { __rl: true, value: `={{ ${S}.lead.trello_card_id }}`, mode: 'id' },
    updateFields: { idList: `={{ ${S}.trello_lista }}` },
  }, [6, row - 0.5], { credentials: CRED.trello, onError: 'continueRegularOutput' });
  const criar = add(`Trello - criar card ${sfx}`, 'n8n-nodes-base.trello', 1, {
    resource: 'card', operation: 'create',
    listId: `={{ ${S}.trello_lista }}`, name: `={{ ${S}.trello_nome }}`, description: `={{ ${S}.trello_desc || '' }}`,
    additionalFields: { pos: 'top' },
  }, [6, row + 0.5], { credentials: CRED.trello, onError: 'continueRegularOutput' });
  const salvar = supa(`Salvar card no lead ${sfx}`, [7, row], { method: 'PATCH', path: `/prospeccao_leads?id=eq.{{ ${S}.lead.id }}`,
    body: `={{ JSON.stringify({ trello_card_id: $json.id || ${S}.lead.trello_card_id || null }) }}` });
  if (antes) chain(saida, antes, regQ); else chain(saida, regQ);
  link(regQ, reg, 0); link(regQ, upd, 1); link(reg, upd);
  chain(upd, trQ); link(trQ, cardQ, 0); link(trQ, depoisTrello, 1);
  link(cardQ, mover, 0); link(cardQ, criar, 1); link(mover, salvar); link(criar, salvar); link(salvar, depoisCard);
  return fimLoop;
}

// ====================== TESTE MANUAL ======================
add('Teste manual', 'n8n-nodes-base.manualTrigger', 1, {}, [0, -3]);
code('Roteador de teste', '_roteador.js', [1, -3]);
iff('Teste: captação?', `$json.etapa === 'captacao'`, [2, -3]);
iff('Teste: envio?', `$json.etapa === 'envio'`, [3, -3]);
code('Resposta simulada', 't_resposta_simulada.js', [4, -3]);
chain('Teste manual', 'Roteador de teste', 'Teste: captação?');
link('Teste: captação?', 'Teste: envio?', 1);
link('Teste: envio?', 'Resposta simulada', 1);

// ====================== A. CAPTAÇÃO SEMANAL (passos 1-2) ======================
schedule('Semanal - Captação', '0 7 * * 1', [0, 0]);
supa('Buscar taxa de resposta', [1, 0], { path: '/prospeccao_taxa_resposta?select=*' });
code('Montar buscas da semana', 'a_montar_buscas.js', [2, 0]);
// Paginação (07/10): onda 1 = página 1 de cada busca; ondas 2 e 3 = próxima página só das buscas produtivas
// (a_proxima_pagina.js), dentro de limitePlacesPorExecucao. Cada página reserva 1 chamada na cota mensal (RPC).
// O field mask precisa pedir "nextPageToken": sem isso o Places nunca devolve o token (0 de 38 buscas até 05/10).
const TETO_PLACES = Math.min(CONFIG.limiteMensalPlaces, CONFIG.tetoMensalPlaces || CONFIG.limiteMensalPlaces);
const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus,places.primaryType,places.primaryTypeDisplayName,places.types,places.regularOpeningHours,places.photos,nextPageToken';
// 05/12 (oferta v3): horário (Enterprise) e fotos (Pro) não mudam a faixa de preço da Text Search: nota, avaliações,
// telefone e site já cobram Enterprise (cobrança pela faixa mais alta pedida; doc oficial de uso e cobrança do Places).
// A estrutura tem sempre 3 ondas; quem liga/desliga é CONFIG.paginacao.paginasMax em tempo de execução (a_proxima_pagina.js):
// com 1, "Próxima página (p2)" devolve { fim: true } e o fluxo vai direto ao resumo. Ligar = só mudar o config.
const PAGINAS = 3;
const sfxPag = (k) => (k === 1 ? '' : ` (p${k})`);
const ONDAS = Array.from({ length: PAGINAS }, (_, i) => i + 1).map((k) => ({
  origem: k === 1 ? 'Montar buscas da semana' : `Próxima página${sfxPag(k)}`,
  haPagina: `Há página ${k}?`,
  reservar: `Reservar cota Places${sfxPag(k)}`, cotaOk: `Cota Places ok?${sfxPag(k)}`, places: `Places - Text Search${sfxPag(k)}`,
  filtro: `Filtrar sem site + exclusões${sfxPag(k)}`, haLeads: `Há leads novos?${sfxPag(k)}`, upsert: `Upsert leads${sfxPag(k)}`,
}));
noop('Cota Places esgotada', [5, 1]);
ONDAS.forEach((o, i) => {
  const k = i + 1, y = i * 2;
  if (k > 1) {
    code(o.origem, 'a_proxima_pagina.js', [9.5, y - 1],
      `const FILTRO = '${ONDAS[i - 1].filtro}'; const PROXIMA = ${k}; const PLACES = ${JSON.stringify(ONDAS.slice(0, i).map((w) => w.places))};`);
    iff(o.haPagina, '$json.fim !== true', [10.5, y - 1]);
  }
  reserva(o.reservar, [3, y], { method: 'POST', path: '/rpc/prospeccao_reservar_cota',
    body: `={{ JSON.stringify({ p_servico: 'google_places', p_limite: ${TETO_PLACES} }) }}` });
  iff(o.cotaOk, '$json.ok === true', [4, y]);
  http(o.places, [5, y], {
    method: 'POST', url: 'https://places.googleapis.com/v1/places:searchText', cred: 'places', soft: true,
    headers: { 'X-Goog-FieldMask': FIELD_MASK },
    // Página seguinte: mesmos parâmetros + pageToken (exigência da API).
    body: `={{ JSON.stringify(Object.assign({ textQuery: $('${o.origem}').item.json.textQuery, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20 }, $('${o.origem}').item.json.pageToken ? { pageToken: $('${o.origem}').item.json.pageToken } : {})) }}`,
  });
  code(o.filtro, 'a_filtrar_places.js', [6, y], `const ORIGEM_BUSCA = '${o.origem}';`);
  iff(o.haLeads, '$json.total > 0', [7, y]);
  // Sempre devolve item (always): o fluxo segue para a próxima página/resumo mesmo se todo lead já existia.
  supa(o.upsert, [8, y], { method: 'POST', path: '/prospeccao_leads?on_conflict=place_id',
    prefer: 'resolution=ignore-duplicates,return=representation', body: `={{ JSON.stringify($('${o.filtro}').first().json.rows) }}`, always: true });
});
code('Resumo captação', 'a_resumo.js', [12, 0], `const ONDAS = ${JSON.stringify(ONDAS.map(({ filtro, upsert, places }) => ({ filtro, upsert, places })))};`);
chain('Semanal - Captação', 'Buscar taxa de resposta', 'Montar buscas da semana', ONDAS[0].reservar, ONDAS[0].cotaOk);
ONDAS.forEach((o, i) => {
  const seguinte = ONDAS[i + 1] ? ONDAS[i + 1].origem : 'Resumo captação';
  if (i > 0) { link(o.origem, o.haPagina); link(o.haPagina, o.reservar, 0); link(o.haPagina, 'Resumo captação', 1); link(o.reservar, o.cotaOk); }
  link(o.cotaOk, o.places, 0); link(o.cotaOk, 'Cota Places esgotada', 1);
  chain(o.places, o.filtro, o.haLeads);
  link(o.haLeads, o.upsert, 0); link(o.haLeads, seguinte, 1); link(o.upsert, seguinte);
});
link('Teste: captação?', 'Buscar taxa de resposta', 0);

// ====================== B. ENVIO DIÁRIO (passos 3-5, 8) ======================
// Fase 1 (sem IA): Reacher verifica as variações do nome. Fase 2: fila = leads com e-mail confirmado
// (IA só escreve o texto) + fallback (IA sugere e-mails alternativos) com a cota que sobrar.
schedule('Diário - Envio', '30 9 * * 1-5', [0, 4]);
supa('Status envios (dia)', [1, 4], { path: '/prospeccao_status_envio?select=*' });
code('Calcular limite do dia', 'b_limite_dia.js', [2, 4]);

// 28/10: fila priorizada pela taxa de e-mail confirmado do nicho (view da migration 008, suavizada pela média geral).
supa('Buscar leads p/ verificação', [3, 2.4], { path: '/prospeccao_fila_verificacao?select=*&order=taxa_nicho.desc,updated_at.asc,id.asc&limit={{ $json.loteVerificacao }}' });
iff('Há leads p/ verificar?', '!!$json.id', [4, 2.4]);
loop('Loop verificação', [5, 2.4]);
code('Variações do nome', 'b_variacoes.js', [6, 2.4]);
iff('Tem variação?', '!!$json.email', [7, 2.4]);
// 26/10: Verifalia no lugar do Reacher (calibração 16/17 safe = Deliverable; Hotmail/Outlook/Yahoo 14/16). Só o endereço vai
// na chamada, retenção de 5 min. POST espera até 30 s; se voltar 202 (ainda em andamento), o GET seguinte espera mais 30 s.
// O GET roda para todo item (o n8n não pula item no HTTP); para job já concluído ele só relê o resultado, sem gastar crédito.
// "Verifalia → resultado" devolve o formato do Reacher ({ input, is_reachable }) que os nós seguintes já usam.
const SEG_VERIFALIA = CONFIG.verifaliaEsperaMs / 1000;
function verifalia(sfx, entrada, [col, row]) {
  const post = http(`Verifalia - ${sfx}`, [col, row], { method: 'POST', url: `${CONFIG.verifaliaUrl}?waitTime=${CONFIG.verifaliaEsperaMs}`,
    cred: 'verifalia', timeout: CONFIG.verifaliaEsperaMs + 15000, soft: true, completa: true, intervaloMs: CONFIG.verifaliaIntervaloMs,
    body: `={{ JSON.stringify({ entries: [{ inputData: $json.email }], quality: 'Standard', retention: '0:5:0' }) }}` });
  const espera = http(`Verifalia - aguardar (${sfx})`, [col + 0.5, row - 0.4], { cred: 'verifalia', timeout: CONFIG.verifaliaEsperaMs + 15000,
    soft: true, completa: true, intervaloMs: CONFIG.verifaliaIntervaloMs,
    url: `=${CONFIG.verifaliaUrl}/{{ ($json.body && $json.body.overview && $json.body.overview.id) || 'sem-job' }}?waitTime=${CONFIG.verifaliaEsperaMs}` });
  const res = code(`Verifalia → resultado (${sfx})`, 'b_verifalia.js', [col + 1, row - 0.4],
    `const VERIFALIA_POST = ${JSON.stringify(post)}; const VERIFALIA_ENTRADA = ${JSON.stringify(entrada)}; // espera ${SEG_VERIFALIA} s`);
  chain(post, espera, res);
  return [post, res];
}
const [VF_VAR, VF_VAR_RES] = verifalia('variações do nome', 'Variações reservadas', [8, 2]);
code('Resultado verificação (código)', 'b_resultado_verificacao.js', [9, 2.4]);
// 402 = créditos do dia acabaram na Verifalia: mesmo caminho de "sem orçamento" (encerra a verificação do dia, sem fallback).
iff('Verifalia sem créditos? (variações)', '$json.semCreditos === true', [9.5, 1.6]);
iff('Reacher travou?', '$json.disjuntor === true', [10, 1.6]);
// 09/10: orçamento GLOBAL do Reacher (migration 007; teto diário fixo na função do Supabase, vale para toda origem).
// Cada lote é reservado ANTES de consultar; sem orçamento, nada é consultado.
const reservarReacher = (name, pos, qtdExpr, origem) => reserva(name, pos, { method: 'POST', path: '/rpc/prospeccao_reservar_reacher',
  body: `={{ JSON.stringify({ p_qtd: ${qtdExpr}, p_origem: '${origem}' }) }}` });
// 26/10: mesmo orçamento (teto 25/dia = grátis da Verifalia), origem "verifalia:*". O disjuntor segue "robson:disjuntor" (watchdog).
// 28/10: 1 crédito por variação; a verificação do lead para no 1º e-mail confirmado ("Próxima variação" volta para cá).
reservarReacher('Reservar Reacher (variações)', [7.5, 1.6], '1', 'verifalia:variacoes');
iff('Reacher liberado? (variações)', '$json.ok === true', [8, 1.2]);
code('Variações reservadas', 'b_variacoes_reservadas.js', [8.5, 1.2]);
code('Sem orçamento Reacher', 'b_sem_orcamento_reacher.js', [9, 0.8]);
// Disjuntor registrado no Supabase: o watchdog das 10:15 avisa "Reacher travou".
supa('Registrar disjuntor', [11, 1.2], { method: 'POST', path: '/prospeccao_reacher_reservas',
  // 05/12: o motivo vai na origem (robson:disjuntor:autenticacao|creditos|erros) para o watchdog dizer a causa real.
  body: `={{ JSON.stringify({ origem: 'robson:disjuntor:' + ($json.motivoDisjuntor || 'erros'), qtd: 0, ok: false }) }}` });
iff('Próxima variação?', '$json.proxima === true', [10, 2]);
code('Próxima variação', 'b_proxima_variacao.js', [9, 1.9]);
iff('E-mail do nome confirmado?', '$json.safe === true', [10, 2.4]);
wait('Pausa entre verificações', CONFIG.pausaEntreVerificacoesSeg, [13, 2.4]);
supa('Salvar contato verificado', [11, 2], { method: 'POST', path: '/prospeccao_contatos?on_conflict=email',
  prefer: 'resolution=merge-duplicates,return=representation',
  body: `={{ JSON.stringify({ lead_id: $json.lead.id, email: $json.email, origem: 'codigo_nome', reacher_status: 'safe', reacher_raw: $json.reacher, verificado_em: new Date().toISOString() }) }}` });
supa('Marcar verificação (lead)', [12, 2.4], { method: 'PATCH',
  path: `/prospeccao_leads?id=eq.{{ $('Resultado verificação (código)').first().json.lead.id }}`,
  // 05/12: patch montado em b_resultado_verificacao.js (unknown volta uma vez; no 2º, sem_email).
  body: `={{ JSON.stringify($('Resultado verificação (código)').first().json.patch) }}` });
code('Fim da verificação', 'b_resumo_verificacao.js', [6, 3.2]);
supa('Buscar fila com e-mail', [7, 3.2], { path: `/prospeccao_leads?select=*,contatos:prospeccao_contatos!inner(id,email,reacher_status,reacher_raw,bloqueado)&status=eq.novo&contatos.reacher_status=eq.safe&contatos.bloqueado=is.false&order=created_at.asc,id.asc&limit={{ $('Calcular limite do dia').first().json.lote }}` });
supa('Buscar fila fallback', [8, 3.2], { path: `/prospeccao_leads?select=*&status=eq.novo&verificacao_codigo_em=not.is.null&order=updated_at.asc,id.asc&limit={{ $('Calcular limite do dia').first().json.lote }}` });
code('Montar fila de envio', 'b_montar_fila.js', [9, 3.2]);
// 07/10: "Buscar fila fallback" recebe 1 item por lead com e-mail e rodava uma vez por item (120 itens para 30 leads).

loop('Loop leads', [4, 4]);
supa('Status envios (lead)', [5, 4], { path: '/prospeccao_status_envio?select=*' });
code('Checar limite (lead)', 'b_cabe_no_dia.js', [6, 4]);
iff('Cabe no limite?', '$json.cabe === true', [7, 4]);
// 05/12 (oferta v3): concorrência do lead na nossa base (mesmo nicho e cidade) para os pontos do diagnóstico.
supa('Buscar concorrência (lead)', [7.5, 3.6], { path: '/prospeccao_concorrencia', soft: true,
  query: { select: '*', nicho: `={{ 'eq.' + $json.lead.nicho }}`, cidade: `={{ 'eq.' + $json.lead.cidade }}` } });
code('Pedido IA - e-mail', 'b_pedido_ia.js', [8, 4]);
reservarIA('Reservar cota IA (e-mail)', [9, 4]);
iff('Cota IA ok? (e-mail)', '$json.ok === true', [10, 4]);
noop('Parar: cota IA esgotada', [11, 5]);
iff('Teto do fallback?', '$json.teto_fallback === true', [8.5, 5]);
noop('Parar: teto do fallback', [9.5, 5.6]);
openrouter('OpenRouter - gerar e-mail', 'Pedido IA - e-mail', [11, 4]);
code('Validar resposta IA - e-mail', 'b_validar_ia.js', [12, 4]);
iff('JSON válido? (e-mail)', '$json.ok === true', [13, 4]);
iff('Ainda tem tentativa? (e-mail)', `$json.tentativa < ${CONFIG.maxTentativasIA}`, [13, 6]);
wait('Pausa retry (e-mail)', 15, [12, 7]);
code('Preparar retry - e-mail', '_retry.js', [10, 7]);
code('Revisão manual (e-mail)', 'b_revisao.js', [14, 7]);
iff('E-mail já confirmado?', `!!$json.lead.fila && $json.lead.fila.modo === 'texto'`, [14, 4]);
iff('Há candidatos novos?', '!!$json.candidatos && $json.candidatos.length > 0', [14, 5.2]);
reservarReacher('Reservar Reacher (candidatos)', [14.5, 5.8], '$json.candidatos.length', 'verifalia:candidatos');
iff('Reacher liberado? (candidatos)', '$json.ok === true', [15, 5.8]);
noop('Parar: orçamento do Reacher', [15.5, 6.4]);
code('Separar candidatos', 'b_separar_candidatos.js', [15, 5.2]);
const [VF_CAND, VF_CAND_RES] = verifalia('candidatos da IA', 'Separar candidatos', [16, 5.2]);
iff('Verifalia sem créditos? (candidatos)', '$json.semCreditosLote === true', [17, 6]);
code('Escolher melhor e-mail', 'b_escolher_email.js', [17.5, 5.2]);
iff('Tem e-mail válido?', '$json.tem_email === true', [18, 5.2]);
code('Descartar lead', 'b_descarte.js', [19, 6.4]);
code('E-mail definido', 'b_email_definido.js', [18, 4]);
supa('Checar bloqueio LGPD', [19, 4], { path: '/prospeccao_contatos',
  query: { select: 'email', bloqueado: 'is.true', or: `={{ '(email.eq."' + $json.email + '",lead_id.eq.' + $json.lead.id + ')' }}` } });
code('Montar e-mail final', 'b_montar_email.js', [20, 4]);
iff('Bloqueado?', '$json.bloqueado === true', [21, 4]);
iff('Dry-run?', `${!!CONFIG.modoTeste.dryRun?.ativo} === true`, [21, 6]);
noop('Dry-run: não envia', [22, 6]);
supa('Upsert contato', [22, 4], { method: 'POST', path: '/prospeccao_contatos?on_conflict=email',
  prefer: 'resolution=merge-duplicates,return=representation',
  body: `={{ JSON.stringify({ lead_id: $json.lead.id, email: $json.email_real, origem: $json.origem || 'ia_candidato', reacher_status: $json.reacher.is_reachable, reacher_raw: $json.reacher, verificado_em: new Date().toISOString() }) }}` });
smtp('Enviar e-mail (SMTP)', 'Montar e-mail final', [23, 4]);
code('Resultado envio', 'b_resultado_envio.js', [24, 4]);
code('Saída (B)', '_saida.js', [0, 9], `const ORIGEM_FALLBACK = 'Resultado envio';`);
iff('Houve envio? (B)', `($('Saída (B)').first().json.envio || {}).status === 'enviado'`, [8, 9]);
wait('Espaçar envios', `={{ ${CONFIG.esperaEntreEnviosSeg[0]} + Math.floor(Math.random() * ${CONFIG.esperaEntreEnviosSeg[1] - CONFIG.esperaEntreEnviosSeg[0]}) }}`, [9, 9]);

chain('Diário - Envio', 'Status envios (dia)', 'Calcular limite do dia', 'Buscar leads p/ verificação', 'Há leads p/ verificar?');
link('Teste: envio?', 'Status envios (dia)', 0);
link('Há leads p/ verificar?', 'Loop verificação', 0); link('Há leads p/ verificar?', 'Fim da verificação', 1);
link('Loop verificação', 'Fim da verificação', 0); link('Loop verificação', 'Variações do nome', 1);
chain('Variações do nome', 'Tem variação?');
link('Tem variação?', 'Reservar Reacher (variações)', 0);
chain('Reservar Reacher (variações)', 'Reacher liberado? (variações)');
link('Reacher liberado? (variações)', 'Variações reservadas', 0); link('Reacher liberado? (variações)', 'Sem orçamento Reacher', 1);
link('Variações reservadas', VF_VAR); link('Sem orçamento Reacher', 'Fim da verificação'); link('Tem variação?', 'Resultado verificação (código)', 1);
chain(VF_VAR_RES, 'Resultado verificação (código)', 'Verifalia sem créditos? (variações)');
// 05/12: 402 da Verifalia (créditos acabaram antes do teto do banco) é erro da API → disjuntor (motivo "creditos").
link('Verifalia sem créditos? (variações)', 'Registrar disjuntor', 0); link('Verifalia sem créditos? (variações)', 'Reacher travou?', 1);
// Disjuntor: consulta inconclusiva → encerra a fase 1 já (sem acumular timeouts) e segue p/ a fila com o que já foi confirmado.
link('Reacher travou?', 'Registrar disjuntor', 0); link('Registrar disjuntor', 'Fim da verificação'); link('Reacher travou?', 'Próxima variação?', 1);
link('Próxima variação?', 'Próxima variação', 0); link('Próxima variação', 'Reservar Reacher (variações)'); link('Próxima variação?', 'E-mail do nome confirmado?', 1);
link('E-mail do nome confirmado?', 'Salvar contato verificado', 0); link('E-mail do nome confirmado?', 'Marcar verificação (lead)', 1);
chain('Salvar contato verificado', 'Marcar verificação (lead)', 'Pausa entre verificações', 'Loop verificação');
chain('Fim da verificação', 'Buscar fila com e-mail', 'Buscar fila fallback', 'Montar fila de envio', 'Loop leads');

link('Loop leads', 'Status envios (lead)', 1);
chain('Status envios (lead)', 'Checar limite (lead)', 'Cabe no limite?');
link('Cabe no limite?', 'Buscar concorrência (lead)', 0); link('Buscar concorrência (lead)', 'Pedido IA - e-mail'); link('Cabe no limite?', 'Loop leads', 1);
chain('Pedido IA - e-mail', 'Teto do fallback?');
link('Teto do fallback?', 'Parar: teto do fallback', 0); link('Teto do fallback?', 'Reservar cota IA (e-mail)', 1);
chain('Reservar cota IA (e-mail)', 'Cota IA ok? (e-mail)');
link('Cota IA ok? (e-mail)', 'OpenRouter - gerar e-mail', 0); link('Cota IA ok? (e-mail)', 'Parar: cota IA esgotada', 1);
chain('OpenRouter - gerar e-mail', 'Validar resposta IA - e-mail', 'JSON válido? (e-mail)');
link('JSON válido? (e-mail)', 'E-mail já confirmado?', 0); link('JSON válido? (e-mail)', 'Ainda tem tentativa? (e-mail)', 1);
link('Ainda tem tentativa? (e-mail)', 'Pausa retry (e-mail)', 0); link('Ainda tem tentativa? (e-mail)', 'Revisão manual (e-mail)', 1);
chain('Pausa retry (e-mail)', 'Preparar retry - e-mail', 'Pedido IA - e-mail');
link('E-mail já confirmado?', 'E-mail definido', 0); link('E-mail já confirmado?', 'Há candidatos novos?', 1);
link('Há candidatos novos?', 'Reservar Reacher (candidatos)', 0);
chain('Reservar Reacher (candidatos)', 'Reacher liberado? (candidatos)');
link('Reacher liberado? (candidatos)', 'Separar candidatos', 0); link('Reacher liberado? (candidatos)', 'Parar: orçamento do Reacher', 1); link('Há candidatos novos?', 'Descartar lead', 1);
chain('Separar candidatos', VF_CAND); chain(VF_CAND_RES, 'Verifalia sem créditos? (candidatos)');
link('Verifalia sem créditos? (candidatos)', 'Parar: orçamento do Reacher', 0); link('Verifalia sem créditos? (candidatos)', 'Escolher melhor e-mail', 1);
chain('Escolher melhor e-mail', 'Tem e-mail válido?');
link('Tem e-mail válido?', 'E-mail definido', 0); link('Tem e-mail válido?', 'Descartar lead', 1);
chain('E-mail definido', 'Checar bloqueio LGPD', 'Montar e-mail final', 'Bloqueado?');
link('Bloqueado?', 'Descartar lead', 0); link('Bloqueado?', 'Dry-run?', 1);
link('Dry-run?', 'Dry-run: não envia', 0); link('Dry-run?', 'Upsert contato', 1); link('Dry-run: não envia', 'Loop leads');
chain('Upsert contato', 'Enviar e-mail (SMTP)', 'Resultado envio', 'Saída (B)');
link('Revisão manual (e-mail)', 'Saída (B)'); link('Descartar lead', 'Saída (B)');
cauda('(B)', 'Saída (B)', 9, 'Loop leads', 'Houve envio? (B)');
link('Houve envio? (B)', 'Espaçar envios', 0); link('Houve envio? (B)', 'Loop leads', 1); link('Espaçar envios', 'Loop leads');

// ====================== C. RESPOSTAS (passos 6-8) ======================
add('Gmail IMAP - respostas', 'n8n-nodes-base.emailReadImap', 2.2, {
  mailbox: 'INBOX', postProcessAction: 'nothing', format: 'resolved', downloadAttachments: false,
  options: { customEmailConfig: '["UNSEEN"]', trackLastMessageId: true },
}, [0, 12], { credentials: CRED.imap });
loop('Loop respostas', [1, 12]);
code('Extrair resposta', 'c_extrair_resposta.js', [2, 12]);
iff('É resposta do agente?', '$json.ignorar === false', [3, 12]);
supa('Buscar envio original', [4, 12], { path: '/prospeccao_envios', query: {
  select: '*,lead:prospeccao_leads(*),contato:prospeccao_contatos(*)',
  message_id: `={{ 'in.(' + $json.ids.map(i => '"' + i + '"').join(',') + ')' }}`,
  order: 'enviado_em.desc', limit: '1' } });
code('Contexto da resposta', 'c_contexto.js', [5, 12]);
iff('Ignorar? (C)', `$json.acao === 'ignorar'`, [6, 12]);
// Robson 2.0 (Fase 1): toda resposta casada com um envio é gravada bruta em prospeccao_respostas antes de qualquer ação.
// Nunca bloqueia o fluxo: 3 tentativas e segue mesmo com erro. acao_v1 começa 'pendente' e é fechada em "Registrar ação v1".
const CTX = "$('Contexto da resposta').first().json";
supa('Gravar resposta bruta', [6.5, 11], { method: 'POST', path: '/prospeccao_respostas?on_conflict=message_id', soft: true, retry: true,
  prefer: 'resolution=ignore-duplicates,return=minimal',
  body: `={{ JSON.stringify({ message_id: ${CTX}.resposta.message_id, in_reply_to: ${CTX}.resposta.in_reply_to, references_raw: ${CTX}.resposta.references_raw,
    remetente: ${CTX}.resposta.from, assunto: ${CTX}.resposta.assunto, corpo_texto: ${CTX}.resposta.texto, recebido_em: ${CTX}.resposta.recebido_em,
    envio_id: ${CTX}.envio.id, lead_id: ${CTX}.lead.id, teste: !!${CTX}.envio.teste,
    acao_v1: ${CTX}.acao === 'optout' ? 'optout' : ${CTX}.acao === 'bounce' ? 'bounce' : 'pendente' }) }}` });
supa('Registrar resposta no envio', [7, 12], { method: 'PATCH', path: `/prospeccao_envios?id=eq.{{ ${CTX}.envio.id }}`,
  body: `={{ JSON.stringify(${CTX}.resposta_patch) }}` });
// 23/11: bounce (aviso de não entrega) → contato inválido e bloqueado, lead sai do follow-up; sem IA, sem card, sem aviso.
iff('É bounce?', `$('Contexto da resposta').first().json.acao === 'bounce'`, [7.5, 13]);
code('Dados bounce', 'c_bounce.js', [8, 17]);
supa('Marcar bounce', [9, 17], { method: 'POST', path: '/prospeccao_contatos?on_conflict=email',
  prefer: 'resolution=merge-duplicates,return=representation', body: '={{ JSON.stringify($json.rows) }}' });
iff('É descadastro?', `$('Contexto da resposta').first().json.acao === 'optout'`, [8, 12]);
// respostas.motor = "v2": o v1 só grava (o módulo prspRespostas02 decide). SAIR continua imediato no v1 (LGPD).
iff('Motor v1?', `${MOTOR_V1} === true`, [8.5, 13]);
supa('Motor v2: só registra', [9, 13.5], { method: 'PATCH', path: '/prospeccao_respostas', soft: true, retry: true, prefer: 'return=minimal',
  query: { message_id: `={{ 'eq.' + ${CTX}.resposta.message_id }}` }, body: `={{ JSON.stringify({ acao_v1: 'v2_registrado' }) }}` });
code('Pedido IA - qualificação', 'c_pedido_ia.js', [9, 12]);
reservarIA('Reservar cota IA (resposta)', [10, 12]);
iff('Cota IA ok? (resposta)', '$json.ok === true', [11, 12]);
openrouter('OpenRouter - qualificar', 'Pedido IA - qualificação', [12, 12]);
code('Validar resposta IA - qualificação', 'c_validar_ia.js', [13, 12]);
iff('JSON válido? (resposta)', '$json.ok === true', [14, 12]);
iff('Ainda tem tentativa? (resposta)', `$json.tentativa < ${CONFIG.maxTentativasIA}`, [14, 14]);
wait('Pausa retry (resposta)', 15, [13, 15]);
code('Preparar retry - qualificação', '_retry.js', [11, 15]);
code('Revisão manual (resposta)', 'c_revisao.js', [15, 16]);
supa('Salvar classificação', [15, 12], { method: 'PATCH', path: `/prospeccao_envios?id=eq.{{ $('Contexto da resposta').first().json.envio.id }}`,
  body: `={{ JSON.stringify({ classificacao_ia: Object.assign({}, $('Contexto da resposta').first().json.envio.classificacao_ia, { qualificacao: $json.q, modelo: $json.modelo }) }) }}` });
code('Decidir próxima ação', 'c_decidir.js', [16, 12]);
iff('Diagnóstico? (C)', `$json.acao === 'diagnostico'`, [16.5, 11]);
code('Pediu diagnóstico', 'c_diagnostico.js', [17, 10.5]);
iff('Agendar?', `$json.acao === 'agendar'`, [17, 12]);
iff('Propor?', `$json.acao === 'propor'`, [17, 14]);
iff('Revisão? (C)', `$json.acao === 'revisao'`, [17, 16]);
code('Dados bloqueio', 'c_bloqueio.js', [18, 18]);
supa('Bloquear contatos', [19, 18], { method: 'POST', path: '/prospeccao_contatos?on_conflict=email',
  prefer: 'resolution=merge-duplicates,return=representation', body: '={{ JSON.stringify($json.rows) }}' });
const freeBusy = (name, pos, minExpr, maxExpr) => http(name, pos, {
  method: 'POST', url: 'https://www.googleapis.com/calendar/v3/freeBusy', cred: 'gcal', credType: 'googleCalendarOAuth2Api', soft: true,
  body: `={{ JSON.stringify({ timeMin: ${minExpr}, timeMax: ${maxExpr}, timeZone: '${CONFIG.agenda.fuso}', items: [{ id: 'primary' }] }) }}` });
freeBusy('Calendar - checar horário', [18, 12], `$json.slot.inicio`, `$json.slot.fim`);
code('Horário ainda livre?', 'c_slot_livre.js', [19, 12]);
iff('Livre?', '$json.livre === true', [20, 12]);
code('Montar evento', 'c_evento_body.js', [21, 12]);
http('Calendar - criar evento', [22, 12], {
  method: 'POST', url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  query: { sendUpdates: 'all', conferenceDataVersion: '1' }, cred: 'gcal', credType: 'googleCalendarOAuth2Api', soft: true,
  body: '={{ JSON.stringify($json.body) }}' });
code('Montar confirmação', 'c_confirmacao.js', [23, 12]);
iff('Evento criado?', '$json.evento_ok === true', [24, 12]);
smtp('Enviar confirmação (SMTP)', 'Montar confirmação', [25, 12]);
code('Resultado confirmação', 'c_resultado_resposta.js', [26, 12], `const MODO = 'confirmacao';`);
freeBusy('Calendar - freeBusy (proposta)', [18, 14], 'new Date().toISOString()', `new Date(Date.now() + ${CONFIG.agenda.diasAFrente + 1} * 864e5).toISOString()`);
code('Montar proposta de horários', 'c_horarios.js', [19, 14]);
iff('Calendar ok? (proposta)', '$json.calendario_falhou !== true', [19.5, 15]);
smtp('Enviar proposta (SMTP)', 'Montar proposta de horários', [20, 14]);
code('Resultado proposta', 'c_resultado_resposta.js', [21, 14], `const MODO = 'proposta';`);
code('Saída (C)', '_saida.js', [0, 20], `const ORIGEM_FALLBACK = ['Dados bloqueio', 'Dados bounce'];`);

chain('Gmail IMAP - respostas', 'Loop respostas');
link('Resposta simulada', 'Loop respostas');
link('Loop respostas', 'Extrair resposta', 1);
chain('Extrair resposta', 'É resposta do agente?');
link('É resposta do agente?', 'Buscar envio original', 0); link('É resposta do agente?', 'Loop respostas', 1);
chain('Buscar envio original', 'Contexto da resposta', 'Ignorar? (C)');
link('Ignorar? (C)', 'Loop respostas', 0); link('Ignorar? (C)', 'Gravar resposta bruta', 1);
chain('Gravar resposta bruta', 'Registrar resposta no envio');
chain('Registrar resposta no envio', 'É bounce?');
link('É bounce?', 'Dados bounce', 0); link('É bounce?', 'É descadastro?', 1);
chain('Dados bounce', 'Marcar bounce', 'Saída (C)');
link('É descadastro?', 'Dados bloqueio', 0); link('É descadastro?', 'Motor v1?', 1);
link('Motor v1?', 'Pedido IA - qualificação', 0); link('Motor v1?', 'Motor v2: só registra', 1); link('Motor v2: só registra', 'Loop respostas');
chain('Pedido IA - qualificação', 'Reservar cota IA (resposta)', 'Cota IA ok? (resposta)');
link('Cota IA ok? (resposta)', 'OpenRouter - qualificar', 0); link('Cota IA ok? (resposta)', 'Revisão manual (resposta)', 1);
chain('OpenRouter - qualificar', 'Validar resposta IA - qualificação', 'JSON válido? (resposta)');
link('JSON válido? (resposta)', 'Salvar classificação', 0); link('JSON válido? (resposta)', 'Ainda tem tentativa? (resposta)', 1);
link('Ainda tem tentativa? (resposta)', 'Pausa retry (resposta)', 0); link('Ainda tem tentativa? (resposta)', 'Revisão manual (resposta)', 1);
chain('Pausa retry (resposta)', 'Preparar retry - qualificação', 'Pedido IA - qualificação');
chain('Salvar classificação', 'Decidir próxima ação', 'Diagnóstico? (C)');
link('Diagnóstico? (C)', 'Pediu diagnóstico', 0); link('Diagnóstico? (C)', 'Agendar?', 1); link('Pediu diagnóstico', 'Saída (C)');
link('Agendar?', 'Calendar - checar horário', 0); link('Agendar?', 'Propor?', 1);
link('Propor?', 'Calendar - freeBusy (proposta)', 0); link('Propor?', 'Revisão? (C)', 1);
link('Revisão? (C)', 'Revisão manual (resposta)', 0); link('Revisão? (C)', 'Dados bloqueio', 1);
chain('Calendar - checar horário', 'Horário ainda livre?', 'Livre?');
link('Livre?', 'Montar evento', 0); link('Livre?', 'Calendar - freeBusy (proposta)', 1);
chain('Montar evento', 'Calendar - criar evento', 'Montar confirmação', 'Evento criado?');
link('Evento criado?', 'Enviar confirmação (SMTP)', 0); link('Evento criado?', 'Revisão manual (resposta)', 1);
chain('Enviar confirmação (SMTP)', 'Resultado confirmação', 'Saída (C)');
chain('Calendar - freeBusy (proposta)', 'Montar proposta de horários', 'Calendar ok? (proposta)');
link('Calendar ok? (proposta)', 'Enviar proposta (SMTP)', 0); link('Calendar ok? (proposta)', 'Revisão manual (resposta)', 1);
chain('Enviar proposta (SMTP)', 'Resultado proposta', 'Saída (C)');
chain('Dados bloqueio', 'Bloquear contatos', 'Saída (C)');
link('Revisão manual (resposta)', 'Saída (C)');
supa('Registrar ação v1', [0.5, 21], { method: 'PATCH', path: '/prospeccao_respostas', soft: true, retry: true, prefer: 'return=minimal',
  query: { message_id: `={{ 'eq.' + ${CTX}.resposta.message_id }}` },
  body: `={{ JSON.stringify({ acao_v1: $('Saída (C)').first().json.acao_v1 || 'desconhecida' }) }}` });
// Resposta de lead em revisão manual (qualquer motivo) → além do card, e-mail curto ao João com o link do card.
// Só no ramo C: revisão de texto da IA no envio frio (ramo B) continua só no Trello.
iff('Avisar João? (C)', `['revisao_manual', 'pediu_diagnostico'].includes($('Saída (C)').first().json.acao_v1)`, [8, 21]);
code('Montar aviso de revisão', 'c_aviso_revisao.js', [9, 21]);
smtp('Enviar aviso de revisão (SMTP)', 'Montar aviso de revisão', [10, 21]);
cauda('(C)', 'Saída (C)', 20, 'Loop respostas', 'Loop respostas', 'Registrar ação v1', 'Avisar João? (C)');
link('Avisar João? (C)', 'Montar aviso de revisão', 0); link('Avisar João? (C)', 'Loop respostas', 1);
chain('Montar aviso de revisão', 'Enviar aviso de revisão (SMTP)', 'Loop respostas');

// ---------- saída ----------
const wf = {
  id: 'prspAgenteProsp1',
  name: 'NOVAX - Agente de Prospecção',
  // Robson roda em produção ao lado da Claudia (gatilhos, credenciais e tabelas separados).
  active: true,
  nodes,
  connections,
  pinData: {},
  meta: { buildId: BUILD_ID },
  settings: { executionOrder: 'v1', timezone: CONFIG.agenda.fuso, saveManualExecutions: true, saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all', callerPolicy: 'workflowsFromSameOwner' },
};
mkdirSync(join(DIR, 'dist'), { recursive: true });
// Rodam 1 vez por lote (recebem N itens): buscas da fila (07/10) e reservas/registro do Reacher (09/10).
for (const n of nodes) if (['Buscar fila com e-mail', 'Buscar fila fallback', 'Reservar Reacher (variações)', 'Reservar Reacher (candidatos)', 'Registrar disjuntor'].includes(n.name)) n.executeOnce = true;
writeFileSync(join(DIR, 'dist', 'novax-agente-prospeccao.json'), JSON.stringify(wf, null, 2));
console.log(`build ${BUILD_ID} · ok: ${nodes.length} nós, ${Object.values(connections).reduce((a, c) => a + c.main.flat().length, 0)} conexões`);

// ====================== WATCHDOG (workflow separado, prspWatchdog01) ======================
// Resumo diário 10:15 BRT para o João (CONFIG.alertaDestino). Só GET no Supabase + 1 e-mail; não toca o Robson.
nodes.length = 0;
for (const k of Object.keys(connections)) delete connections[k];
const HOJE = "$('Janela de hoje').first().json";
add('Teste manual (watchdog)', 'n8n-nodes-base.manualTrigger', 1, {}, [0, 1]);
schedule('Diário - Watchdog', '15 10 * * 1-5', [0, 0]);
code('Janela de hoje', 'w_janela.js', [1, 0]);
supa('W: status envio', [2, 0], { path: '/prospeccao_status_envio?select=*' });
supa('W: envios hoje', [3, 0], { path: `/prospeccao_envios?select=tipo,status,teste&enviado_em=gte.{{ ${HOJE}.inicio }}` });
supa('W: verificados hoje', [4, 0], { path: `/prospeccao_leads?select=id&verificacao_codigo_em=gte.{{ ${HOJE}.inicio }}` });
supa('W: contatos hoje', [5, 0], { path: `/prospeccao_contatos?select=reacher_status&verificado_em=gte.{{ ${HOJE}.inicio }}` });
supa('W: uso API hoje', [6, 0], { path: `/prospeccao_uso_api?select=servico,chamadas&periodo=eq.{{ ${HOJE}.dia }}` });
// 23/11: só respostas de leads — sem bounce (aviso de não entrega) e sem teste.
supa('W: respostas hoje', [7, 0], { path: `/prospeccao_respostas?select=id&teste=is.false&or=(acao_v1.is.null,acao_v1.neq.bounce)&recebido_em=gte.{{ ${HOJE}.inicio }}` });
supa('W: fila sem verificação', [8, 0], { path: '/prospeccao_leads?select=id&status=eq.novo&verificacao_codigo_em=is.null' });
supa('W: contatos pendentes', [9, 0], { path: '/prospeccao_leads?select=id,contatos:prospeccao_contatos!inner(id)&status=eq.novo&contatos.reacher_status=eq.safe&contatos.bloqueado=is.false' });
// Bloco semanal (segundas): view da migration 006. Falha suave: sem a view, o resumo diário sai normalmente.
supa('W: Reacher hoje', [9.2, 1], { path: `/prospeccao_reacher_reservas?select=origem,qtd,ok&em=gte.{{ ${HOJE}.inicio }}`, soft: true });
supa('W: confirmação por nicho', [9.5, 1], { path: '/prospeccao_confirmacao_nicho?select=*&order=captados.desc', soft: true });
// 05/12 (oferta v3, item 1.9): envios do toque 1 por versão (desde o deploy da v3, quando versao_copy passou a ser gravada)
// e respostas de leads (sem bounce e sem teste), para a decisão de janeiro.
supa('W: envios por versão', [9.7, 1.5], { path: '/prospeccao_envios?select=lead_id,versao_copy,versao_oferta&tipo=eq.prospeccao&teste=is.false&status=eq.enviado&versao_copy=not.is.null&limit=5000', soft: true });
supa('W: respostas por versão', [9.9, 1.5], { path: '/prospeccao_respostas?select=lead_id,acao_v1&teste=is.false&or=(acao_v1.is.null,acao_v1.neq.bounce)&lead_id=not.is.null&limit=5000', soft: true });
// 07/12 (pacote v3-fallback): envios com texto fixo (a IA falhou nas 3 tentativas), toque 1 e follow-up. Falha suave.
supa('W: textos fixos', [9.95, 1.5], { path: '/prospeccao_envios?select=tipo,toque,enviado_em&texto_fallback=is.true&teste=is.false&status=eq.enviado&limit=5000', soft: true });
code('Montar resumo', 'w_resumo.js', [10, 0]);
smtp('Enviar resumo (SMTP)', 'Montar resumo', [11, 0]);
chain('Diário - Watchdog', 'Janela de hoje', 'W: status envio', 'W: envios hoje', 'W: verificados hoje', 'W: contatos hoje',
  'W: uso API hoje', 'W: respostas hoje', 'W: fila sem verificação', 'W: contatos pendentes', 'W: Reacher hoje', 'W: confirmação por nicho', 'W: envios por versão', 'W: respostas por versão', 'W: textos fixos', 'Montar resumo',
  'Enviar resumo (SMTP)');
link('Teste manual (watchdog)', 'Janela de hoje');
// Cada consulta roda UMA vez: sem isso o n8n repete o nó para cada item recebido do anterior e os números se multiplicam.
for (const n of nodes) if (n.type === 'n8n-nodes-base.httpRequest') n.executeOnce = true;
const wd = { ...wf, id: 'prspWatchdog01', name: 'NOVAX - Robson Watchdog', nodes, connections };
writeFileSync(join(DIR, 'dist', 'novax-robson-watchdog.json'), JSON.stringify(wd, null, 2));
console.log(`watchdog ${BUILD_ID} · ok: ${nodes.length} nós, ${Object.values(connections).reduce((a, c) => a + c.main.flat().length, 0)} conexões`);

// ====================== FOLLOW-UP (Fase 2, workflow separado, prspFollowUp001) ======================
// 09:00 BRT em dias úteis, antes do envio frio. Toques 2 e 3 na mesma conversa pela Gmail API (raw RFC 2822), sem Verifalia.
// Estágio em CONFIG.modulos.followup.estagio: desligado | sombra (grava, não envia) | teste (envia para o João) | ligado.
nodes.length = 0;
for (const k of Object.keys(connections)) delete connections[k];
add('Teste manual (follow-up)', 'n8n-nodes-base.manualTrigger', 1, {}, [0, 1]);
schedule('Diário - Follow-up', '0 9 * * 1-5', [0, 0]);
code('FU: início', 'f_inicio.js', [1, 0]);
supa('FU: status envio', [2, 0], { path: '/prospeccao_status_envio?select=*' });
supa('FU: envios', [3, 0], { path: '/prospeccao_envios?select=id,lead_id,contato_id,tipo,toque,teste,status,enviado_em,message_id,gmail_thread_id,assunto,corpo,resposta_recebida_em,versao_copy,versao_oferta,diagnostico,'
  + 'lead:prospeccao_leads(id,nome,cidade,estado,nicho,status,rating,total_avaliacoes,tipo_google,tipos_google,telefone,retomar_em),'
  + 'contato:prospeccao_contatos(id,email,bloqueado,bloqueado_motivo)&tipo=in.(prospeccao,followup)&status=eq.enviado&order=enviado_em.asc&limit=5000' });
supa('FU: respostas', [4, 0], { path: '/prospeccao_respostas?select=lead_id&lead_id=not.is.null&or=(acao_v1.is.null,acao_v1.neq.bounce)&limit=5000' });
code('FU: elegíveis', 'f_elegiveis.js', [5, 0]);
iff('FU: há elegíveis?', '!$json.vazio', [6, 0]);
loop('FU: loop', [7, 0]);
code('FU: hora', 'f_hora.js', [8, 1]);
iff('FU: ainda dá tempo?', '$json.aTempo === true', [9, 1]);
iff('FU: gerar texto?', '$json.gerarTexto === true', [10, 1]);
code('FU: pedido IA', 'f_pedido_ia.js', [11, 1]);
reservarIA('FU: reservar cota IA', [12, 1]);
iff('FU: cota IA ok?', '$json.ok === true', [13, 1]);
openrouter('FU: OpenRouter', 'FU: pedido IA', [14, 1]);
code('FU: validar texto', 'f_validar_ia.js', [15, 1]);
iff('FU: texto ok?', '$json.ok === true', [16, 1]);
iff('FU: ainda tem tentativa?', `$json.tentativa < ${CONFIG.maxTentativasIA}`, [16, 3]);
wait('FU: pausa retry', 15, [15, 3.5]);
code('FU: preparar retry', '_retry.js', [13, 3.5]);
code('FU: montar e-mail', 'f_montar.js', [17, 1]);
iff('FU: sombra?', '$json.sombra === true', [18, 1]);
supa('FU: checar bloqueio', [19, 0.4], { path: '/prospeccao_contatos', query: { select: 'email', bloqueado: 'is.true',
  or: `={{ '(email.eq."' + $('FU: loop').first().json.contato.email + '",lead_id.eq.' + $('FU: loop').first().json.lead.id + ')' }}` } });
code('FU: pode enviar?', 'f_pode_enviar.js', [20, 0.4]);
iff('FU: liberado?', '$json.bloqueado !== true', [21, 0.4]);
http('FU: Gmail enviar', [22, 0.4], { method: 'POST', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
  cred: 'gmail', credType: 'googleOAuth2Api', soft: true, completa: true,
  body: '={{ JSON.stringify($json.threadId ? { raw: $json.raw, threadId: $json.threadId } : { raw: $json.raw }) }}' });
code('FU: resultado', 'f_resultado.js', [23, 0.4]);
supa('FU: registrar envio', [24, 0.4], { method: 'POST', path: '/prospeccao_envios', body: '={{ JSON.stringify($json.envio) }}' });
wait('FU: espaçar envios', `={{ ${CONFIG.followup.esperaEntreEnviosSeg[0]} + Math.floor(Math.random() * ${CONFIG.followup.esperaEntreEnviosSeg[1] - CONFIG.followup.esperaEntreEnviosSeg[0]}) }}`, [25, 0.4]);
code('FU: registro', 'f_registro.js', [19, 2.5]);
iff('FU: card Trello?', '!!$json.trello', [20, 2.5]);
add('FU: card Trello', 'n8n-nodes-base.trello', 1, {
  resource: 'card', operation: 'create', listId: CONFIG.trello.revisaoManual,
  name: "={{ $('FU: registro').first().json.trello.nome }}", description: "={{ $('FU: registro').first().json.trello.desc }}",
  additionalFields: { pos: 'top' },
}, [21, 2], { credentials: CRED.trello, onError: 'continueRegularOutput' });
supa('FU: gravar registro', [22, 2.5], { method: 'POST', path: '/prospeccao_followup_sombra?on_conflict=dia,lead_id,toque',
  prefer: 'resolution=ignore-duplicates,return=minimal', body: "={{ JSON.stringify($('FU: registro').first().json.registro) }}" });
code('FU: resumo', 'f_resumo.js', [8, -1]);
smtp('FU: e-mail ao João', 'FU: resumo', [9, -1]);

link('Teste manual (follow-up)', 'FU: início');
chain('Diário - Follow-up', 'FU: início', 'FU: status envio', 'FU: envios', 'FU: respostas', 'FU: elegíveis', 'FU: há elegíveis?');
link('FU: há elegíveis?', 'FU: loop', 0); link('FU: há elegíveis?', 'FU: resumo', 1);
link('FU: loop', 'FU: resumo', 0); link('FU: loop', 'FU: hora', 1);
chain('FU: hora', 'FU: ainda dá tempo?');
// 09:25: para limpo (o envio frio das 09:30 não compete com o follow-up); o resumo sai com o que já foi feito.
link('FU: ainda dá tempo?', 'FU: gerar texto?', 0); link('FU: ainda dá tempo?', 'FU: resumo', 1);
link('FU: gerar texto?', 'FU: pedido IA', 0); link('FU: gerar texto?', 'FU: registro', 1);
chain('FU: pedido IA', 'FU: reservar cota IA', 'FU: cota IA ok?');
link('FU: cota IA ok?', 'FU: OpenRouter', 0); link('FU: cota IA ok?', 'FU: resumo', 1);
chain('FU: OpenRouter', 'FU: validar texto', 'FU: texto ok?');
link('FU: texto ok?', 'FU: montar e-mail', 0); link('FU: texto ok?', 'FU: ainda tem tentativa?', 1);
link('FU: ainda tem tentativa?', 'FU: pausa retry', 0); link('FU: ainda tem tentativa?', 'FU: registro', 1);
chain('FU: pausa retry', 'FU: preparar retry', 'FU: pedido IA');
chain('FU: montar e-mail', 'FU: sombra?');
// Sombra: nada é enviado; o texto vai para prospeccao_followup_sombra.
link('FU: sombra?', 'FU: registro', 0); link('FU: sombra?', 'FU: checar bloqueio', 1);
chain('FU: checar bloqueio', 'FU: pode enviar?', 'FU: liberado?');
link('FU: liberado?', 'FU: Gmail enviar', 0); link('FU: liberado?', 'FU: registro', 1);
chain('FU: Gmail enviar', 'FU: resultado', 'FU: registrar envio', 'FU: espaçar envios', 'FU: loop');
chain('FU: registro', 'FU: card Trello?');
link('FU: card Trello?', 'FU: card Trello', 0); link('FU: card Trello?', 'FU: gravar registro', 1);
chain('FU: card Trello', 'FU: gravar registro', 'FU: loop');
chain('FU: resumo', 'FU: e-mail ao João');
for (const n of nodes) if (['FU: status envio', 'FU: envios', 'FU: respostas'].includes(n.name)) n.executeOnce = true;
const fu = { ...wf, id: 'prspFollowUp001', name: 'NOVAX - Robson Follow-up', nodes, connections };
writeFileSync(join(DIR, 'dist', 'novax-robson-followup.json'), JSON.stringify(fu, null, 2));
console.log(`follow-up ${BUILD_ID} · ok: ${nodes.length} nós, ${Object.values(connections).reduce((a, c) => a + c.main.flat().length, 0)} conexões`);
