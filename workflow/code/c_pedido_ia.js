// Passo 6: pedido de qualificação da resposta (1ª tentativa ou retry).
const j = $input.first().json;
if (j.messages) return [{ json: { tentativa: j.tentativa, messages: j.messages } }];

const ctx = $('Contexto da resposta').first().json;
const opcoes = ctx.envio.classificacao_ia?.opcoes_horario || [];
// 05/12 (oferta v3): o toque 1 ofereceu N pontos de diagnóstico. "Pode mandar" vira pediu_diagnostico e o rascunho entrega os
// pontos explicados, terminando com uma pergunta que revela a dor. Nada é enviado ao lead: o João revisa e envia pelo Gmail.
const diag = ctx.envio.versao_copy === 'v3' && ctx.envio.diagnostico && (ctx.envio.diagnostico.pontos || []).length ? ctx.envio.diagnostico : null;
const classesDiag = diag ? '"pediu_diagnostico" (aceita receber os pontos do diagnóstico: "pode mandar", "sim", "manda", "quero ver", sem pedir reunião), ' : '';
const regraDiag = diag ? `
- Se "pediu_diagnostico": "resposta_sugerida" é um RASCUNHO para o João revisar, em 1ª pessoa, que entrega os ${diag.n} pontos explicados (um parágrafo curto por ponto, com os números exatos abaixo e o motivo de cada um fazer o cliente escolher o concorrente) e termina com UMA pergunta que revela a dor (ex.: "Hoje, mais ou menos quantos clientes chegam até vocês pelo Google por semana?"). Sem preço, sem reunião, sem prometer resultado, sem casos de sucesso. Pontos:
${diag.pontos.map((p, i) => `${i + 1}. ${p.frase}`).join('\n')}` : '';
const system = `Você analisa respostas de empresas a um e-mail de prospecção da Novax (novax.ia.br). ${CONFIG.oferta}
Responda SOMENTE com um objeto JSON válido — sem markdown, sem texto antes ou depois — exatamente neste formato:
{"classificacao": "...", "escolheu_horario": null, "resumo": "...", "resposta_sugerida": "..."}

- "classificacao": um de ${classesDiag}"interessado" (${diag ? 'quer conversar ou marcar uma reunião' : 'quer conversar, aceita reunião ou responde "sim" à pergunta do e-mail'}), "quer_mais_info" (tem dúvidas, pede detalhes), "sem_interesse" (recusa educada ou não), "descadastro" (pede para não receber mais), "fora_do_escopo" (resposta automática, assunto sem relação, ou não dá para entender).
- "escolheu_horario": ${opcoes.length ? `número de 1 a ${opcoes.length} se a pessoa escolheu uma das opções de horário listadas; senão null` : 'sempre null'}.
- "resumo": até 200 caracteres descrevendo a resposta.
- "resposta_sugerida": se "interessado" ou "quer_mais_info", texto em português do Brasil de 2 a 5 frases, cordial, em primeira pessoa (quem escreve é ${CONFIG.remetente.nomePessoa}, da Novax), explicando em poucas linhas como funcionaria (site simples, atendimento automático, agendamento), respondendo de forma geral às dúvidas (sem preços) e convidando para uma conversa online para mostrar com calma. O e-mail enviado não falou de reunião nem de duração: não escreva "como mencionei", "nossa reunião" nem "30 minutos". NÃO cite datas nem horários (são adicionados automaticamente). Sem assinatura, sem placeholders. Sem elogios sem base nos dados e sem promessas genéricas ("resultados reais", "sem equipe extra", "credibilidade", "aumentar vendas"). Nos outros casos, "".${regraDiag}`;

const user = `E-mail que a Novax enviou (assunto: ${ctx.envio.assunto}):
"""${String(ctx.envio.corpo).slice(0, 1500)}"""
${opcoes.length ? '\nOpções de horário oferecidas:\n' + opcoes.map((o, i) => `${i + 1}) ${o.label}`).join('\n') + '\n' : ''}
Resposta recebida de ${ctx.lead.nome}:
"""${ctx.resposta.texto.slice(0, 2500)}"""`;

return [{ json: { tentativa: 1, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] } }];
