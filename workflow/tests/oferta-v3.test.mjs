// Oferta v3 ("SDR vendedor", pedido e decisões do João em 05/12). Offline, nomes e cidades fictícios.
// Uso: node workflow/tests/oferta-v3.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const CONFIG = JSON.parse(readFileSync(`${R}/config.json`, 'utf8'));
const LIB = readFileSync(`${R}/code/_lib.js`, 'utf8');
const lib = new Function('CONFIG', LIB + '; return { versaoOferta, pontosDiagnostico, grupoConcorrencia, diagnosticoV3, assuntoV3, checarCorpoV3, checarAssuntoV3, checarCorpoFollowupV3, checarAssuntoV2 };')(CONFIG);
const rodar = (file, { input = [], nodes = {}, agora = null } = {}) => {
  const D = agora ? class extends Date { constructor(...a) { super(...(a.length ? a : [agora])); } static now() { return new Date(agora).getTime(); } } : Date;
  return new Function('$input', '$', '$getWorkflowStaticData', 'CONFIG', 'Date', LIB + '\n' + readFileSync(`${R}/code/${file}`, 'utf8'))(
    { first: () => input[0], all: () => input },
    (n) => { if (!(n in nodes)) throw new Error(`Node '${n}' hasn't been executed`); return { first: () => nodes[n][0], all: () => nodes[n] }; },
    () => ({}), CONFIG, D);
};
let falhas = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) falhas++; };
const temErro = (es, re) => es.some((e) => re.test(e));

// Lead A: oficina com poucas avaliações e nota abaixo dos outros 10 da base (mesmo nicho e cidade).
const leadA = { id: 'A1', nome: 'Oficina Aurora Teste', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'oficina_mecanica', tipo_google: 'Oficina mecânica',
  tipos_google: ['car_repair'], rating: 4.2, total_avaliacoes: 8, telefone: '(00) 0000-0000' };
const rowA = { nicho: 'oficina_mecanica', cidade: 'Vila Exemplo', n: 11, n_nota: 11, soma_nota: 4.2 + 10 * 4.7, soma_aval: 8 + 10 * 60 };
// Lead B: loja sem telefone (2 pontos: telefone e site).
const leadB = { id: 'B1', nome: 'Boutique Lírio Fictícia', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'varejo_local', tipo_google: 'Loja de roupas',
  tipos_google: ['clothing_store'], rating: 4.9, total_avaliacoes: 30, telefone: null };
const rowB = { n: 6, n_nota: 6, soma_nota: 6 * 4.8, soma_aval: 30 + 5 * 20 };

console.log('Versões A/B/C');
ok(lib.versaoOferta(leadA) === 'A', 'oficina → A (serviço)');
ok(lib.versaoOferta(leadB) === 'B', 'loja de roupas → B (loja)');
ok(lib.versaoOferta({ nicho: 'varejo_local', tipo_google: 'Pizzaria', tipos_google: ['pizza_restaurant'] }) === 'C', 'pizzaria → C (alimentação)');
ok(lib.versaoOferta({ nicho: 'buffet_eventos', tipo_google: 'Bufê', tipos_google: ['catering_service', 'restaurant'] }) === 'A', 'buffet de eventos → A (decisão 05/12)');
// 06/12 (sombra): "food" genérico e "bar" fora do tipo principal não fazem virar C.
ok(lib.versaoOferta({ nicho: 'pet_veterinaria', tipo_google: 'Pet Shop', tipos_google: ['pet_store', 'store', 'food', 'point_of_interest'] }) === 'B', 'pet shop com "food" nos tipos → B, não C');
ok(lib.versaoOferta({ nicho: 'material_construcao', tipo_google: 'Loja de materiais de construção', tipos_google: ['building_materials_store', 'store', 'food'] }) !== 'C', 'loja de material com "food" nos tipos → não é C');
ok(lib.versaoOferta({ nicho: 'pet_veterinaria', tipo_google: 'Loja', tipos_google: ['food', 'store'] }) !== 'C', '"food" sozinho como tipo principal → não é C');
ok(lib.versaoOferta({ nicho: 'vidracaria_marmoraria', tipo_google: 'Padaria', tipos_google: ['bakery', 'food_store', 'food'] }) === 'C', 'padaria (tipo principal bakery) → C');
// 06/12 (item 9): assistência técnica é serviço (A), mesmo com tipo de loja no Google.
ok(lib.versaoOferta({ nicho: 'assistencia_celular', tipo_google: 'Loja de celulares', tipos_google: ['cell_phone_store', 'store'] }) === 'A', 'assistência de celular com tipo de loja → A');
ok(lib.versaoOferta({ nicho: 'varejo_local', nome: 'Exemplo Assistência Técnica em Informática', tipo_google: 'Loja de informática', tipos_google: ['electronics_store', 'store'] }) === 'A', 'assistência técnica de informática (pelo nome) → A');
ok(lib.versaoOferta({ nicho: 'varejo_local', nome: 'Loja Exemplo Eletrônicos', tipo_google: 'Loja de eletrônicos', tipos_google: ['electronics_store', 'store'] }) === 'B', 'loja de eletrônicos sem assistência → B');

