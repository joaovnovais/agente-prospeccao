// Passo 3: monta o pedido à IA. Modo "texto": e-mail já confirmado na fase 1 → só assunto/corpo.
// Modo "fallback": nenhuma variação do nome passou → IA sugere e-mails alternativos + texto.
// Recebe tanto a 1ª tentativa (de "Cabe no limite?") quanto retries (de "Preparar retry - e-mail").
const j = $input.first().json;
// 05/12: na 1ª tentativa a entrada é a linha de "Buscar concorrência (lead)"; o lead vem de "Checar limite (lead)".
const lead = j.lead || $('Checar limite (lead)').first().json.lead;
// 13/10 (c): teto diário de chamadas do fallback (CONFIG.maxChamadasFallbackDia), contando 1ª tentativa e novas tentativas.
// O modo "texto" (e-mail já confirmado) não conta nem é barrado. Contador no static data do workflow, por dia em BRT
// (persiste entre execuções de produção do mesmo dia). Estourou → "Teto do fallback?" encerra o loop (como a cota da IA).
if (lead.fila?.modo !== 'texto') {
  const sd = $getWorkflowStaticData('global');
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.agenda.fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (!sd.fallbackDia || sd.fallbackDia.dia !== dia) sd.fallbackDia = { dia, chamadas: 0 };
  if (sd.fallbackDia.chamadas >= CONFIG.maxChamadasFallbackDia) return [{ json: { lead, teto_fallback: true, chamadas_fallback: sd.fallbackDia.chamadas } }];
  sd.fallbackDia.chamadas++;
}
if (j.messages) return [{ json: { lead: j.lead, tentativa: j.tentativa, messages: j.messages } }];

