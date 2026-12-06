// Fase 1: resultado da variação da vez (28/10: uma por vez, ver b_variacoes.js). "safe" → contato verificado e o lead para
// de gastar crédito; sem confirmação e com variação restante → "proxima" (volta para reservar 1 crédito).
const lead = $('Loop verificação').first().json;
const sd = $getWorkflowStaticData('global');
const execId = String($execution.id);
const st = sd.variacoes && sd.variacoes.exec === execId && sd.variacoes.lead === lead.id
  ? sd.variacoes : { lista: [], idx: 0, verificados: [] };
// Normalmente 1 item (a variação da vez); erro HTTP sem "input" também conta (é inconclusivo). Do "Tem variação?" falso
// chega { email: null }, que não é resultado.
const novos = $input.all().map((i) => i.json).filter((x) => x && (x.input || x.error));
st.verificados.push(...novos);
const res = st.verificados;
const safe = res.find((x) => x.is_reachable === 'safe');
const semCreditos = novos.some((x) => x.sem_creditos === true); // 26/10: Verifalia 402
// 05/12 (decisão do João): com a Verifalia, "unknown" é resultado daquele e-mail, não sinal de bloqueio (era assim no Reacher).
// - unknown: não abre o disjuntor. O lead não é enviado e volta para a fila uma vez; no 2º unknown vira sem_email.
// - O disjuntor só abre em erro da API: autenticação recusada (na hora), créditos esgotados na Verifalia (402, na hora)
//   ou erro HTTP/sem resposta em N leads seguidos (CONFIG.reacherFalhasSeguidasMax).
// - Cota diária esgotada (reserva recusada no banco) não passa por aqui: encerra a verificação normalmente.
const erroApi = res.filter((x) => x.error && !x.sem_creditos);
const auth = res.some((x) => x.auth === true);
const comErro = !safe && erroApi.length > 0;
const soUnknown = !safe && !comErro && !semCreditos && res.some((x) => x.is_reachable === 'unknown');
const incompleto = !safe && (comErro || soUnknown || semCreditos);
const proxima = !safe && !semCreditos && !auth && st.idx + 1 < st.lista.length;
// Disjuntor por LEAD: só conta quando o lead termina; erros de API em N leads SEGUIDOS encerram a fase 1.
if (sd.reacherExec !== execId) { sd.reacherExec = execId; sd.reacherFalhas = 0; }
if (!proxima) sd.reacherFalhas = comErro ? (sd.reacherFalhas || 0) + 1 : soUnknown ? (sd.reacherFalhas || 0) : 0;
const motivoDisjuntor = auth ? 'autenticacao' : semCreditos ? 'creditos' : (!proxima && comErro && sd.reacherFalhas >= CONFIG.reacherFalhasSeguidasMax) ? 'erros' : null;
const disjuntor = !!motivoDisjuntor;
if (disjuntor) sd.disjuntorExec = execId;
// Patch do lead (nó "Marcar verificação (lead)"): confirmado ou todo invalid → verificado (vai para a fila/fallback);
// erro de API → volta numa próxima execução; unknown → volta uma vez, no 2º vira sem_email.
const agora = new Date().toISOString();
const jaUnknown = Number(lead.verificacao_unknown || 0);
const patch = safe || !incompleto ? { verificacao_codigo_em: agora }
  : soUnknown ? (jaUnknown >= 1 ? { verificacao_codigo_em: agora, verificacao_unknown: jaUnknown + 1, status: 'sem_email' } : { verificacao_codigo_em: null, verificacao_unknown: jaUnknown + 1 })
  : { verificacao_codigo_em: null };
return [{ json: {
  lead,
  safe: !!safe,
  incompleto,
  soUnknown,
  disjuntor,
  motivoDisjuntor,
  proxima,
  falhasSeguidas: sd.reacherFalhas,
  semCreditos,
  tentativa: res.length,
  email: safe ? String(safe.input).toLowerCase() : null,
  reacher: safe || null,
  verificados: res.map((x) => ({ email: x.input, status: x.is_reachable || 'erro' })),
  patch,
} }];
