// Tela da nota devolutiva. Conversa com o servidor local em notadev/servidor.py.
'use strict';

let CAT = null;                    // catalogo vindo do servidor
const selecionadas = new Set();
let apenasSelecionadas = false;            // filtro: esconder o que ainda não foi selecionado
const valores = new Map();         // "exigencia|campo" -> texto digitado
let liberacao = null;              // prova assinada de que a supervisao liberou

const $ = (id) => document.getElementById(id);

// Fecha qualquer caixa de marcação aberta ao clicar fora ou apertar Esc. Um
// ouvinte so, montado uma vez: a lista de exigencias e redesenhada a cada
// filtro, e um ouvinte por campo se acumularia a cada redesenho.
// O painel e 'position: fixed' e recebe as coordenadas do gatilho a cada
// abertura. Motivo: a coluna dos campos rola e tem tres ancestrais que cortam o
// que transborda (.grupo, .campos, .cartao) - em 'absolute' o painel aparecia
// como uma listra de 5 px, o resto ficava fora do recorte.
function posicionaMulti(caixa) {
  const gatilho = caixa.querySelector('.multi-gatilho');
  const painel = caixa.querySelector('.multi-painel');
  if (!gatilho || !painel || painel.hidden) return;
  const r = gatilho.getBoundingClientRect();
  const abaixo = window.innerHeight - r.bottom - 12;
  const acima = r.top - 12;
  const paraCima = abaixo < 180 && acima > abaixo;   // sem espaco embaixo, abre para cima
  painel.style.left = r.left + 'px';
  painel.style.width = r.width + 'px';
  painel.style.maxHeight = Math.min(320, paraCima ? acima : abaixo) + 'px';
  if (paraCima) {
    painel.style.top = 'auto';
    painel.style.bottom = (window.innerHeight - r.top + 4) + 'px';
  } else {
    painel.style.bottom = 'auto';
    painel.style.top = (r.bottom + 4) + 'px';
  }
}

// Rolagem e redimensionamento nao fecham a caixa: ela e reposicionada, para nao
// descolar do gatilho. Rolar dentro do proprio painel tambem passa por aqui, e
// nesse caso o gatilho nao se moveu - reposicionar e inofensivo.
function reposicionaMultiplos() {
  for (const painel of document.querySelectorAll('.multi-painel:not([hidden])')) {
    posicionaMulti(painel.closest('.multi'));
  }
}
window.addEventListener('resize', reposicionaMultiplos);
document.addEventListener('scroll', reposicionaMultiplos, true);

function fechaMultiplos(alvoClique) {
  for (const painel of document.querySelectorAll('.multi-painel:not([hidden])')) {
    const caixa = painel.closest('.multi');
    if (alvoClique && caixa && caixa.contains(alvoClique)) continue;
    painel.hidden = true;
    caixa?.querySelector('.multi-gatilho')?.setAttribute('aria-expanded', 'false');
  }
}
document.addEventListener('click', (ev) => fechaMultiplos(ev.target));
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fechaMultiplos(null); });

function escaparHtml(valor) {
  const elemento = document.createElement('span');
  elemento.textContent = String(valor ?? '');
  return elemento.innerHTML;
}