// 05/12 (oferta v3): pontos do diagnóstico a partir do lead e da concorrência na base (mesmo nicho e cidade).
// Com 2 ou mais pontos, o toque 1 sai na v3; com menos, na copy v2 (decisão do João, 05/12). O diagnóstico vai junto
// com o lead até "Resultado envio", que grava versão e pontos em prospeccao_envios.
let rowConc = null;
try { rowConc = $('Buscar concorrência (lead)').first().json; } catch (e) { rowConc = null; }
if (!rowConc || rowConc.n == null) rowConc = null;
lead.diag = diagnosticoV3(lead, rowConc);
const fallback = lead.fila?.modo !== 'texto';
const tentadas = variantesEmail(lead.nome, lead.cidade).filter(emailPossivel);
const formato = fallback ? '{"candidatos_email": ["..."], "assunto": "...", "corpo": "..."}' : '{"assunto": "...", "corpo": "..."}';
const regrasEmail = !fallback ? '' : `
Regras para "candidatos_email" (2 a 5 itens):
- Endereços prováveis da própria empresa, SOMENTE no domínio gmail.com (outros provedores não podem ser verificados).
- Use pelo menos duas palavras do nome da empresa; nunca só um primeiro nome de pessoa.
- Estes já foram testados e NÃO existem, não repita: ${tentadas.join(', ') || 'nenhum'}.
- Tente abreviações e formas curtas do nome (usuário do Gmail tem no máximo 30 caracteres), sem acentos, espaços ou pontuação.
- Somente letras minúsculas. Nunca invente nomes de pessoas.
`;
// Copy v2 (12/10): e-mail de uma pessoa para outra. O formato do assunto é sorteado pelo código (formatoAssunto) e o
// prompt já recebe o texto pronto quando o nome cabe (até 4 palavras); o validador (checarAssuntoV2/checarCorpoV2) repete as regras.
const pessoa = CONFIG.remetente.nomePessoa;
if (lead.diag.elegivel) {
  const d = lead.diag;
  const assuntoV = assuntoV3(lead, d);
  const nomeV = nomeCurtoAssunto(lead);
  const notaTxt = citaNotaV3(lead) ? `nota ${fmtNota(lead.rating)} com ${lead.total_avaliacoes} avaliações` : null;
  // 06/12 (revisão da sombra): dor A sem agendamento (gráfica e vidraçaria receberam "levando também o agendamento").
  // 06/12 (ajustes finais): "concorrente" só na frase fixa, então a dor e as aberturas não usam a palavra.
  // 09/12 (v3-ajuste-texto): a dor A gerava "pode ligar para outro antes de chegar até vocês"; agora é genérica.
  const dor = { A: 'quem procura o serviço compara os perfis no Google antes de escolher',
    B: 'quem procura produtos no Google compara as opções antes de chamar no WhatsApp',
    C: 'quem decide onde comer olha o Google primeiro (cardápio, horário, pedido pelo WhatsApp)' }[d.versao];
  const exemploV3 = {
    A: `{"assunto": "...", "corpo": "Olá! Quem procura oficina mecânica em Cidade Exemplo compara os perfis no Google antes de escolher. A Exemplo Mecânica tem nota 4,6 com 31 avaliações. Encontrei 3 pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?"}`,
    B: `{"assunto": "...", "corpo": "Olá! Comparei o perfil da Exemplo Materiais no Google com outros 7 negócios de material de construção em Cidade Exemplo. Vocês têm nota 4,4 com 23 avaliações. Encontrei 2 pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?"}`,
    C: `{"assunto": "...", "corpo": "Olá! Quem decide onde comer em Cidade Exemplo olha o cardápio e o horário no Google primeiro. A Exemplo Lanches tem nota 4,5 com 40 avaliações. Encontrei 3 pontos que podem fazer o cliente escolher o concorrente. Posso te mandar?"}` }[d.versao];
  // 09/12 (v3-ajuste-texto, checagem de 09/12): a IA escrevia "pode ligar para outro antes de chegar até vocês",
  // "encontrei" duas vezes e "antes de ligar para a {EMPRESA}". Agora a frase 1 é a comparação (como no texto fixo) ou um
  // contexto curto e genérico SEM o nome da empresa; o nome entra na frase da nota ou em "Analisei o perfil da … no Google.".
  const comp = !!(d.busca && d.compat && d.outros >= 1);
  const modeloContexto = d.busca && ({ A: `Quem procura ${d.busca} em ${lead.cidade} compara os perfis no Google antes de escolher.`,
    B: `Quem busca ${d.busca} em ${lead.cidade} compara as opções no Google antes de chamar no WhatsApp.`,
    C: `Quem decide onde comer em ${lead.cidade} olha o cardápio e o horário no Google primeiro.` }[d.versao]);
  let frase12;
  if (!d.busca) {
    frase12 = `1. "Olá!" e a frase "Analisei o perfil da ${nomeV} no Google." (pode trocar "da" por "do" se soar melhor). Só isso nesta frase:
   NÃO diga qual é o ramo, NÃO use "uma opção" nem descreva o negócio de forma vaga.
2. ${notaTxt ? `UMA frase "Vocês têm ${notaTxt}." (sem elogio).` : 'PULE esta frase: NÃO cite nota, estrelas nem número de avaliações.'}`;
  } else if (comp) {
    frase12 = `1. "Olá!" e a frase "Comparei o perfil da ${nomeV} no Google com outros ${d.outros} negócios de ${d.categoria} em ${lead.cidade}." (pode trocar "da" por "do").
   Esses ${d.outros} são da NOSSA base: nunca diga que aparecem na busca, que estão ao lado nem que são todos os da cidade.
2. ${notaTxt ? `UMA frase "Vocês têm ${notaTxt}." (sem elogio).` : 'PULE esta frase: NÃO cite nota, estrelas nem número de avaliações.'}`;
  } else {
    frase12 = `1. "Olá!" e UMA frase curta e genérica de contexto (no máximo 16 palavras), SEM o nome da empresa. Dor deste tipo de negócio: ${dor}.
   Modelo (pode variar levemente as palavras): "${modeloContexto}"
   NÃO cite número de concorrentes nem "outros N negócios".
2. ${notaTxt ? `UMA frase "A ${nomeV} tem ${notaTxt}." (sem elogio; pode trocar "A" por "O").` : `A frase "Analisei o perfil da ${nomeV} no Google." (pode trocar "da" por "do").`}`;
  }
  const systemV3 = `Você escreve, em nome de ${pessoa} (dono da Novax), o PRIMEIRO e-mail para uma pequena empresa. Você age como um vendedor consultivo:
abre com uma dor específica e real, conta que encontrou alguns pontos no perfil da empresa no Google e pede um "sim" pequeno (se pode mandar os pontos). Você NÃO vende nada neste e-mail.
Responda SOMENTE com um objeto JSON válido — sem markdown, sem texto antes ou depois — exatamente neste formato:
${formato}
${regrasEmail}
"assunto": copie EXATAMENTE este texto, letra por letra: "${assuntoV}".

"corpo" (português do Brasil, voz do dono, 1ª pessoa, direto, sem jargão). 06/12: estrutura FIXA, um parágrafo, frases curtas
(no máximo 18 palavras cada), uma ideia por frase, no máximo ${(V3.palavrasMax || 70) - 10} palavras:
${frase12}
3. A frase "Encontrei ${d.n} pontos que podem fazer o cliente escolher o concorrente." (mantenha "${d.n} pontos que podem fazer o cliente escolher o concorrente", com o número em algarismo). NÃO revele quais são os pontos.
4. Termine com a pergunta única, exatamente: "Posso te mandar?"
- Cite a empresa como "${nomeV}" e a cidade ${lead.cidade}. Uma única pergunta em todo o texto (a do final).
- A palavra "Encontrei" aparece UMA única vez, na frase dos pontos. Para a nota, use "tem nota" (nunca "encontrei nota").
- NUNCA escreva "ligar para outro", "chegar até vocês" nem use o nome da empresa como destino ("ligar para a ${nomeV}", "chegar à ${nomeV}").
- A frase de contexto NÃO usa a palavra "concorrente" (ela aparece uma única vez, na frase dos pontos) e NÃO termina com oração no gerúndio (nada de ", podendo…").
- NÃO use travessão (— ou –) para encadear ideias, nem as palavras "exatamente" e "diagnóstico".${d.versao === 'B' ? `
- É uma LOJA: fale de produtos, catálogo e WhatsApp. NÃO fale de serviços, agendamento, consultas, reservas nem atendimento.` : `
- NÃO fale de agendamento.`}
- PROIBIDO neste e-mail: oferecer site ou falar de site; automação, IA ou robô; preço, valor, plano ou orçamento; reunião, conversa, ligação ou call; casos de sucesso, clientes, depoimentos ou resultados da Novax; urgência ("só hoje", "últimas vagas", "promoção"); elogios ("ótimo", "excelente", "referência", "reputação", "bem avaliada"); promessas ("aumentar vendas", "garantia", "resultados").
- Use SOMENTE os números fornecidos. Acentuação correta em todas as palavras. Sem links, emojis, colchetes ou chaves.
- Sem saudação final, assinatura ou rodapé (são adicionados automaticamente).

Exemplo de estrutura (empresa fictícia; não copie frases nem dados):
${exemploV3}`;
  const userV3 = `Empresa: ${lead.nome} (cite como "${nomeV}")
Tipo no Google Maps: ${lead.tipo_google || 'não informado'}
Cidade: ${lead.cidade}/${lead.estado}
Busca do cliente: ${d.busca ? `"${d.busca} em ${lead.cidade}"` : 'não informar o ramo'}
${notaTxt ? `Avaliação no Google: ${notaTxt}` : 'Avaliação no Google: não citar'}
${d.compat && d.outros >= 1 ? `Comparação (nossa base, não é o resultado da busca): outros ${d.outros} negócios de ${d.categoria} em ${lead.cidade}` : 'Comparação com concorrentes: não citar'}
Pontos encontrados: ${d.n}`;
  return [{ json: { lead, tentativa: 1, messages: [{ role: 'system', content: systemV3 }, { role: 'user', content: userV3 }] } }];
}
const L = CONFIG.corpoLimites;
// 21/10: a forma curta do nome vem pronta do código para todo lead (nomeCurtoAssunto) — a IA não escolhe mais.
const nomeTxt = nomeCurtoAssunto(lead);
const assuntoPronto = montarAssunto(formatoAssunto(lead), lead, nomeTxt);
const plural = nomeSugerePlural(lead.nome);
const pergunta = plural ? `Faz sentido eu explicar a vocês, em poucas linhas, como isso funcionaria para ${nomeTxt}?`
  : `Faz sentido eu te explicar, em poucas linhas, como isso funcionaria para ${nomeTxt}?`;