console.log('Diagnóstico');
const dA = lib.diagnosticoV3(leadA, rowA);
ok(dA.outros === 10 && dA.grupo.mediaAval === 60 && dA.grupo.mediaNota === 4.7, 'grupo de comparação sem o próprio lead (10 outros, média 60 avaliações, nota 4,7)');
ok(dA.elegivel && dA.n === 3 && dA.pontos.map((p) => p.tipo).join(',') === 'avaliacoes,nota,site', `ordem: avaliações, nota, site (${dA.pontos.map((p) => p.tipo)})`);
ok(/tem 8 avaliações no Google, e a média desses 10 negócios é de 60 avaliações/.test(dA.pontos[0].frase), 'frase do ponto com os números reais e "desses N"');
const comTudo = lib.pontosDiagnostico({ ...leadA, telefone: null, tipo_google: 'Serviços', tem_horario: false, total_fotos: 1 }, dA.grupo);
ok(comTudo.length === 3 && comTudo.map((p) => p.tipo).join(',') === 'avaliacoes,nota,categoria', 'no máximo 3 pontos, na ordem decidida');
const soTel = lib.pontosDiagnostico({ ...leadA, telefone: null, tem_horario: false, total_fotos: 1 }, { n: 0 });
ok(soTel.map((p) => p.tipo).join(',') === 'telefone,horario,fotos', 'horário e fotos entram antes de "sem site"');
ok(lib.pontosDiagnostico({ ...leadA }, { n: 2, nNota: 2, mediaAval: 100, mediaNota: 5 }).map((p) => p.tipo).join(',') === 'site',
  'menos de 3 concorrentes na base → sem comparação');
const d1 = lib.diagnosticoV3({ ...leadA, rating: 4.9, total_avaliacoes: 80 }, rowA);
ok(!d1.elegivel && d1.n === 1, 'menos de 2 pontos → não é v3 (vai a v2)');
// 06/12 (item 8): nota abaixo só com diferença de 0,3 ou mais.
const g47 = { n: 10, nNota: 10, mediaNota: 4.7, mediaAval: 1 };
ok(!lib.pontosDiagnostico({ ...leadA, rating: 4.5, total_avaliacoes: 50 }, g47).some((p) => p.tipo === 'nota'), 'nota 4,5 contra média 4,7 (0,2) → sem ponto de nota');
ok(lib.pontosDiagnostico({ ...leadA, rating: 4.4, total_avaliacoes: 50 }, g47).some((p) => p.tipo === 'nota'), 'nota 4,4 contra média 4,7 (0,3) → ponto de nota');
// 06/12 (item 4): comparação e categoria do nicho só quando o tipo do Google bate com o nicho (regra de ramo atual).
const auto = { id: 'X1', nome: 'Centro Exemplo', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'autoescola', tipo_google: 'Instituição educacional',
  tipos_google: ['educational_institution'], rating: null, total_avaliacoes: null, telefone: '1' };
const dAuto = lib.diagnosticoV3(auto, { n: 14, n_nota: 12, soma_aval: 1453, soma_nota: 45.3 });
ok(dAuto.compat === false && dAuto.outros === 0 && dAuto.categoria === null && !dAuto.pontos.some((p) => p.tipo === 'avaliacoes' || p.tipo === 'nota'),
  'autoescola com tipo "Instituição educacional": sem comparação e sem categoria do nicho');
ok(dAuto.pontos[0].tipo === 'categoria' && !/autoescola/.test(dAuto.pontos[0].frase) && dAuto.elegivel, 'ponto de categoria genérica sem citar o ramo do nicho');
ok(!/\{busca\}|undefined|null/.test(lib.assuntoV3(auto, dAuto)), `sem busca → assunto sem {busca} ("${lib.assuntoV3(auto, dAuto)}")`);
const pad = { id: 'X2', nome: 'Padaria Exemplo', cidade: 'Vila Exemplo', estado: 'GO', nicho: 'vidracaria_marmoraria', tipo_google: 'Padaria', tipos_google: ['bakery', 'food'],
  rating: 4.7, total_avaliacoes: 3, telefone: null };