async function requisicao(caminho, opcoes = {}) {
  const headers = new Headers(opcoes.headers || {});
  if (opcoes.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // O fetch so rejeita quando a requisicao nao chega: servidor fechado, porta
  // trocada, rede fora. O navegador chama isso de "Failed to fetch", que nao
  // diz nada a quem esta no balcao - e a causa quase sempre e a janela da
  // ferramenta ter sido fechada.
  let resposta;
  try {
    resposta = await fetch(caminho, {...opcoes, headers});
  } catch (_erro) {
    throw new Error('Não foi possível falar com o servidor da nota. Verifique se a '
                  + 'janela "Nota devolutiva" continua aberta e tente de novo.');
  }
  const texto = await resposta.text();
  let dados = {};
  try {
    dados = texto ? JSON.parse(texto) : {};
  } catch (_erro) {
    throw new Error('O servidor respondeu em um formato inesperado. Atualize a página e tente novamente.');
  }

  if (!resposta.ok) {
    throw new Error(dados.detail || dados.erro || `Não foi possível concluir a operação (${resposta.status}).`);
  }
  return dados;
}

async function iniciar() {
  CAT = await requisicao('api/catalogo');

  // No site publicado o catalogo nao e gravavel, e a tela da supervisao guarda
  // a marcacao na aba (sessionStorage). Ler aqui faz a trava valer de ponta a
  // ponta pelo link: marca la, aparece aqui. No cartorio isto nao roda - o
  // arquivo ja vem com a marcacao e e ele quem manda.
  if (CAT.somente_leitura) {
    let marcas = {};
    try { marcas = JSON.parse(sessionStorage.getItem('tratativa-demo') || '{}'); } catch (_e) {}
    for (const e of CAT.exigencias) {
      if (e.id in marcas) e.resolucao_direta = marcas[e.id];
    }
  }

  for (const e of CAT.especies) {
    const o = document.createElement('option');
    o.value = e.id; o.textContent = e.rotulo;
    $('especie').appendChild(o);
  }
  desenhaLista();
  desenhaCampos();

  $('filtro').addEventListener('input', desenhaLista);
  $('apenas-selecionadas').addEventListener('click', () => {
    apenasSelecionadas = !apenasSelecionadas;
    desenhaLista();
  });
  $('gerar').addEventListener('click', () => gerar());
  for (const id of ['especie', 'titulo', 'judicial'])
    $(id).addEventListener('input', pedePrevia);
  $('judicial').addEventListener('change', pedePrevia);
  atualizaPrevia();
  $('modal-fechar').addEventListener('click', () => $('modal').hidden = true);
}

function desenhaLista() {
  const termo = $('filtro').value.trim().toLowerCase();
  const lista = $('lista');
  lista.textContent = '';

  const visiveis = CAT.exigencias.filter(e =>
    (!apenasSelecionadas || selecionadas.has(e.id)) &&
    (!termo || (e.rotulo + ' ' + e.assunto + ' ' + e.defeito).toLowerCase().includes(termo)));

  atualizaAlternador();

  if (!visiveis.length) {
    lista.innerHTML = '<div class="vazio">'
      + (apenasSelecionadas && !selecionadas.size ? 'Nenhuma pendência selecionada ainda.'
         : apenasSelecionadas ? 'Nenhuma das selecionadas atende a esse termo.'
         : 'Nenhuma pendência com esse termo.')
      + '</div>';
    return;
  }

  for (const e of visiveis) {
    const div = document.createElement('label');
    div.className = 'item' + (selecionadas.has(e.id) ? ' marcado' : '');

    const cx = document.createElement('input');
    cx.type = 'checkbox';
    cx.checked = selecionadas.has(e.id);
    cx.addEventListener('change', async () => {
      // So a marcacao passa pela trava; desmarcar nunca pede nada.
      if (cx.checked && e.resolucao_direta) {
        cx.checked = false;
        if (!await pedeLiberacao(e.rotulo)) return;
        cx.checked = true;
      }
      cx.checked ? selecionadas.add(e.id) : selecionadas.delete(e.id);
      div.classList.toggle('marcado', cx.checked);
      desenhaCampos();
      atualizaContagem();
      pedePrevia();
      if (apenasSelecionadas && !cx.checked) desenhaLista();
      else atualizaAlternador();
    });

    const texto = document.createElement('div');
    const nome = document.createElement('div');
    nome.className = 'nome';
    nome.textContent = e.rotulo;
    const meta = document.createElement('div');
    meta.className = 'meta';
    if (!e.revisado) {
      const p = document.createElement('span');
      p.className = 'pilula';
      p.textContent = 'não revisada';
      meta.append(p);
    }
    if (!e.fundamentos && !e.precedentes) {
      const p = document.createElement('span');
      p.className = 'pilula';
      p.textContent = 'sem lei citada';
      meta.append(p);
    }
    if (e.impossibilidade) {
      const p = document.createElement('span');
      p.className = 'pilula impossivel';
      p.textContent = 'devolve o título';
      meta.append(p);
    }
    texto.append(nome);
    if (meta.childElementCount) texto.append(meta);
    div.append(cx, texto);
    lista.append(div);
  }
}

function atualizaAlternador() {
  const b = $('apenas-selecionadas');
  b.textContent = selecionadas.size
    ? `Apenas selecionadas (${selecionadas.size})`
    : 'Apenas selecionadas';
  b.classList.toggle('ligado', apenasSelecionadas);
  b.setAttribute('aria-pressed', String(apenasSelecionadas));
}

function desenhaCampos() {
  const alvo = $('campos');
  alvo.textContent = '';

  if (!selecionadas.size) {
    alvo.innerHTML = '<div class="vazio">Selecione as pendências ao lado.</div>';
    return;
  }

  for (const e of CAT.exigencias.filter(x => selecionadas.has(x.id))) {
    const g = document.createElement('div');
    g.className = 'grupo';
    const h = document.createElement('h3');
    h.textContent = e.rotulo;
    g.append(h);

    if (!e.campos.length) {
      const p = document.createElement('div');
      p.className = 'nada';
      p.textContent = 'Não pede nenhum dado.';
      g.append(p);
    }

    for (const c of e.campos) {
      const info = CAT.campos[c] || {};
      const exemplo = (e.exemplos && e.exemplos[c]) || info.exemplo || '';
      const linha = document.createElement('div');
      linha.className = 'linha';

      const lab = document.createElement('label');
      lab.textContent = info.rotulo || c;
      // opcional de dois jeitos: campo com 'padrao', ou usado só dentro de
      // colchetes na exigência — aí o trecho inteiro some se ficar vazio
      const opcional = info.padrao || !(e.obrigatorios || []).includes(c);
      if (opcional) {
        const op = document.createElement('span');
        op.className = 'opcional';
        op.textContent = ' (opcional)';
        lab.append(op);
      }
      // Lista fechada com 'multiplos' vira uma caixa que abre: fechada mostra o
      // resumo do que foi marcado; aberta, a lista com uma marcação por item.
      // Doze itens sempre à mostra viravam uma parede na tela. O valor guardado
      // é o texto dos marcados unido por "; ", na ordem da lista, de modo que
      // servidor, redator e .docx continuam recebendo uma string.
      if (info.opcoes && info.multiplos) {
        const caixa = document.createElement('div');
        caixa.className = 'multi';

        const gatilho = document.createElement('button');
        gatilho.type = 'button';
        gatilho.className = 'multi-gatilho';
        const resumo = document.createElement('span');
        resumo.className = 'multi-resumo';
        const seta = document.createElement('span');
        seta.className = 'multi-seta';
        seta.textContent = '▾';
        gatilho.append(resumo, seta);

        const painel = document.createElement('div');
        painel.className = 'multi-painel';
        painel.hidden = true;

        const atuais = new Set((valores.get(e.id + '|' + c) || '')
                               .split(';').map(x => x.trim()).filter(Boolean));
        const vazio = opcional ? '— não informar —' : '— escolha —';
        const mostraResumo = () => {
          const n = atuais.size;
          resumo.textContent = n === 0 ? vazio
                             : n === 1 ? [...atuais][0]
                             : n + ' selecionados';
          resumo.classList.toggle('multi-vazio', n === 0);
        };
        const recolhe = () => {
          valores.set(e.id + '|' + c, info.opcoes.filter(o => atuais.has(o)).join('; '));
          mostraResumo();
          pedePrevia();
        };
        for (const o of info.opcoes) {
          const item = document.createElement('label');
          item.className = 'multi-item';
          const cx = document.createElement('input');
          cx.type = 'checkbox';
          cx.checked = atuais.has(o);
          cx.addEventListener('change', () => {
            cx.checked ? atuais.add(o) : atuais.delete(o);
            recolhe();
          });
          const txt = document.createElement('span');
          txt.textContent = o;
          item.append(cx, txt);
          painel.append(item);
        }
        gatilho.addEventListener('click', () => {
          const abrindo = painel.hidden;
          fechaMultiplos(null);                 // so uma aberta por vez
          painel.hidden = !abrindo;
          gatilho.setAttribute('aria-expanded', String(abrindo));
          if (abrindo) posicionaMulti(caixa);
        });
        mostraResumo();
        caixa.append(gatilho, painel);
        linha.append(lab, caixa);
        g.append(linha);
        continue;
      }

      // campo com lista fechada vira <select>; os demais, caixa de texto
      const inp = document.createElement(info.opcoes ? 'select' : 'input');
      if (info.opcoes) {
        const vazio = document.createElement('option');
        vazio.value = ''; vazio.textContent = opcional ? '— não informar —' : '— escolha —';
        inp.append(vazio);
        for (const o of info.opcoes) {
          const op = document.createElement('option');
          op.value = o; op.textContent = o;
          inp.append(op);
        }
      } else {
        inp.placeholder = exemplo;
      }
      inp.value = valores.get(e.id + '|' + c) || '';
      inp.title = info.padrao ? `Em branco, a nota diz: "${info.padrao}"`
                              : (opcional ? 'Em branco, o trecho não entra na nota.' : '');
      inp.addEventListener(info.opcoes ? 'change' : 'input', () => {
        valores.set(e.id + '|' + c, inp.value);
        pedePrevia();
      });

      linha.append(lab, inp);
      g.append(linha);
    }
    alvo.append(g);
  }
}

// A prévia é refeita no servidor, que é quem sabe montar a nota. O atraso
// evita uma requisição por tecla digitada.
let relogioPrevia;
function pedePrevia() {
  clearTimeout(relogioPrevia);
  relogioPrevia = setTimeout(atualizaPrevia, 350);
}

function montaItens() {
  return [...selecionadas].map(id => {
    const e = CAT.exigencias.find(x => x.id === id);
    const v = {};
    for (const c of e.campos) v[c] = (valores.get(id + '|' + c) || '').trim();
    return { exigencia: id, valores: v };
  });
}

async function atualizaPrevia() {
  const alvo = $('previa');
  if (!selecionadas.size) {
    alvo.innerHTML = '<div class="vazio">A nota aparece aqui conforme você seleciona as pendências.</div>';
    $('previa-aviso').textContent = '';
    return;
  }
  try {
    const res = await requisicao('api/previa', {
      method: 'POST',
      body: JSON.stringify({
        especie: $('especie').value,
        titulo: $('titulo').value.trim(),
        judicial: $('judicial').checked,
        itens: montaItens(),
      }),
    });
    // O servidor devolve 200 com {html:"", erro:"..."} quando a montagem falha -
    // e nesse 'erro' que vem o motivo: exigência que saiu do catálogo, ou
    // dispositivo revogado que o gerador se recusou a imprimir. Sem mostrá-lo,
    // a tela dizia apenas que não havia conteúdo, e a recusa ficava muda.
    const semConteudo = res.erro || 'A prévia ainda não possui conteúdo.';
    alvo.innerHTML = res.html || `<div class="vazio">${escaparHtml(semConteudo)}</div>`;
    $('previa-aviso').textContent = res.faltando && res.faltando.length
      ? `falta preencher: ${res.faltando.join(', ')}`
      : '';
  } catch (erro) {
    alvo.innerHTML = `<div class="vazio">${escaparHtml(erro.message)}</div>`;
    $('previa-aviso').textContent = '';
  }
}

function atualizaContagem() {
  const n = selecionadas.size;
  const naoRevisadas = CAT.exigencias.filter(e => selecionadas.has(e.id) && !e.revisado).length;
  $('contagem').textContent = n
    ? `${n} pendência${n > 1 ? 's' : ''} selecionada${n > 1 ? 's' : ''}`
    : 'nenhuma pendência selecionada';
  $('aviso').textContent = naoRevisadas
    ? `${naoRevisadas} com fundamentação ainda não revisada por registrador`
    : '';
}

function baixa(base64, nome) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function avisa(titulo, html, caminho) {
  $('modal-titulo').textContent = titulo;
  $('modal-corpo').innerHTML = html;
  const b = $('modal-pasta');
  b.hidden = !caminho;
  b.onclick = caminho ? async () => {
    try {
      await requisicao('api/abrir-pasta', {
        method: 'POST', body: JSON.stringify({ caminho }),
      });
    } catch (erro) {
      avisa('Não foi possível abrir a pasta', `<p>${escaparHtml(erro.message)}</p>`);
    }
  } : null;
  $('modal').hidden = false;
}

// Trava da supervisao. Pendencia marcada como 'resolucao_direta' no catalogo
// pede o aviso antes de entrar na nota - e, na primeira vez, a senha. A prova
// vem assinada do servidor e vale por pouco tempo; vencida, api/gerar recusa a
// nota e a tela pede de novo. Barrar so aqui nao bastaria: um F5 contornaria.
function pedeLiberacao(rotulo) {
  return new Promise(resolve => {
    const caixa = $('trava');
    const passo = $('trava-passo-senha');
    const campo = $('trava-senha');
    const erro = $('trava-erro');
    const seguir = $('trava-seguir');
    const confirmar = $('trava-confirmar');

    $('trava-qual').textContent = rotulo;
    passo.hidden = true;
    confirmar.hidden = true;
    seguir.hidden = false;
    campo.value = '';
    erro.hidden = true;
    caixa.hidden = false;

    const naTecla = (ev) => {
      if (ev.key === 'Escape') fecha(false);
      if (ev.key === 'Enter' && !passo.hidden) confirmar.click();
    };
    const fecha = (liberou) => {
      caixa.hidden = true;
      document.removeEventListener('keydown', naTecla);
      resolve(liberou);
    };

    $('trava-cancelar').onclick = () => fecha(false);

    seguir.onclick = () => {
      // Liberacao ainda de pe: o supervisor ja digitou a senha nesta sessao, e
      // repetir nao acrescenta. O aviso continua aparecendo, que e o ponto.
      if (liberacao) return fecha(true);
      seguir.hidden = true;
      confirmar.hidden = false;
      passo.hidden = false;
      campo.focus();
    };

    confirmar.onclick = async () => {
      erro.hidden = true;
      confirmar.disabled = true;
      try {
        const res = await requisicao('api/liberar', {
          method: 'POST', body: JSON.stringify({ senha: campo.value }),
        });
        if (!res.ok) {
          erro.textContent = res.erro || 'Senha incorreta.';
          erro.hidden = false;
          campo.select();
          return;
        }
        liberacao = res.liberacao;
        fecha(true);
      } catch (e) {
        erro.textContent = e.message;
        erro.hidden = false;
      } finally {
        confirmar.disabled = false;
      }
    };

    document.addEventListener('keydown', naTecla);
  });
}

// 'repetindo' e conferido com === true de proposito: se o ouvinte do botao
// voltar a passar gerar() direto, o MouseEvent chega aqui como primeiro
// argumento e qualquer teste de verdade o daria por repeticao.
async function gerar(repetindo = false) {
  if (!selecionadas.size) return avisa('Nota vazia', '<p>Selecione ao menos uma pendência.</p>');
  if (!$('titulo').value.trim())
    return avisa('Falta o título', '<p>Informe o título apresentado — ele entra no preâmbulo.</p>');

  const itens = montaItens();

  $('gerar').disabled = true;
  try {
    const res = await requisicao('api/gerar', {
      method: 'POST',
      body: JSON.stringify({
        especie: $('especie').value,
        titulo: $('titulo').value.trim(),
        protocolo: $('protocolo').value.trim(),
        judicial: $('judicial').checked,
        liberacao,
        itens,
      }),
    });
    if (!res.ok) {
      // Liberacao vencida enquanto a nota era montada: pede a senha de novo e
      // tenta outra vez, em vez de obrigar a desmarcar e remarcar a pendencia.
      if (res.motivo === 'liberacao' && repetindo !== true) {
        liberacao = null;
        const quais = CAT.exigencias
          .filter(e => selecionadas.has(e.id) && e.resolucao_direta)
          .map(e => e.rotulo).join(', ');
        if (await pedeLiberacao(quais)) return gerar(true);
        return;
      }
      return avisa(res.motivo === 'liberacao' ? 'Liberação da supervisão' : 'Falta preencher',
                   `<p>${escaparHtml(res.erro)}</p>`);
    }

    let html;
    if (res.conteudo) {
      // servidor sem disco: a nota volta embutida e o navegador a salva
      baixa(res.conteudo, res.arquivo);
      html = `<p>Nota gerada e baixada:</p><div class="caminho">${escaparHtml(res.arquivo)}</div>`;
    } else {
      html = `<p>Nota gravada em:</p><div class="caminho">${escaparHtml(res.caminho)}</div>`;
    }
    if (res.nao_revisadas.length) {
      html += '<p><strong>Fundamentação ainda não revisada por registrador:</strong></p><ul>'
            + res.nao_revisadas.map(x => `<li>${escaparHtml(x)}</li>`).join('') + '</ul>'
            + '<p>Confira os artigos citados antes de expedir.</p>';
    }
    avisa('Nota gerada', html, res.caminho);
  } catch (erro) {
    avisa('Não foi possível gerar', `<p>${escaparHtml(erro.message)}</p>`);
  } finally {
    $('gerar').disabled = false;
  }
}

iniciar().catch(erro => {
  $('lista').innerHTML = `<div class="vazio">${escaparHtml(erro.message)}</div>`;
  $('gerar').disabled = true;
});
