---
name: fluxo-grafo
description: Cria grafos, fluxogramas, mapas mentais, roadmaps, sumários e diagramas no Fluxo (este projeto) escrevendo texto indentado. Use quando pedirem um grafo, fluxograma, diagrama, mapa mental, organograma, árvore, workflow, estrutura de livro/capítulos, roadmap ou "desenha isso" — e também para revisar/melhorar um fluxo que já existe, escolher arranjo e estilo, ou exportar SVG/PNG. Cobre a sintaxe completa, as regras de qualidade (tamanho de rótulo, profundidade, largura) e como carregar o texto no app.
---

# Fluxo — grafos de qualidade máxima

O Fluxo (`index.html` na raiz do projeto) desenha um grafo a partir de **texto
indentado**. O texto é a fonte da verdade: tudo o que se vê no desenho está
escrito numa linha. Fazer um grafo aqui é **escrever esse texto bem**.

Entregue sempre um bloco de texto pronto para colar, não uma descrição do
diagrama. Se o usuário pediu o grafo, o produto é o `.txt`.

## O laço de trabalho

1. **Descubra a espinha** — qual é a raiz, quais são os 3–6 ramos de primeiro
   nível. Se não houver uma raiz óbvia, o grafo está errado antes de começar.
2. **Escreva o texto** seguindo *Regras de qualidade* abaixo.
3. **Escolha arranjo + estilo** pela tabela de decisão, não por gosto.
4. **Carregue no app** (seção *Como carregar*) e diga ao usuário o que ajustar
   no painel se quiser variar.
5. **Revise contando**: nós por nível, largura do rótulo mais longo,
   profundidade máxima. Corte o que estourar.

Consulte `referencia.md` (nesta pasta) para as tabelas completas de sintaxe,
estilos, arranjos e tokens de tema.

## Sintaxe essencial

Hierarquia **só por indentação** — 2 espaços por nível (Tab conta 4 colunas).
Nunca misture os dois no mesmo arquivo.

```
Roadmap 2026 #roadmap
  Descoberta
    Entrevistas :: 12 sessões
    ! Definir problema central
  Entrega
    > Protótipo navegável
    ? Validação aprovada
      (x) Ajustes de escopo
      ( ) Lançamento @roadmap
```

| Marca | Efeito | Quando usar |
|---|---|---|
| `#id` | nomeia o nó | só quando algo vai apontar para ele |
| `@id` | aresta extra até `#id` (tracejada) | ciclos, retornos, dependências cruzadas |
| `?` | losango | **decisão**, e o rótulo tem de ser uma pergunta |
| `>` | cápsula | **ação/processo**, rótulo começando por verbo |
| `( )` `(x)` | tarefa pendente / feita | listas com estado, nunca em nó estrutural |
| `!` | destaque | no máximo 1–2 por grafo, senão nada se destaca |
| `~cor` | cor fixa (`azul roxo rosa vermelho laranja verde ciano lima cinza`) | semântica (erro=vermelho, descartado=cinza) |
| `~forma` | `retangulo arredondado losango hexagono` | ponto de entrada, evento externo |
| `:: texto` | nota em letra menor **dentro** do nó | métrica, prazo, dono — nunca frase inteira |
| `// texto` | comentário, fora do grafo | notas para quem edita o texto |

**A ordem dos marcadores importa** — o parser lê nesta sequência:
`?` ou `>` → `( )`/`(x)` → `!` → resto. Então `? ! Aprovado` funciona;
`! ? Aprovado` deixa o `?` virar texto do rótulo. `#id`, `@id` e `~token` podem
estar em qualquer posição, mas por convenção vão no fim, antes do `::`.

Bullets de Markdown (`-`, `*`, `+`) são ignorados — colar uma lista funciona.

## Regras de qualidade

Estas são as que separam um grafo legível de um emaranhado.

**Rótulo curto.** A caixa quebra a linha em 190px, ou seja **~24–28
caracteres**. Um rótulo de 2–5 palavras cabe em uma linha; três linhas numa
caixa já é um parágrafo mal colocado. O que não cabe vai para `::` (uma linha) ou
para o texto em Markdown do nó (painel de detalhes → **Texto**), não para o
rótulo.

**Palavras plenas, sem artigo.** "Validar contrato", não "Fazer a validação do
contrato". Nós irmãos em paralelo gramatical: ou todos verbo, ou todos
substantivo — a assimetria lê como erro de hierarquia.

**Largura antes de profundidade.** 3–7 filhos por nó. Com mais de 7, agrupe num
nível intermediário; com 1 filho só, quase sempre os dois deviam ser um nó (ou
o filho é uma `::` do pai). Profundidade útil: até 4–5 níveis; além disso a
árvore fica alta e o leitor perde o caminho.

