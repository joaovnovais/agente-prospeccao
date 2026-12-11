// 11/12: letra maiúscula solta no fim do nome ("Auto Escola Classe A") é parte do nome, não o conectivo "a".
// Em 10/12 o assunto saiu "2 pontos sobre Auto Escola Classe no Google". Uso: node workflow/tests/nome-letra-final.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const CONFIG = JSON.parse(readFileSync(`${R}/config.json`, 'utf8'));
const LIB = readFileSync(`${R}/code/_lib.js`, 'utf8');
const { nomeCurtoAssunto, nomeExibicao } = new Function('CONFIG', LIB + '; return { nomeCurtoAssunto, nomeExibicao };')(CONFIG);
let falhas = 0; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) falhas++; };
const curto = (nome) => nomeCurtoAssunto({ nome });
ok(curto('Auto Escola Classe A') === 'Auto Escola Classe A', '"Auto Escola Classe A" mantém o A');
ok(curto('AUTO ESCOLA CLASSE A') === 'Auto Escola Classe A', 'caixa alta: "Classe A", não "Classe a"');
ok(nomeExibicao('AUTO ESCOLA CLASSE A') === 'Auto Escola Classe A', 'nomeExibicao: letra final em maiúscula');
ok(nomeExibicao('CASA DA AURORA') === 'Casa da Aurora', 'nomeExibicao: conectivo no meio continua minúsculo');
ok(curto('Escritório de Advocacia Dra.') === 'Escritório de Advocacia', 'título de pessoa no fim continua saindo');
ok(curto('Clínica Vida e') === 'Clínica Vida', 'conectivo minúsculo no fim continua saindo');
ok(curto('Auto Escola A B C D E') === 'Auto Escola A B', 'nome cortado em 4 palavras: letra do meio não é tratada como fim do nome');
ok(curto('Mecânica do Zé - Centro') === 'Mecânica do Zé', 'separador continua cortando');
console.log(falhas ? `\n${falhas} falha(s)` : '\nOK');
process.exit(falhas ? 1 : 0);
