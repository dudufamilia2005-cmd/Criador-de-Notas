// Tela da supervisão: escolhe em quais pendências a ferramenta vai pedir que se
// tente o contato com o requerente antes de emitir a nota. Ver invariante 8 no
// CLAUDE.md — a trava vale no servidor, e esta tela só decide quem a tem.
'use strict';

const $ = (id) => document.getElementById(id);

let CAT = null;
let liberacao = null;            // prova assinada, devolvida por api/liberar
let apenasMarcadas = false;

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
    if (e.resolucao_direta) {
      const p = document.createElement('span');
      p.className = 'pilula';
      p.textContent = 'pede contato antes';
      meta.append(p);
    }
    const aviso = document.createElement('span');
    aviso.className = 'aviso-item';
    meta.append(aviso);
    texto.append(meta);

    item.append(cx, texto);
    lista.append(item);
  }
}

async function alterna(e, cx, item) {
  const querida = cx.checked;
  const aviso = item.querySelector('.aviso-item');
  aviso.textContent = '';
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
    if (apenasMarcadas && !querida) return desenha();
    desenha();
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