**Tamanho total.** Até ~40 nós um grafo se lê de relance; 40–120 se navega com
zoom e colapso; acima de **220 nós** o app desliga sozinho o traço à mão dos
estilos artesanais. Não há prêmio por grafo gigante: divida em vários fluxos e
ligue-os por nome.

**Uma pergunta por losango.** Decisão (`?`) tem saídas mutuamente exclusivas e
exaustivas, e cada saída diz qual caminho é — `Sim: …` / `Não: …`. Decisão com
uma saída só não é decisão.

**Cor é semântica, não decoração.** O automático já dá um matiz por ramo de
primeiro nível, e isso costuma ser o certo. Só fixe `~cor` quando a cor
*significa* algo (`~vermelho` incidente, `~cinza` descartado/fora de escopo), e
então use a mesma cor para o mesmo significado em todo o grafo.

**`@` com parcimônia.** Cada aresta cruzada é uma linha atravessando o desenho.
Acima de 3–4 elas viram um novelo; se você precisa de mais, a hierarquia
escolhida é a errada.

**A raiz é o título.** A primeira linha nomeia o fluxo no hub
automaticamente — escreva-a como título de documento, não como "Início".

## Arranjo e estilo: tabela de decisão

Arranjo é o esqueleto; estilo é a pele. Escolha por conteúdo e por destino.

| Conteúdo | Arranjo | Espaçamento |
|---|---|---|
| Processo, fluxograma, decisões em cadeia | **Árvore** `v` (cima→baixo) | padrão `22 / 62` |
| Sumário, estrutura de livro, taxonomia, rótulos longos | **Mapa** `h` (esq→dir) | irmãos `12–18` |
| Mapa mental, brainstorm, um centro e temas | **Mapa duplo** `mind` | níveis `70–90` |
| Panorama, muitos ramos rasos, "tudo de uma vez" | **Radial** | níveis `90–140` |

Rótulos longos e árvore vertical brigam: o texto empurra a largura e o grafo
fica quilométrico. Nesse caso, mapa horizontal.

| Destino | Estilo de grafo |
|---|---|
| Imprimir, PDF, slide claro | **Papel** |
| Documento técnico, arquitetura, ortogonal | **Blueprint** (cotovelos) |
| Tela escura, trabalhar horas | **Grafite** (padrão) |
| Texto sóbrio, quase sem cor | **Nanquim** |
| Impacto, apresentação | **Neon**, **Mangá** |
| Peça editorial, capa, algo à mão | **Sumi-ê**, **Botânico** |

Os dois eixos são independentes: dá para escrever no **Grafite** e exportar em
**Papel** sem trocar de tema (seletor do palco, canto inferior direito).

Arestas: deixe `Auto` (o Blueprint pede cotovelo, o resto pede curva). Ponta
`seta` quando o grafo tem direção temporal (processo); `nenhuma` em taxonomia e
sumário, onde a hierarquia já diz tudo. Tracejado guarde para o excepcional — as
arestas `@` já nascem tracejadas.

## Como carregar

Ordem de preferência:

1. **Colar no editor** — abra `index.html`, `Ctrl+A` na caixa de texto e cole. É
   o caminho normal; o grafo aparece enquanto se digita.
2. **Novo fluxo no hub** — tecla `N` → *em branco*, e cole ali. Preserva os
   fluxos que já existem.
3. **Console do navegador**, quando quiser criar o fluxo já com arranjo e estilo:

```js
// F12 → Console, com o index.html aberto
createProject('Roadmap 2026', `Roadmap 2026 #roadmap
  Descoberta
    Entrevistas :: 12 sessões`);
setLayout({ arrange: 'h', edge: 'auto', arrow: 'seta', gapCross: 16, gapMain: 70 });
applyStyle({ graph: 'papel' });
```

`createProject(nome, doc)` cria e abre; `setLayout` e `applyStyle` gravam no
fluxo aberto. Não escreva `localStorage` na mão: `fluxo.projects` tem esquema
próprio (`doc`, `layout`, `edges`, `notes`, `collapsed`, `folds`, `graph`) e a
gravação passa toda por `touch()`.

Ao entregar um `.txt`, salve-o no diretório do usuário e diga em uma linha o
arranjo/estilo recomendados — não descreva o desenho, ele vai vê-lo.

## Exportar

`⤓ Exportar`, no alto à direita do palco: **SVG** (vetor, para editar depois) ou
**PNG 2×** (para colar em documento/slide). Os dois saem com o fundo do estilo de
grafo em vigor — troque para **Papel** antes de exportar para impressão, senão a
tinta clara sai sobre fundo escuro.

## Ao revisar um fluxo existente

Leia o texto e aponte, em ordem de impacto: rótulos acima de ~28 caracteres;
nós com mais de 7 filhos; nós com filho único; `!` em excesso; `?` cujo rótulo
não é pergunta ou cujas saídas não se excluem; `~cor` sem significado
consistente; mais de 4 arestas `@`. Entregue o texto corrigido inteiro, não uma
lista de sugestões.