const dPad = lib.diagnosticoV3(pad, { n: 12, n_nota: 9, soma_aval: 34, soma_nota: 38.3 });
ok(dPad.versao === 'C' && dPad.compat === false && dPad.outros === 0 && dPad.busca === 'padaria' && dPad.pontos.map((p) => p.tipo).join(',') === 'telefone,site',
  'padaria achada na busca de vidraçaria: C, busca "padaria", sem comparação com vidraçarias');
ok(dA.compat === true && dA.outros === 10, 'oficina com tipo de oficina: comparação mantida');
const dB = lib.diagnosticoV3(leadB, rowB);
ok(dB.elegivel && dB.versao === 'B' && dB.pontos.map((p) => p.tipo).join(',') === 'telefone,site', 'loja: telefone e site (2 pontos)');

console.log('Assunto');
const aA = lib.assuntoV3(leadA, dA);
ok(CONFIG.ofertaV3.assuntos.A.some((f) => f.replace('{nome}', 'Oficina Aurora Teste').replace('{cidade}', 'Vila Exemplo').replace('{N}', '3') === aA), `assunto A num dos formatos ("${aA}")`);
ok(aA === lib.assuntoV3(leadA, dA) && !lib.checarAssuntoV3(aA, leadA, dA).length && lib.checarAssuntoV3('Oi', leadA, dA).length, 'assunto fixo por lead; outro assunto é recusado');
const iflash = { nome: 'iFlash Assistência Teste', cidade: 'Vila Exemplo', nicho: 'assistencia_celular' };
ok(!lib.checarAssuntoV2('iFlash Assistência Teste no Google de Vila Exemplo', iflash).length, 'item 1.7: nome com minúscula no começo do assunto passa');

console.log('Toque 1 (item 1.4)');
// 06/12 (revisão da sombra, item 6): estrutura fixa — busca/contexto, [nota], "N pontos que podem fazer o cliente escolher o
// concorrente", "Posso te mandar?"; até 70 palavras, frases curtas, uma pergunta.
const bomA = 'Olá! Quem procura oficina mecânica em Vila Exemplo compara os perfis no Google antes de ligar. '
  + `Comparei o perfil da Oficina Aurora Teste com outros 10 negócios de ${dA.categoria} em Vila Exemplo. `
  + 'Encontrei 3 pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?';