const citaNota = lead.rating != null && lead.total_avaliacoes != null && lead.total_avaliacoes >= CONFIG.minAvaliacoesParaCitarNota;
const regraNota = citaNota
  ? `cite uma única vez, logo depois do nome, exatamente "(nota ${fmtNota(lead.rating)}, ${lead.total_avaliacoes} avaliações)"`
  : 'NÃO cite nota, estrelas nem número de avaliações, nem por extenso ("uma avaliação", "cinco estrelas")';
// 05/11: loja/varejo pelo tipo do Google (ehVarejo) → produtos, catálogo e WhatsApp; nada de serviços nem agendamento.
const varejo = ehVarejo(lead);
const frase3 = varejo
  ? '3. Uma frase concreta com o que um site simples resolve para uma loja: mostrar os produtos ou as categorias (catálogo), endereço e horário de funcionamento e um botão de WhatsApp para tirar dúvidas e fazer pedidos, sem prometer resultado. É uma LOJA: NÃO fale de serviços, agendamento, consultas nem reservas.'
  : '3. Uma frase concreta com o que um site simples resolve para esse ramo (ex.: mostrar serviços ou áreas de atuação, endereço e horário, botão de WhatsApp, agendamento), sem prometer resultado.';
const exemplo = varejo
  ? `{"assunto": "Uma ideia para Exemplo Agropecuária", "corpo": "Olá! Sou o ${pessoa}, da Novax. Pesquisei lojas agropecuárias em Cidade Exemplo no Google e o perfil da Exemplo Agropecuária (nota 4,7, 22 avaliações) apareceu sem site, então quem procura um produto não consegue ver o que a loja tem antes de sair de casa.\\n\\nUm site simples pode mostrar as principais categorias de produtos, o endereço e o horário, com um botão de WhatsApp para dúvidas e pedidos. Faz sentido eu te explicar, em poucas linhas, como isso funcionaria para a Exemplo Agropecuária?"}`
  : `{"assunto": "Uma ideia para Exemplo Advocacia", "corpo": "Olá! Sou o ${pessoa}, da Novax. Pesquisei escritórios de advocacia em Cidade Exemplo no Google e o perfil do Exemplo Advocacia (nota 4,4, 29 avaliações) apareceu sem site, então quem quer ver áreas de atuação ou agendar uma consulta não tem para onde ir.\\n\\nA Novax cria sites simples para escritórios, com agendamento e resposta automática pelo WhatsApp. Faz sentido eu te explicar, em poucas linhas, como isso funcionaria para o Exemplo Advocacia?"}`;
