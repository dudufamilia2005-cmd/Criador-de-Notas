// Tela da supervisão: escolhe em quais pendências a ferramenta vai pedir que se
// tente o contato com o requerente antes de emitir a nota. Ver invariante 8 no
// CLAUDE.md — a trava vale no servidor, e esta tela só decide quem a tem.
'use strict';

const $ = (id) => document.getElementById(id);

let CAT = null;
let liberacao = null;            // prova assinada, devolvida por api/liberar
let apenasMarcadas = false;
let somenteLeitura = false;   // site publicado: consulta, sem gravar

async function requisicao(caminho, opcoes = {}) {
  const headers = new Headers(opcoes.headers || {});
  if (opcoes.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  let resposta;
  try {
    resposta = await fetch(caminho, {...opcoes, headers});
  } catch (_erro) {
    // O fetch só rejeita quando a requisição não chega: servidor fechado, porta
    // trocada, rede fora. "Failed to fetch" não diz nada a quem está no balcão.
    throw new Error('Não foi possível falar com o servidor da nota. Verifique se a '
                  + 'janela "Nota devolutiva" continua aberta e tente de novo.');
  }
  const texto = await resposta.text();
  let dados = {};
  try {
    dados = texto ? JSON.parse(texto) : {};
  } catch (_erro) {
    throw new Error('O servidor respondeu em um formato inesperado. Atualize a página.');
  }
  if (!resposta.ok) {
    throw new Error(dados.erro || `Não foi possível concluir a operação (${resposta.status}).`);
  }
  return dados;
}

// ------------------------------------------------------------------ a porta

// O modo e descoberto antes da senha: no site publicado o disco e somente
// leitura e a marcacao nao grava (invariante 7-A). Dizer isso de saida evita o
// clique que so falha depois - era o que acontecia.
async function descobreModo() {
  try {
    const cat = await requisicao('api/catalogo');
    somenteLeitura = !!cat.somente_leitura;
  } catch (_erro) {
    // sem rede, a senha dira o que houve
  }
}

async function entrar() {
  const erro = $('porta-erro');
  erro.hidden = true;
  $('entrar').disabled = true;
  try {
    const res = await requisicao('api/liberar', {
      method: 'POST', body: JSON.stringify({ senha: $('senha').value }),
    });
    if (!res.ok) {
      erro.textContent = res.erro || 'Senha incorreta.';
      erro.hidden = false;
      $('senha').select();
      return;
    }
    liberacao = res.liberacao;
    CAT = await requisicao('api/catalogo');
    if (somenteLeitura) aplicaMarcasDaAba(CAT);
    $('porta').hidden = true;
    $('painel').hidden = false;
    desenha();
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
  } finally {
    $('entrar').disabled = false;
  }
}

// ------------------------------------------------------------------- a lista

function marcadas() {
  return CAT.exigencias.filter(e => e.resolucao_direta);
}

function contar() {
  const n = marcadas().length;
  $('contagem').textContent = n === 0 ? 'nenhuma pendência marcada'
                            : n === 1 ? '1 pendência marcada'
                            : `${n} pendências marcadas`;
  const b = $('apenas-marcadas');
  b.classList.toggle('ligado', apenasMarcadas);
  b.setAttribute('aria-pressed', String(apenasMarcadas));
}

function desenha() {
  const termo = $('filtro').value.trim().toLowerCase();
  const lista = $('lista');
  lista.textContent = '';
  contar();

  const visiveis = CAT.exigencias.filter(e =>
    (!apenasMarcadas || e.resolucao_direta) &&
    (!termo || (e.rotulo + ' ' + e.assunto).toLowerCase().includes(termo)));

  if (!visiveis.length) {
    const v = document.createElement('div');
    v.className = 'vazio';
    v.textContent = apenasMarcadas && !marcadas().length
      ? 'Nenhuma pendência marcada ainda.'
      : 'Nenhuma pendência com esse termo.';
    lista.append(v);
    return;
  }

  for (const e of visiveis) {
    const item = document.createElement('label');
    item.className = 'item' + (e.resolucao_direta ? ' marcado' : '');

    const cx = document.createElement('input');
    cx.type = 'checkbox';
    cx.checked = !!e.resolucao_direta;
    cx.addEventListener('change', () => alterna(e, cx, item));

    const texto = document.createElement('div');
    const nome = document.createElement('div');
    nome.className = 'nome';
    nome.textContent = e.rotulo;
    texto.append(nome);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const aviso = document.createElement('span');
    aviso.className = 'aviso-item';
    meta.append(aviso);
    texto.append(meta);

    item.append(cx, texto);
    pilula(item, e.resolucao_direta);
    lista.append(item);
  }
}

// A pilula entra e sai sozinha, sem refazer o item: ver o porque em alterna().
function pilula(item, mostrar) {
  const meta = item.querySelector('.meta');
  const atual = meta.querySelector('.pilula');
  if (mostrar && !atual) {
    const p = document.createElement('span');
    p.className = 'pilula';
    p.textContent = 'pede contato antes';
    meta.prepend(p);
  } else if (!mostrar && atual) {
    atual.remove();
  }
}

// No site publicado o catalogo nao e gravavel, entao a marcacao vive na aba, em
// sessionStorage: a tela da nota le de la e a trava funciona de ponta a ponta,
// o que permite demonstrar o fluxo inteiro pelo link. Fechou a aba, volta ao que
// o arquivo diz. No cartorio isto nao roda - la quem manda e o arquivo.
const CHAVE_DEMO = 'tratativa-demo';

function aplicaMarcasDaAba(cat) {
  let marcas = {};
  try { marcas = JSON.parse(sessionStorage.getItem(CHAVE_DEMO) || '{}'); } catch (_e) { return; }
  for (const e of cat.exigencias) {
    if (e.id in marcas) e.resolucao_direta = marcas[e.id];
  }
}

function guardaNaAba(id, marcada) {
  let marcas = {};
  try { marcas = JSON.parse(sessionStorage.getItem(CHAVE_DEMO) || '{}'); } catch (_e) {}
  marcas[id] = marcada;
  try { sessionStorage.setItem(CHAVE_DEMO, JSON.stringify(marcas)); } catch (_e) {}
}

async function alterna(e, cx, item) {
  const querida = cx.checked;
  const aviso = item.querySelector('.aviso-item');
  aviso.textContent = '';

  if (somenteLeitura) {
    guardaNaAba(e.id, querida);
    e.resolucao_direta = querida;
    item.classList.toggle('marcado', querida);
    pilula(item, querida);
    if (apenasMarcadas && !querida) return desenha();
    return contar();
  }

  cx.disabled = true;
  try {
    const res = await requisicao('api/tratativa', {
      method: 'POST',
      body: JSON.stringify({ id: e.id, marcada: querida, liberacao }),
    });
    if (!res.ok) {
      cx.checked = !querida;                 // o catálogo não mudou; a tela não finge que sim
      aviso.textContent = res.erro || 'Não foi possível gravar.';
      return;
    }
    e.resolucao_direta = querida;
    item.classList.toggle('marcado', querida);
    pilula(item, querida);
    // So redesenha quando o item precisa SAIR da lista. Refazer os 77 a cada
    // clique perdia a posicao da rolagem e trocava os elementos sob o cursor -
    // quem marcasse duas seguidas clicaria no lugar errado.
    if (apenasMarcadas && !querida) return desenha();
    contar();
  } catch (erro) {
    cx.checked = !querida;
    aviso.textContent = erro.message;
  } finally {
    cx.disabled = false;
  }
}

// ------------------------------------------------------------------- ligação

$('entrar').addEventListener('click', () => entrar());
$('senha').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') entrar(); });
$('filtro').addEventListener('input', () => desenha());
$('apenas-marcadas').addEventListener('click', () => {
  apenasMarcadas = !apenasMarcadas;
  desenha();
});
$('senha').focus();
descobreModo();