const eBom = lib.checarCorpoV3(bomA, leadA, dA);
ok(!eBom.length, 'texto bom passa' + (eBom.length ? ' → ' + eBom.join('; ') : ''));
const P = 'Posso te mandar?';
const ruins = [
  [bomA.replace('Encontrei', 'Também faço sites. Encontrei'), /oferece site/, 'oferece site'],
  [bomA.replace('Encontrei', 'Uso automação no atendimento. Encontrei'), /automação/, 'oferece automação'],
  [bomA.replace('Encontrei', 'O plano sai por R$ 99. Encontrei'), /preço/, 'fala de preço'],
  [bomA.replace(P, 'Podemos marcar uma reunião?'), /reunião/, 'pede reunião'],
  [bomA.replace('Encontrei 3 pontos', 'Encontrei 4 pontos'), /cita 4 pontos/, 'número de pontos diferente do diagnóstico'],
  [bomA.replace('outros 10', 'outros 12'), /outros 12/, '"outros N" diferente da base'],
  [bomA.replace('Encontrei', 'Já ajudamos outras oficinas assim. Encontrei'), /caso de sucesso/, 'cita caso de sucesso'],
  [bomA.replace('Encontrei', 'É urgente. Encontrei'), /urgência/, 'urgência falsa'],
  [bomA.replace('outros 10 negócios', 'todos os negócios'), /todos os concorrentes/, 'dá a entender que são todos'],
  [bomA.replace(P, 'Mais uma frase só para passar do limite de palavras do texto. '.repeat(3) + P), /palavras \(fora/, 'mais de 70 palavras'],
  [bomA.replace(P, 'Posso te mandar.'), /Posso te mandar\?/, 'não termina com "Posso te mandar?"'],
  [bomA.replace('Encontrei', 'A média de avaliações é 99. Encontrei'), /número "99"/, 'número sem dado calculado'],
  [bomA.replace('antes de ligar. Comparei', 'antes de ligar — e eu comparei'), /travessão/, 'travessão encadeando ideias'],
  [bomA.replace('Encontrei', 'Faz sentido? Encontrei'), /mais de uma pergunta/, 'mais de uma pergunta'],
  [bomA.replace('Encontrei 3', 'Encontrei exatamente 3'), /exatamente/, '"exatamente"'],
  [bomA.replace('Comparei o perfil', 'Fiz um diagnóstico do perfil'), /diagnóstico/, '"diagnóstico"'],
  [bomA.replace('que podem fazer o cliente escolher o concorrente', 'que merecem atenção'), /sem a frase/, 'sem "N pontos que podem fazer o cliente escolher o concorrente"'],
  [bomA.replace('Comparei o perfil', 'Ele aparece na busca ao lado de outros 10 negócios. Comparei o perfil'), /resultado da busca/, 'trata a base como resultado da busca'],
  [bomA.replace('compara os perfis no Google antes de ligar', 'compara os perfis no Google, lê as avaliações, olha as fotos, confere o endereço e o telefone e só depois decide para quem vai ligar'), /frase longa/, 'frase com mais de 25 palavras'],
];
for (const [t, re, nome] of ruins) { const e = lib.checarCorpoV3(t, leadA, dA); ok(temErro(e, re), `recusa: ${nome}` + (temErro(e, re) ? '' : ' → ' + e.join('; '))); }
// 06/12 (ajustes finais do João, depois do ✅): "concorrente" 1 vez, sem gerúndio solto, sem ramo → "Analisei o perfil da …".
const ruins2 = [
  [bomA.replace('compara os perfis no Google antes de ligar', 'pode ligar para o concorrente antes'), /concorrente" 2 vezes/, '"concorrente" duas vezes'],
  [bomA.replace('antes de ligar.', 'antes de ligar, podendo desistir sem encontrar tudo.'), /gerúndio/, 'frase terminando em gerúndio solto'],
  [bomA.replace('Quem procura oficina mecânica', 'Quem procura uma opção'), /vaga/, '"uma opção"'],
  // 3ª sombra, exemplo 4: a busca do cliente e os "outros N" da base na mesma frase.
  [bomA.replace('compara os perfis no Google antes de ligar', 'compara a Oficina Aurora Teste com outros 10 negócios no Google antes de ligar'), /resultado da busca/, '"Quem procura … compara com outros N"'],
];
for (const [t, re, nome] of ruins2) { const e = lib.checarCorpoV3(t, leadA, dA); ok(temErro(e, re), `recusa: ${nome}` + (temErro(e, re) ? '' : ' → ' + e.join('; '))); }
ok(!lib.checarCorpoV3(bomA.replace('antes de ligar.', 'antes de ligar, quando precisa de conserto.'), leadA, dA).some((e) => /gerúndio/.test(e)), '"quando" não conta como gerúndio');

// 09/12 (pacote v3-ajuste-texto): os 3 textos reais enviados em 08 e 09/12, com nome e cidade trocados por fictícios.
console.log('Toque 1: frases cortadas (envios reais de 08 e 09/12)');
{
  const grupo = (outros, nota, aval) => ({ n: outros + 1, n_nota: outros + 1, soma_nota: (outros + 1) * nota, soma_aval: (outros + 1) * aval });
  const auto1 = { id: 'R1', nome: 'Autoescola Pedra Clara', cidade: 'Vila Exemplo', estado: 'SC', nicho: 'autoescola', tipo_google: 'Autoescola',
    tipos_google: ['driving_school'], rating: 5.0, total_avaliacoes: 81, telefone: '1' };
  const d1 = lib.diagnosticoV3(auto1, grupo(7, 4.6, 200));
  const auto2 = { ...auto1, id: 'R2', nome: 'Autoescola Rumo Certo', rating: 4.6, total_avaliacoes: 5 };
  const d2 = lib.diagnosticoV3(auto2, grupo(10, 4.8, 60));
  ok(d1.busca === 'autoescola' && d1.compat && d1.outros === 7 && d2.compat && d2.outros === 10, `diagnósticos dos casos reais (n=${d1.n}/${d2.n})`);
  // Exemplo 1 (3 textos em 08/12): "pode ligar para outro antes de chegar até vocês".
  const ex1 = `Olá! Quem procura autoescola em Vila Exemplo compara os perfis no Google e pode ligar para outro antes de chegar até vocês. A Autoescola Pedra Clara tem nota 5,0 com 81 avaliações. Encontrei ${d1.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
  const e1 = lib.checarCorpoV3(ex1, auto1, d1);
  ok(temErro(e1, /chegar até vocês/), 'recusa: "antes de chegar até vocês"' + (temErro(e1, /chegar até vocês/) ? '' : ' → ' + e1.join('; ')));
  ok(temErro(e1, /ligar para outro/), 'recusa: "ligar para outro"');
  ok(temErro(lib.checarCorpoV3(ex1.replace(' e pode ligar para outro antes de chegar até vocês', ' antes de ligar para outro negócio'), auto1, d1), /ligar para outro/),
    'recusa: "antes de ligar para outro negócio" (variação real de 08 e 09/12)');
  ok(temErro(lib.checarCorpoV3(ex1.replace(' e pode ligar para outro antes de chegar até vocês', ' antes de chegar a você'), auto1, d1), /chegar até vocês/),
    'recusa: "chegar a você"');
  // Exemplo 2 (08/12): "Comparei … e encontrei nota 5,0 com 81 avaliações. Encontrei 2 pontos".
  const ex2 = `Olá! Comparei a Autoescola Pedra Clara com outros 7 negócios de autoescola em Vila Exemplo e encontrei nota 5,0 com 81 avaliações. Encontrei ${d1.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
  const e2 = lib.checarCorpoV3(ex2, auto1, d1);
  ok(temErro(e2, /"encontrei" 2 vezes/), 'recusa: "encontrei" duas vezes' + (temErro(e2, /"encontrei" 2 vezes/) ? '' : ' → ' + e2.join('; ')));
  // Exemplo 3 (08/12): "compara os perfis no Google antes de ligar para a {EMPRESA}" (sentido invertido).
  const ex3 = `Olá! Quem busca autoescola em Vila Exemplo compara os perfis no Google antes de ligar para a Autoescola Rumo Certo. Encontrei ${d2.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
  const e3 = lib.checarCorpoV3(ex3, auto2, d2);
  ok(temErro(e3, /destino da ligação/), 'recusa: nome da empresa como destino da ligação' + (temErro(e3, /destino da ligação/) ? '' : ' → ' + e3.join('; ')));
  ok(temErro(lib.checarCorpoV3(ex3.replace('antes de ligar para a Autoescola Rumo Certo', 'antes de chegar à Autoescola Rumo Certo'), auto2, d2), /destino da ligação/),
    'recusa: "antes de chegar à {EMPRESA}" (exemplo 4 da 3ª sombra de 06/12)');
  ok(temErro(lib.checarCorpoV3(ex3.replace('antes de ligar para a Autoescola Rumo Certo', 'antes de entrar em contato com a Rumo Certo'), { ...auto2, nome: 'Rumo Certo' }, d2), /destino da ligação/),
    'recusa: "entrar em contato com a {EMPRESA}"');
  // Os mesmos leads com a estrutura nova passam.
  const bom1 = `Olá! Comparei o perfil da Autoescola Pedra Clara no Google com outros 7 negócios de autoescola em Vila Exemplo. Vocês têm nota 5,0 com 81 avaliações. Encontrei ${d1.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
  const eb1 = lib.checarCorpoV3(bom1, auto1, d1);
  ok(!eb1.length, 'comparação + "Vocês têm nota" passa' + (eb1.length ? ' → ' + eb1.join('; ') : ''));
  const bom3 = `Olá! Quem busca autoescola em Vila Exemplo compara os perfis no Google antes de escolher. Analisei o perfil da Autoescola Rumo Certo no Google. Encontrei ${d2.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
  const eb3 = lib.checarCorpoV3(bom3, auto2, d2);
  ok(!eb3.length, 'contexto genérico sem o nome + "Analisei o perfil" passa' + (eb3.length ? ' → ' + eb3.join('; ') : ''));
  ok(!lib.checarCorpoV3(bom3.replace('Analisei o perfil da', 'Comparei o perfil da').replace('no Google. Encontrei', 'no Google com outros 10 negócios de autoescola em Vila Exemplo. Encontrei'), auto2, d2).length,
    '"Comparei o perfil da {EMPRESA}" não conta como destino');
  ok(!lib.checarCorpoV3(bomA, leadA, dA).some((e) => /destino|encontrei|ligar para outro|chegar até/.test(e)), 'texto bom antigo continua sem os erros novos');
  // Prompt: sem a dor antiga e com as regras novas.
  const conc = { n: 11, n_nota: 11, soma_nota: 11 * 4.6, soma_aval: 11 * 200 };
  const ped = rodar('b_pedido_ia.js', { input: [{ json: conc }], nodes: { 'Checar limite (lead)': [{ json: { lead: { ...auto1, fila: { modo: 'texto' } } } }], 'Buscar concorrência (lead)': [{ json: conc }] } });
  const sys = ped[0].json.messages[0].content;
  ok(!/liga para outro|chegar até vocês\./.test(sys.replace(/NUNCA escreva[^\n]*/, '')), 'prompt sem a dor "liga para outro antes de chegar até vocês"');
  ok(/"Encontrei" aparece UMA única vez/.test(sys) && /NUNCA escreva "ligar para outro", "chegar até vocês"/.test(sys) && /destino/.test(sys), 'prompt com as regras de "encontrei", "ligar para outro" e destino');
  ok(/Comparei o perfil da Autoescola Pedra Clara no Google com outros \d+ negócios/.test(sys), 'com comparação: frase 1 é a comparação');
  const autoSem = { ...auto2, fila: { modo: 'texto' } };
  const concPeq = { n: 1, n_nota: 1, soma_nota: 4.6, soma_aval: 5 }; // só o próprio lead: sem comparação
  const sys2 = rodar('b_pedido_ia.js', { input: [{ json: concPeq }], nodes: { 'Checar limite (lead)': [{ json: { lead: { ...autoSem, telefone: null } } }], 'Buscar concorrência (lead)': [{ json: concPeq }] } })[0].json.messages[0].content;
  ok(/SEM o nome da empresa/.test(sys2) && /Analisei o perfil da Autoescola Rumo Certo no Google\./.test(sys2), 'sem comparação: contexto genérico sem o nome e "Analisei o perfil" na frase 2');
}
const autoL = { ...auto, nome: 'Centro Exemplo Condutores' };
const dAutoL = lib.diagnosticoV3(autoL, null);
const bomAuto = `Olá! Analisei o perfil da Centro Exemplo Condutores no Google. Encontrei ${dAutoL.n} pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?`;
const eAuto = lib.checarCorpoV3(bomAuto, autoL, dAutoL);
ok(!eAuto.length, 'sem ramo: "Analisei o perfil da … no Google." passa' + (eAuto.length ? ' → ' + eAuto.join('; ') : ''));
ok(temErro(lib.checarCorpoV3(bomAuto.replace('Analisei o perfil da Centro Exemplo Condutores no Google.', 'Quem procura atendimento em Vila Exemplo olha o Google antes de chegar até a Centro Exemplo Condutores.'), autoL, dAutoL), /Analisei/),
  'sem ramo: abertura diferente de "Analisei o perfil" é recusada');
const notaSemMinimo = lib.checarCorpoV3(bomA.replace('Encontrei', 'A nota de vocês é 4,2. Encontrei'), leadA, dA);
ok(temErro(notaSemMinimo, /nota/), 'nota com poucas avaliações (8) não é citada');
const bomB = 'Olá! Quem compra roupa em Vila Exemplo olha os produtos no Google antes de sair de casa. '
  + 'A Boutique Lírio Fictícia tem nota 4,9 com 30 avaliações. Encontrei 2 pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?';
const eB = lib.checarCorpoV3(bomB, leadB, dB);
ok(!eB.length, 'loja: texto bom passa' + (eB.length ? ' → ' + eB.join('; ') : ''));
const eBserv = lib.checarCorpoV3(bomB.replace('Fictícia tem nota', 'Fictícia recebe agendamentos de serviços e tem nota'), leadB, dB);
ok(eBserv.length > 0, 'loja (B) falando de agendamento de serviço é recusada');

console.log('Toques 2 e 3');
const t2 = 'Como prometi, o primeiro ponto: a Oficina Aurora Teste tem 8 avaliações no Google, e a média desses 10 negócios é de 60 avaliações. '
  + 'Quem compara oficinas olha esse número antes de ligar. Pedir a avaliação na entrega do carro costuma resolver em poucas semanas. Quer que eu mande os outros 2 pontos?';
const e2 = lib.checarCorpoFollowupV3(t2, leadA, 2, dA, [bomA]);
ok(!e2.length, 'toque 2 entrega o 1º ponto com os números e oferece os outros' + (e2.length ? ' → ' + e2.join('; ') : ''));
ok(temErro(lib.checarCorpoFollowupV3(t2.replace('60 avaliações', 'muitas avaliações'), leadA, 2, dA, [bomA]), /dado real/), 'toque 2 sem o dado real é recusado');
ok(temErro(lib.checarCorpoFollowupV3(t2.replace('Quem compara', 'Ela também não tem site. Quem compara'), leadA, 2, dA, [bomA]), /sem site/), 'toque 2 nunca entrega "sem site"');
ok(temErro(lib.checarCorpoFollowupV3(t2, leadA, 2, { ...dA, pontos: [{ tipo: 'site' }] }, []), /entregável/), 'diagnóstico com "sem site" em 1º → toque 2 recusado');
const t3 = 'Esta é a minha última mensagem sobre isso, para não incomodar. Se um dia quiser os outros 2 pontos sobre a Oficina Aurora Teste, é só responder este e-mail.';
const e3 = lib.checarCorpoFollowupV3(t3, leadA, 3, dA, [bomA, t2]);
ok(!e3.length, 'toque 3: despedida com a porta aberta' + (e3.length ? ' → ' + e3.join('; ') : ''));
// 06/12 (item 10): concordância — resta 1 → "o outro ponto"; restam 2+ → "os outros N pontos".
ok(temErro(lib.checarCorpoFollowupV3(t3.replace('os outros 2 pontos', 'os outros pontos'), leadA, 3, dA, []), /sem o número/), 'toque 3 com "os outros pontos" (sem N) é recusado');
ok(temErro(lib.checarCorpoFollowupV3(t2.replace('os outros 2 pontos', 'o outro ponto'), leadA, 2, dA, []), /os outros 2 pontos/), 'restam 2: "o outro ponto" é recusado');
const t2B = 'Olá de novo! O perfil da Boutique Lírio Fictícia no Google não mostra telefone, e quem quer tirar uma dúvida rápida acaba chamando outra loja. '
  + 'O outro ponto é tão simples de resolver quanto esse. Quer que eu mande o outro ponto?';
const e2B = lib.checarCorpoFollowupV3(t2B, leadB, 2, dB, []);
ok(!e2B.length, 'resta 1: "o outro ponto" passa' + (e2B.length ? ' → ' + e2B.join('; ') : ''));
ok(temErro(lib.checarCorpoFollowupV3(t2B.replace('Quer que eu mande o outro ponto?', 'Quer que eu mande os outros?'), leadB, 2, dB, []), /plural/), 'resta 1: plural é recusado');
ok(temErro(lib.checarCorpoFollowupV3('Volto a falar dos pontos sobre a Oficina Aurora Teste quando você puder, tudo bem para você?', leadA, 3, dA, []), /despedida/), 'toque 3 sem despedida é recusado');

// 06/12 (sombra): o pedido do follow-up v3 quebrava com "Cannot access 'F' before initialization".
{
  const inicial = { versao_copy: 'v3', versao_oferta: 'A', assunto: aA, diagnostico: { n: dA.n, pontos: dA.pontos, outros: dA.outros, categoria: dA.categoria, busca: dA.busca, grupo: dA.grupo } };
  for (const toque of [2, 3]) {
    let p = null, erro = null;
    try { p = rodar('f_pedido_ia.js', { input: [{ json: {} }], nodes: { 'FU: loop': [{ json: { lead: leadA, toque, anteriores: [bomA], inicial } }] } })[0].json; } catch (e) { erro = e.message; }
    const txt = p ? p.messages.map((m) => m.content).join('\n') : '';
    ok(p && p.messages.length === 2 && (toque === 3 || txt.includes(dA.pontos[0].frase)), `pedido do toque ${toque} v3 é montado${toque === 2 ? ' com o 1º ponto' : ''}` + (erro ? ' → ' + erro : ''));
  }
  const v2 = rodar('f_pedido_ia.js', { input: [{ json: {} }], nodes: { 'FU: loop': [{ json: { lead: leadA, toque: 2, anteriores: ['Texto antigo da v2 sobre a oficina.'], inicial: { versao_copy: 'v2', assunto: 'x' } } }] } })[0].json;
  ok(v2.messages.length === 2 && !v2.messages[1].content.includes(dA.pontos[0].frase), 'toque 1 na v2 → pedido antigo (cadência antiga)');
}

console.log('Lead pediu o diagnóstico (item 1.6)');
{
  const q = { classificacao: 'pediu_diagnostico', resumo: 'pediu os pontos', resposta_sugerida: 'Seguem os 3 pontos... Qual deles pesa mais hoje?' };
  const ctx = { lead: leadA, envio: { assunto: aA, corpo: bomA, versao_oferta: 'A', diagnostico: { n: dA.n, pontos: dA.pontos }, classificacao_ia: {} },
    resposta: { from: 'contato@exemplo.com.br', texto: 'Pode mandar.' } };
  const dec = rodar('c_decidir.js', { nodes: { 'Validar resposta IA - qualificação': [{ json: { q, modelo: 'm' } }], 'Contexto da resposta': [{ json: ctx }] } })[0].json;
  ok(dec.acao === 'diagnostico', 'classificação pediu_diagnostico → ação diagnostico');
  const s = rodar('c_diagnostico.js', { nodes: { 'Contexto da resposta': [{ json: ctx }], 'Decidir próxima ação': [{ json: dec }] } })[0].json;
  ok(s.acao_v1 === 'pediu_diagnostico' && s.lead_patch.status === 'respondeu' && s.trello_lista === CONFIG.trello.respondeu
     && s.trello_nome.startsWith('[DIAGNÓSTICO]') && s.trello_desc.includes('1. ' + dA.pontos[0].frase) && s.trello_desc.includes(q.resposta_sugerida),
     'card no Trello com os pontos, o rascunho e a conversa; nada é enviado ao lead');
  const av = rodar('c_aviso_revisao.js', { nodes: { 'Saída (C)': [{ json: s }], 'Contexto da resposta': [{ json: ctx }] } })[0].json;
  ok(av.destino === CONFIG.alertaDestino && av.assunto.startsWith('[Robson] Lead pediu o diagnóstico') && av.texto.includes('Rascunho:') && av.texto.includes(dA.pontos[1].frase),
     'e-mail ao João com pontos e rascunho');
  const w = JSON.parse(readFileSync(`${R}/dist/novax-agente-prospeccao.json`, 'utf8'));
  const saidas = (n, i = 0) => (w.connections[n]?.main[i] || []).map((c) => c.node);
  ok(saidas('Decidir próxima ação')[0] === 'Diagnóstico? (C)' && saidas('Diagnóstico? (C)', 0)[0] === 'Pediu diagnóstico' && saidas('Pediu diagnóstico')[0] === 'Saída (C)'
     && saidas('Diagnóstico? (C)', 1)[0] === 'Agendar?', 'workflow: Decidir → Diagnóstico? → Pediu diagnóstico → Saída (C); o resto segue para Agendar?');
}

console.log('Envio grava a versão (item 1.5)');
{
  const base = { assunto: aA, texto: bomA, teste: false, destino: 'x@exemplo.com.br', email_real: 'x@exemplo.com.br' };
  const v3 = rodar('b_resultado_envio.js', { input: [{ json: { messageId: '<m@x>' } }], nodes: { 'Montar e-mail final': [{ json: { ...base, lead: { ...leadA, diag: dA } } }], 'Upsert contato': [{ json: { id: 'C' } }] } })[0].json;
  ok(v3.envio.versao_copy === 'v3' && v3.envio.versao_oferta === 'A' && v3.envio.diagnostico.n === 3 && v3.envio.diagnostico.pontos.length === 3, 'v3: versao_copy, versao_oferta e diagnostico gravados');
  const v2 = rodar('b_resultado_envio.js', { input: [{ json: { messageId: '<m@x>' } }], nodes: { 'Montar e-mail final': [{ json: { ...base, lead: { ...leadA, diag: d1 } } }], 'Upsert contato': [{ json: { id: 'C' } }] } })[0].json;
  ok(v2.envio.versao_copy === 'v2' && v2.envio.versao_oferta === null && v2.envio.diagnostico === null, 'menos de 2 pontos: versao_copy v2, sem diagnóstico');
}

console.log('Feriados no envio frio (item 1.7)');
{
  ok(CONFIG.feriados.includes('2026-12-25') && CONFIG.feriados.includes('2027-01-01'), '25/12 e 01/01 na lista de feriados');
  const s = { primeiro_envio: '2026-09-29T12:31:52.982Z' };
  ok(rodar('b_limite_dia.js', { input: [{ json: s }], agora: '2026-12-25T12:00:00Z' }).length === 0, '25/12: sem envio frio');
  ok(rodar('b_limite_dia.js', { input: [{ json: s }], agora: '2027-01-01T12:00:00Z' }).length === 0, '01/01: sem envio frio');
  ok(rodar('b_limite_dia.js', { input: [{ json: s }], agora: '2026-12-22T12:00:00Z' }).length === 1, 'dia útil comum: segue normal');
}

console.log('Places: horário e fotos');
{
  const build = readFileSync(`${R}/build.mjs`, 'utf8');
  ok(/places\.regularOpeningHours,places\.photos/.test(build), 'field mask pede horário e fotos (faixa de preço não muda: já é Enterprise)');
  const f = readFileSync(`${R}/code/a_filtrar_places.js`, 'utf8');
  ok(/tem_horario/.test(f) && /total_fotos/.test(f), 'captação grava tem_horario e total_fotos');
}

console.log(`\nfalhas: ${falhas}`); process.exit(falhas ? 1 : 0);