const system = `Você escreve, em nome de ${pessoa}, da Novax (novax.ia.br), o primeiro e-mail para uma pequena empresa. ${varejo ? CONFIG.ofertaVarejo : CONFIG.oferta}
Responda SOMENTE com um objeto JSON válido — sem markdown, sem texto antes ou depois — exatamente neste formato:
${formato}
${regrasEmail}
"assunto": copie EXATAMENTE este texto, letra por letra, sem acrescentar, tirar ou trocar nada (nem maiúsculas, nem pontuação): "${assuntoPronto}".
- Ao citar a empresa no corpo, use a forma "${nomeTxt}".

"corpo": e-mail curto de uma pessoa para outra, em português do Brasil, nesta ordem:
1. Comece exatamente com "Olá! Sou o ${pessoa}, da Novax."
2. Uma observação neutra: você pesquisou o ramo da empresa em ${lead.cidade} no Google e o perfil de ${nomeTxt} apareceu sem site; ${regraNota}.
${frase3}
4. Termine com esta pergunta: "${pergunta}"
- ${L.palavrasMin} a ${L.palavrasMax} palavras, 3 a 5 frases curtas, no máximo 2 parágrafos.
- ${plural ? 'Trate por "vocês" (o nome indica mais de uma pessoa).' : 'Trate a pessoa por "você" ou "te" (singular). Nunca "vocês".'} Nada de formas com gênero ("convidá-lo", "convidá-la", "convidá-los", "Prezado(a)").
- Descreva o ramo apenas pelo nome da empresa e pelo tipo informado pelo Google Maps. Não afirme ramo nem especialidade que não esteja nesses dados (ex.: não chame uma clínica de estética de "odontológica" nem de "dental").
- Acentuação correta em TODAS as palavras (ex.: "clínica", "não", "avaliações", "horário", "você") — nunca "clinica", "nao", "avaliacoes".
- Use SOMENTE os dados fornecidos (nome, tipo, cidade, nota, número de avaliações, ausência de site). Números sempre em algarismos, copiados dos dados.
- NÃO elogie nem qualifique a empresa (proibido: "ótimo", "excelente", "referência", "bem avaliada", "boa avaliação", "boas avaliações", "muitas avaliações", "reputação", "nota alta").
- NÃO use promessas genéricas (proibido: "sem precisar de equipe extra", "resultados reais", "mais credibilidade", "aumentar vendas", "garantia").
- NÃO use: "Olá, vi que", "Olá, equipe", "lacuna", "dificulta", "resolveria", "reunião", "30 minutos", "gratuita", "Gostaria de", "presença digital", "site profissional". Diga "site simples" ou só "site".
- Sem preços, sem emojis, sem links, sem colchetes nem chaves, sem saudação final, assinatura ou rodapé (são adicionados automaticamente).

Exemplo do tom (empresa fictícia, não copie os dados):
${exemplo}`;

const user = `Empresa: ${lead.nome}
Tipo no Google Maps: ${lead.tipo_google || 'não informado (use só o nome da empresa)'}
Cidade: ${lead.cidade}/${lead.estado}
Endereço: ${lead.endereco || 'não informado'}
Avaliação no Google: ${lead.rating != null ? fmtNota(lead.rating) : 'sem nota'} (${lead.total_avaliacoes ?? 0} avaliações)
Site: nenhum cadastrado no Google Maps`;

return [{ json: { lead, tentativa: 1, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] } }];
