# Fluxo

Plataforma interativa para criar grafos e workflows escrevendo texto indentado.
Cada nível de indentação vira um nó filho. Sem build, sem dependências:
abra `index.html` no navegador.

```bash
xdg-open index.html      # ou: python3 -m http.server 8000
```

## Fluxos

A tela de entrada é o **hub**: uma grade com todos os seus fluxos. Cada cartão
mostra a miniatura do grafo de verdade — mesmo parser, mesmo arranjo, só com
caixas de tamanho fixo —, então um fluxo em leque continua parecendo um leque, e
o radial continua redondo. O botão da barra de ferramentas (com o nome do fluxo
aberto) vai e volta entre o hub e a bancada; `Esc` no hub também volta.

| Ação | Como |
|---|---|
| Abrir | clique no cartão (`Enter` no cartão em foco; `←` `→` andam entre eles) |
| Criar | `＋ Novo fluxo` (ou a tecla `N`) abre a fita de modelos: em branco ou um dos exemplos |
| Renomear | botão `✎`, duplo clique no nome, ou `F2` |
| Duplicar | botão `⧉` — a cópia entra logo ao lado, com estilo e arestas próprios |
| Baixar o texto | botão `↓` salva o `.txt` |
| Excluir | botão `✕`, com **Desfazer** por sete segundos no aviso do rodapé |
| Buscar | `/` foca a busca; ela olha o nome **e** o conteúdo, sem ligar para acento ou caixa |
| Ordenar | recentes, nome, tamanho ou *minha ordem* |
| Reordenar | arraste pelo `⠿`; a ordem vira *minha ordem* e fica guardada |

Cada fluxo carrega o seu próprio texto, colapsos, dobras, arranjo, estilo de
grafo e traçado das arestas. O estilo **da página** é o único que fica fora: ele
é preferência de quem usa, não do documento. Trocar de fluxo limpa o histórico
do `Ctrl+Z`, que é sempre do fluxo aberto.

Abrir um cartão não é um corte: o cartão cresce até virar a bancada, e voltar
faz o caminho inverso, encolhendo a bancada de volta para o lugar dele na grade.
A grade também não pisca — busca, ordenação, exclusão e arrasto medem as
posições antes e depois e deslizam cada cartão de uma para a outra. Com
`prefers-reduced-motion`, tudo isso acontece sem animação nenhuma.

O que estava guardado antes de existirem projetos vira o primeiro fluxo do hub,
com colapsos, dobras e arranjo intactos.

## Sintaxe

A hierarquia vem só da indentação (2 espaços ou Tab). O resto é opcional:

| Marca | Efeito |
|---|---|
| `#id` | dá um nome ao nó |
| `@id` | cria uma aresta extra até o nó `#id` (linha tracejada; também dá para puxar essa seta no grafo) |
| `?` | nó de decisão (losango) |
| `>` | nó de ação (cápsula) |
| `( )` / `(x)` | tarefa pendente / concluída |
| `!` | destaque (borda mais forte, outro matiz) |
| `~cor` | cor fixa: `azul` `roxo` `rosa` `vermelho` `laranja` `verde` `ciano` `lima` `cinza` |
| `~forma` | forma fixa: `retangulo` `arredondado` `losango` `hexagono` |
| `:: texto` | nota em letra menor dentro do nó |
| `// texto` | comentário, ignorado no grafo |
| `-` `*` `+` | bullets são ignorados (cola de Markdown funciona) |

```
Roadmap 2026 #roadmap
  Descoberta
    Entrevistas com clientes :: 12 sessões
    ! Definir problema central
  Entrega
    > Protótipo navegável
    ? Validação aprovada
      (x) Ajustes de escopo
      ( ) Lançamento público @roadmap
```

## Editor de texto

- `Tab` / `Shift+Tab` indenta e desindenta (linha ou seleção)
- `Enter` mantém o nível atual
- `Alt+↑` / `Alt+↓` trocam o nó de lugar com o irmão anterior ou seguinte,
  levando a subárvore junto — no fim do nível, não acontece nada
- o cursor no texto destaca o nó correspondente no grafo

### Onde estou

Quatro apoios para textos longos:

- **Trilha** acima do editor com o caminho do nó sob o cursor
  (`Livro › Parte II › Cap 3`). Clicar em qualquer degrau leva o cursor até lá.
- **Linha ativa** destacada, com o número em evidência na régua.
- **Guias de indentação** ligando cada nível.
- **A câmera segue o cursor**: clicar numa linha, andar por ela ou digitar
  enquadra no grafo o nó atual junto com os filhos dele — numa folha, sobe um
  nível, porque o que interessa é o contexto da indentação em que você está.
  Conforme o ramo cresce, a tela se reajusta sozinha para caber tudo.
  O reenquadramento é interpolado (nunca um salto) e só acontece quando faz
  falta: se o trecho já está inteiro à vista, a tela fica parada. Dar zoom ou
  arrastar o fundo interrompe a animação em curso; a próxima tecla no texto
  volta a seguir o cursor.
- **O ramo abre sozinho**: se o cursor cair dentro de um ramo colapsado no
  grafo, o caminho até ele se abre — escrever num nó que não está desenhado
  seria escrever no escuro. Abrem-se só os ancestrais: um `−` no próprio nó em
  que você digita foi uma decisão explícita e continua valendo.

### Dobrar o texto

A seta na régua dobra um nó: os filhos saem da tela e viram `⋯ N linhas`.

- **clicar no `⋯ N linhas` abre o trecho de volta**, com o cursor já na primeira
  linha revelada — o marcador é a tampa do bloco, não uma linha de texto (o
  cursor do mouse vira uma mãozinha em cima dele)
- a numeração continua sendo a real do documento, e pula o trecho dobrado
- **Dobrar tudo / Desdobrar tudo** no canto da trilha
- o **grafo não muda**: dobrar é só sobre o texto (para esconder ramos no
  grafo, use o `−` do nó)
- clicar num nó cujo texto está dobrado reabre a dobra e leva o cursor até lá
  (o inverso também vale: digitar dentro de um ramo colapsado no grafo abre o
  ramo)
- dá para continuar digitando com dobras ativas; um nó dobrado movido com
  `Alt+↑↓` leva o bloco escondido junto
- apagar a linha `⋯ N linhas` apaga o trecho que ela representa, como num IDE

As dobras ficam no `localStorage`, separadas do colapso do grafo.

## Nós interativos

O grafo não é só uma saída: cada ação nele reescreve o texto, que continua sendo
a fonte da verdade. Os nós se movem com transição animada em vez de saltar.

| Ação | Como |
|---|---|
| Editar o rótulo | duplo clique no nó (`Enter` salva e cria irmão, `Tab` salva e cria filho, `Esc` cancela) |
| Criar filho | botão `+` que aparece ao passar o mouse |
| Excluir nó e descendentes | botão `×` ao lado |
| Trocar de pai | arraste o nó sobre outro; soltar no vazio o transforma em raiz |
| Ligar dois nós | puxe a seta `→` do nó até o outro; solte fora para desistir (`Esc` também) |
| Marcar tarefa | clique na caixinha de `( )` / `(x)` |
| Colapsar ramo | botão `−` na saída do nó (mostra `+n` do que ficou escondido) |
| Ver e mudar detalhes | **botão direito** no nó (ou o botão `⋯`) abre o painel |
| Escrever um texto longo | no painel de detalhes, **Texto** → abre o painel de Markdown à direita; depois, a marca `≡` no canto do nó reabre |
| Selecionar e navegar | clique no nó; setas andam entre pai, filhos e irmãos, seguindo a direção do arranjo (no mapa duplo, os ramos da esquerda espelham) |
| `Enter` / `Delete` | edita ou exclui o nó selecionado |
| `Ctrl+Z` | desfaz a última alteração feita pelo grafo |

Um nó criado ou selecionado fora da área visível traz a tela junto.

**Arrastar tem quatro tempos.** Ao passar do limiar de cinco pixels o nó
*levanta* — cresce 7% em torno do próprio centro, ganha sombra e sobe para cima
dos outros — e a subárvore vem junto, apagada, em vez de ficar parada esticando
as arestas até o outro canto do palco. O alvo sob o ponteiro acende o anel de
seleção e uma borda de formiguinhas. No solte, o nó não pula para o lugar novo:
vai até lá com uma mola que passa uns 4% e volta, e o anel pisca uma vez onde
ele pousou. Um solte que não vale — dentro da própria subárvore, ou de volta no
mesmo pai — usa a mesma mola para devolver o nó à origem, o que já diz que nada
mudou. Com `prefers-reduced-motion` nada disso anima: o levantamento é
instantâneo e as posições trocam secas.

## Texto do nó

A nota `::` é uma linha e cabe dentro do nó. Quando o que se tem a dizer não
cabe em desenho nenhum, o nó ganha um **texto em Markdown**, que aparece num
painel à direita do grafo.

Abre pelo painel de detalhes (**Texto** → *Escrever um texto*) e, depois de
escrito, pela marca `≡` no canto do nó — o desenho passa a dizer quem tem texto
guardado. O painel tem dois modos, `Escrever` e `Ler`; `Ctrl+Enter` passa de um
para o outro, `Esc` fecha. O que se digita é salvo sozinho, e o grafo se
reenquadra quando o painel entra ou sai, porque o palco encolheu.

**O texto é guardado pelo `#id` do nó**, não pela posição. Por isso abrir o
painel pela primeira vez *batiza* o nó: escreve um `#id` na linha dele, com o
rótulo virado em slug (sem acento, sem pontuação, com sufixo se já existir).
É o mesmo `#id` das ligações `@`. Assim o texto sobrevive a renomear, reordenar
e reindentar — e o documento continua dizendo, sozinho, quem é dono do quê.
Remover o texto não apaga o `#id`: ele pode estar ligando alguém.

O tradutor de Markdown é feito à mão, como o resto — sem dependência nenhuma.
Ele entende títulos (`#` a `####`), parágrafos, **negrito**, *itálico*,
`~~riscado~~`, `código`, blocos cercados por ``` ``` ```, listas ordenadas e não
ordenadas com aninhamento por indentação, tarefas `- [ ]` / `- [x]`, citações
`>` (com qualquer coisa dentro), regras `---`, tabelas de pipe, links, imagens e
endereços soltos. Duas escolhas conscientes:

- **quebra de linha é quebra de linha.** Numa anotação, não faz sentido juntar
  duas linhas num parágrafo só, como manda o Markdown clássico
- **nada do que se escreve vira HTML.** O texto é escapado *antes* de qualquer
  tag ser inserida, e só `http(s)`, `mailto:` e caminhos internos viram link —
  um `javascript:` fica sendo texto

## Forma e cor: auto ou manual

Por padrão os dois são **automáticos**: a forma vem do marcador da linha (`?`
vira losango, `>` vira cápsula, o resto é retângulo) e a cor vem do ramo — cada
ramo de primeiro nível recebe um matiz próprio, e os filhos herdam.

O painel do botão direito troca qualquer um dos dois no nó, sem sair do
automático nos demais:

- **Forma** — Auto, retângulo, cápsula, losango ou hexágono
- **Cor** — Auto ou uma das nove cores fixas
- **Marcas** — destaque, tarefa pendente/concluída, decisão, ação
- **Nota** — a linha menor dentro do nó
- **Ações** — filho, irmão, renomear, excluir

Cada escolha vira um token no texto (`~verde`, `~hexagono`), então continua
visível, editável à mão e versionável. Voltar para `Auto` apaga o token.

## Arranjo

O botão **Arranjo**, no canto do palco, abre um painel com a forma do desenho —
separada do estilo: um é o esqueleto, o outro é a pele. Como no seletor de
estilo, o painel fica aberto enquanto você experimenta.

**Como os nós se distribuem**

| Arranjo | Forma |
|---|---|
| **Árvore** `↓` | de cima para baixo, o padrão |
| **Mapa** `→` | da esquerda para a direita |
| **Mapa duplo** `↔` | cada raiz vira um centro e seus ramos se dividem entre os dois lados |
| **Radial** `✳` | anéis concêntricos em volta da raiz, com a fatia angular de cada nó proporcional ao espaço que ele e os filhos dele pedem |

No **mapa duplo** a divisão é por metade da contagem, não por peso: assim entrar
um ramo novo só empurra a fronteira em um, em vez de reembaralhar os dois lados.
Uma raiz sozinha no **radial** fica exatamente no centro. O resto do anel é uma
briga por espaço, e ela é resolvida em quatro frentes:

- **quanto cada nó atravessa o anel depende de onde ele está**: em cima, o que
  corta o caminho é a largura do rótulo; na lateral, a altura. Repartir a volta
  por número de folhas ignora isso, e é o que fazia os rótulos largos do topo e
  da base se atropelarem;
- por isso a fatia de cada ramo é proporcional ao **ângulo que ele pede** — o
  que o próprio nó precisa naquele raio, ou o que a soma dos filhos precisa, o
  que for maior. Ângulo e raio se acertam em algumas voltas de cálculo, e assim
  um único rótulo comprido não empurra o anel inteiro para longe;
- entre anéis vale a **diagonal da caixa**: dois nós em raios diferentes só
  estão a salvo se os círculos que os contêm não se tocam;
- e, no fim, **cada nó desce sozinho em direção ao pai** até encostar em alguém.

Cada anel é conferido caixa a caixa e empurrado para fora até ninguém encostar
em ninguém — a decomposição em "ao longo" e "através" é uma aproximação, e ela
erra justamente quando sobram poucos nós e os ângulos entre eles são grandes.

**A descida.** Um anel deixa todo mundo de um nível no mesmo raio, e esse raio é
o que o pior pedaço da volta exigiu: um rótulo curto no alto acaba pagando o
preço do rótulo comprido que estava do outro lado, e a aresta dele fica com um
vão que ninguém pediu. Terminado o encaixe dos anéis, cada nó desce em direção
ao pai até a primeira caixa que o impeça — de dentro para fora, cada descida
conferida contra quem está por perto, de modo que o desenho nunca deixa de ser
válido e a aresta só encurta. É isso que enfia os nós uns entre os outros: quem
cabe no vão entre dois vizinhos do anel de dentro vai para lá, em vez de esperar
do lado de fora. Num documento de 174 nós isso tira um terço do comprimento
total das arestas; num de mil, quase dois terços — e o desenho encolhe junto.

Como todo o resto do arranjo, a descida concorre: é mais um candidato, medido
pelo mesmo comprimento total das arestas, e só entra se as caixas realmente não
se tocarem.

**Como as arestas ligam**

| Traçado | |
|---|---|
| **Auto** | segue o estilo do grafo (o Blueprint pede cotovelo, o resto pede curva) |
| **Curva** | Bézier suave |
| **Cotovelo** | dois segmentos retos com o canto arredondado |
| **Reta** | linha direta entre as bordas |

No radial, curva e cotovelo dão no mesmo — um cotovelo ortogonal não quer dizer
nada num desenho circular. Como ali não há um lado fixo por onde sair, a aresta
encosta na borda que estiver de frente para o outro nó, seguindo a silhueta
desenhada e não a caixa que a contém: no losango e no hexágono a diferença entre
as duas é de vários pixels, e a linha ficava parando no ar.

O **traço** vai de sólida a tracejada, pontilhada e traço-ponto; os intervalos
são medidos em múltiplos da espessura, para que uma linha grossa não fique com
um tracejado de linha fina. A **ponta** na chegada pode ser nenhuma, seta (V
aberto), cheia (triângulo), bolinha ou barra — sempre na cor do próprio ramo,
porque cada ponta é um caminho próprio e não um `<marker>` compartilhado. A
**espessura** tem três degraus em torno da que o estilo do grafo pede.

**Ligações puxadas com a mão**

O primeiro dos botões que aparecem no alto do nó é uma seta: puxe daí até outro
nó e a ligação `@id` nasce. Como tudo aqui, ela nasce no *texto* — o destino
ganha um `#id` na própria linha (um slug do rótulo, sem acento e sem colidir com
os ids que já existem) e a origem ganha o `@id`, antes da nota se houver uma. Se
o destino já tinha nome, o nome dele é reaproveitado; se a ligação já existia,
nada acontece. O nó que recebeu pisca ao final, e `Ctrl+Z` desfaz.

Essas arestas também respondem ao clique, com o mesmo painel das outras — menos
o traçado, que ali é sempre a curva de lado — mais um `Remover ligação`, que
apaga só o `@id` da linha de origem. Elas começam tracejadas, com ponta cheia e
na cor de destaque, e agora encostam na borda dos nós seguindo a *tangente* da
curva: antes saíam do centro, o que enfiava a ponta da seta embaixo da caixa de
destino.

**Uma aresta de cada vez**

Clique numa aresta — a faixa sensível é bem mais larga que o traço — e o painel
abre para ela sozinha: traçado, traço, ponta e espessura. O que estiver marcado
é o que vale ali, herdado do padrão enquanto você não mexer. `Aplicar a todas`
promove aquela combinação a padrão e limpa as personalizações; `Voltar ao
padrão` desfaz só aquela aresta. O botão direito sobre a aresta abre o mesmo
painel, e arrastar a partir de cima dela continua empurrando o palco.

Cada aresta é endereçada pelo caminho do filho, como as dobras do texto: renomear
um nó não perde o estilo da aresta, reordenar os irmãos sim. O painel de arranjo
mostra quantas arestas estão personalizadas e tem um atalho para limpar todas.

**Espaçamento** tem dois controles: entre irmãos e entre níveis. Servem tanto
para adensar um grafo largo quanto para abrir ar num que ficou apertado; no
radial, o espaço entre níveis é o que define o passo dos anéis.

`Restaurar padrão` volta tudo de uma vez. O arranjo e as arestas com estilo
próprio pertencem ao fluxo aberto, não ao aplicativo: são guardados dentro do
projeto, junto do texto.

## Grafo

Os controles moram **dentro do palco**, não na barra do topo: quem mexe no
desenho fica junto do desenho, e se veste com os tokens do estilo do grafo. No
canto inferior esquerdo, o que mexe na vista — `− Ajustar +`, `↺ Desfazer` e
`⊟ Colapsar` (que vira `⊞ Expandir`); no direito, o que mexe na forma —
`Arranjo` e `Estilo do grafo`; no alto à direita, `⤓ Exportar`. A barra de cima
ficou só com o que é do documento: o fluxo aberto, os exemplos e o estilo da
página.

- roda do mouse: zoom; arrastar o fundo: pan; `F`: ajustar à tela
- botão direito no vazio não faz nada: o palco é uma tela, não um documento —
  não há menu do navegador nem seleção dos rótulos
- `⤓ Exportar`, no alto à direita do palco, abre três saídas: **SVG** (vetor),
  **PNG** (2×) e **HTML** (a página de leitura, abaixo). As duas primeiras saem
  com o fundo do estilo de grafo em vigor. O arquivo leva o nome do fluxo, sem
  acento nem espaço
- tudo fica no `localStorage`: os fluxos em `fluxo.projects` (texto, colapsos,
  dobras, arranjo, arestas, textos dos nós e estilo do grafo de cada um), e à
  parte só o estilo da página (`fluxo.ui`), a ordenação do hub e qual foi a
  última tela

### Página de leitura (HTML)

O SVG e o PNG são imagens: quem recebe, olha. O HTML é a terceira saída — **um
arquivo só**, com estilo, script e desenho dentro, que se abre no navegador e
ainda responde:

- navegar no grafo (roda para zoom, arrastar para mover, `Ajustar` ou `F`)
- **no celular**: um dedo arrasta, dois dedos beliscam para ampliar em torno do
  ponto entre eles, toque duplo amplia no ponto tocado, e os botões `− +` do
  cabeçalho dão um alvo para o dedo quando a pinça é desconfortável. O gesto é
  lido pelos eventos de toque crus (e pelo `gesturechange`, no Safari), porque
  só assim o navegador larga o pinch da própria página e deixa o desenho ampliar
- clicar num nó para ler o que ele guarda: a nota e o texto em Markdown já
  convertido, no painel da direita
- uma lista lateral com a árvore inteira, que acompanha a seleção
- **marcar tarefa como concluída**, no desenho ou na lista, com barra de
  progresso — e `Reiniciar` para desmarcar tudo
- buscar por nome ou nota: a lista filtra e o desenho apaga quem não casa

O que ela **não** faz é editar: não dá para renomear, criar, mover ou reindentar
nada. É um documento de leitura, e o texto-fonte não vai junto. As marcações de
quem lê ficam no `localStorage` do navegador dela, presas a uma assinatura do
desenho — trocar o fluxo e reexportar começa uma contagem nova, em vez de
herdar marcas de outro documento.

Ela exporta **o que está desenhado**: um ramo colapsado não aparece, do mesmo
jeito que não aparece no SVG. Expanda tudo antes se quiser tudo.

O estilo da página exportada é o estilo em vigor na hora de exportar: os tokens
de cor são copiados para dentro do arquivo. Abaixo de 860 px a página vira uma
coluna: o desenho em cima, o painel e a lista embaixo.

## Estilos

O estilo tem **dois eixos independentes**, e cada seletor mora junto do que ele
muda:

- **Página** — no canto superior direito da barra: topbar, editor, painéis, o
  realce do texto.
- **Grafo** — no cantinho do próprio palco, embaixo à direita: fundo, nós,
  arestas, tipografia, fundo do SVG e do PNG.

São escolhas separadas porque servem a coisas diferentes: dá para escrever a
noite inteira no **Grafite** e ainda assim entregar o diagrama em **Papel** ou
em **Blueprint**, sem trocar de tema para exportar.

O botão do palco se veste com os tokens do grafo, não com os da página — fundo
translúcido do próprio palco, e um quadradinho com o raio e a espessura de traço
que os nós vão ter. Ele pertence ao desenho que controla.

O fundo do palco ficou com o grafo, não com a página. É o papel em que o
desenho vive — e é ele que sai na exportação; se seguisse a janela, tinta escura
poderia acabar sobre fundo escuro.

Os mesmos oito nomes existem nos dois eixos:

| Estilo | Como página | Como grafo |
|---|---|---|
| **Grafite** | escuro e neutro (o padrão) | nós escuros de traço claro |
| **Papel** | claro e sóbrio | o que melhor imprime |
| **Blueprint** | azul de cianotipia | monoespaçado, canto vivo, arestas em cotovelo |
| **Nanquim** | papel de algodão | tinta e serifa, quase sem cor |
| **Neon** | quase preto arroxeado | traço saturado com halo |
| **Botânico** | claro e terroso | matiz vegetal, cantos largos |
| **Mangá** | papel de revista, tinta e um vermelho | preto e branco: nanquim, retícula e balão de impacto |
| **Sumi-ê** | washi, tinta e o vermelho do carimbo | mancha, pincel seco, enso e carimbo |

Nenhuma das listas desenha miniatura inventada: cada linha carrega o próprio
`data-ui` ou `data-graph`, então o que aparece é o estilo se pintando. Na lista
do grafo, o quadradinho usa o raio e a espessura de traço reais, e o nome vem na
tipografia que os nós vão usar. Escolher não fecha o painel — a graça é
experimentar as combinações.

### Escrever um estilo novo

Um estilo é **um arquivo de tokens**, sem uma linha de JavaScript. Copie o
vizinho mais parecido, troque os valores, ligue o arquivo no `index.html` e
acrescente uma entrada em `UI_THEMES` ou `GRAPH_THEMES` (`app.js`).

Os seletores são `[data-ui="<id>"]` e `[data-graph="<id>"]`, soltos de propósito
— não `:root[...]` — para que um pedaço da página possa ser pintado com outro
estilo. É disso que a prévia do seletor vive.

**`styles/ui/<id>.css`** — página: `--bg` `--panel` `--panel-2` `--ink`
`--ink-soft` `--ink-faint` `--line` `--line-strong` `--accent` `--accent-soft`
`--shadow` `--radius`, o realce do texto (`--syn-id` `--syn-ref` `--syn-mod`) e
`--usw1..3`, as três cores que representam o estilo na lista.

**`styles/graph/<id>.css`** — desenho. O fundo (`--stage-bg`, `--stage-ink`,
`--grid`, `--grid-size`) é CSS comum; o resto o `app.js` lê com
`getComputedStyle`:

| Token | Papel |
|---|---|
| `--hues` | os matizes que os ramos recebem, em ordem |
| `--node-chroma` / `--node-gray` | multiplicam a saturação (de tudo / só do `~cinza`) |
| `--node-fill` `--node-stroke` `--node-text` `--node-soft` `--node-edge` | saturação e luminosidade de cada parte, em HSL |
| `--node-radius` `--node-stroke-width` `--node-accent-width` `--edge-width` | a geometria do traço |
| `--edge-style` | traçado sugerido: `curva`, `cotovelo` ou `reta` — o painel de arranjo pode sobrepor |
| `--graph-font` `--graph-size` `--graph-weight` `--graph-weight-root` | tipografia dos nós |
| `--graph-font-root` `--graph-size-root` | família e corpo só da raiz, quando ela pede um display próprio — uma script de pincel rende bem menor que uma serifa no mesmo corpo |
| `--text-halo` | contorno do papel atrás da letra, para ela não sumir sobre uma textura |
| `--graph-accent` | cor das arestas `@ref` e das setas |
| `--export-bg` | fundo do SVG e do PNG exportados |
| `--gsw1..3` | as cores do estilo na lista |

#### Traço à mão

Cinco tokens a mais tiram o desenho do compasso. Todos são opcionais e valem
zero por padrão: um estilo geométrico não paga nada por eles.

| Token | Papel |
|---|---|
| `--stroke-rough` | amplitude do tremor do contorno, em px (`0` desliga) |
| `--stroke-rough-step` | de quantos em quantos px o traçado é amostrado — passo maior, linha mais solta |
| `--node-shape-set` | conjunto de formas próprias: `manga` troca o losango do `?` por um balão de impacto; `sumie` abandona a caixa e faz de todo nó uma mancha de tinta |
| `--node-wash` | valor por diluição: o nível se lê na carga da tinta, e nos dois mais carregados a letra passa para o papel. O `!` recebe dois níveis a mais — a ênfase é mais tinta, não outra cor |
| `--node-enso` | círculo de pincel em volta da decisão: começa carregado e termina seco, e a abertura é onde o pincel deixou o papel |
| `--node-seal` | carimbo no destaque, na cor do `--graph-accent` — numa pintura de tinta a ênfase é o selo do autor, o único vermelho do desenho |
| `--edge-dry` | *kasure*: o pincel que vai secando deixa o papel aparecer dentro do traço |
| `--edge-taper` | a aresta vira pincel: forma preenchida, cheia na saída e fina na chegada. Quem escolheu tracejado mantém o tracejado |
| `--node-tone` | retícula de meio-tom, uma densidade por nível — é o que substitui o matiz num desenho sem cor (`--tone-ink`, `--tone-paper` afinam o ponto) |
| `--node-tone-band` | tira a retícula de dentro do nó e a põe atrás, numa faixa desta largura. A caixa volta a ser papel limpo e a letra deixa de disputar com o ponto — é o arranjo do quadrinho impresso, em que o texto sempre mora numa área branca |
| `--node-tone-offset` | desloca essa faixa. Em `0` ela sai pareja dos quatro lados e vira auréola; acima disso, vira sombra |
| `--node-accent-invert` | o `!` vira caixa cheia de tinta com a letra no papel |
| `--node-speed-lines` | e ganha linhas de impacto em volta |

O tremor é **determinístico**: a semente vem da chave do nó ou da aresta, então
o mesmo nó treme sempre igual e o desenho fica parado. Acima de 220 nós o traço
caro se desliga sozinho — o estilo continua, o custo por quadro não.

O que o CSS resolve sozinho fica só no arquivo do estilo: a grade milimetrada do
Blueprint, a fibra do papel do Nanquim, o halo do Neon, a retícula do Mangá e o
washi do Sumi-ê são regras comuns, escopadas em `:root[data-graph="<id>"]`.

O Sumi-ê custou o que o Mangá custou, e pela mesma razão: **um estilo só de
tokens acaba parecendo os outros**, porque herda o vocabulário deles — a caixa
arredondada, o contorno, a cor por ramo. Trocar valores muda o tom; trocar
mecanismo muda o desenho. Cada estilo forte trouxe os seus:

| | Mangá | Sumi-ê |
|---|---|---|
| o nó | caixa de contorno grosso | mancha de tinta, sem contorno |
| a hierarquia | densidade da retícula | diluição da aguada |
| a decisão `?` | balão de impacto | enso em volta |
| o destaque `!` | negativo + linhas de impacto | mais tinta + carimbo |
| a aresta | pincelada limpa | pincelada com falha de pincel seco |

## Arquivos

| Arquivo | Papel |
|---|---|
| `index.html` | estrutura, barra do topo, controles do palco e o hub |
| `styles/base.css` | estrutura, editor, palco — e os tokens com valor de partida |
| `styles/ui/<id>.css` | um arquivo por estilo de página, só tokens |
| `styles/graph/<id>.css` | um arquivo por estilo de grafo, tokens (+ o fundo do palco) |
| `projects.js` | os projetos e o hub: guarda, miniaturas, grade e transições |
| `app.js` | parser → layout → SVG animado → interações → documento/vista → editor |
| `styles/hub.css` | a tela de entrada |
| `styles/notes.css` | o painel de texto e a tipografia do Markdown |

O `app.js` está dividido em seções numeradas (parser, medidas, layout, cores,
render, viewport, nós interativos, documento/vista/dobras, painel de detalhes,
editor, texto do nó, exportação, UI, exemplos) para facilitar a iteração.

O `projects.js` carrega antes e só toca no app dentro de funções, chamadas
quando tudo já existe. Ele é dono de uma única porta de gravação: `touch(patch)`
escreve no projeto aberto e em mais nenhum. Toda gravação do app passa por ela —
salvar o texto, colapsar, dobrar, mudar o arranjo, estilizar uma aresta — e é
por isso que trocar de fluxo não vaza estado de um para o outro. Durante o
carregamento de um projeto a porta fica fechada, para que o próprio ato de abrir
não conte como edição.

`state.doc` guarda o texto inteiro e é a fonte da verdade; a caixa de texto
mostra uma *vista* dele, que com dobras ativas omite blocos e os substitui por
marcadores. Digitar reconstrói o documento a partir da vista (`expand`), e as
ações do grafo escrevem no documento e refazem a vista (`setDoc`). As dobras são
ancoradas no caminho do nó na árvore, e não no número da linha, para
sobreviverem a renomeações e a edições acima delas.

O render reaproveita os elementos SVG entre atualizações: casa cada nó com o
elemento anterior por chave, por rótulo ou por posição na árvore, e interpola as
posições num `requestAnimationFrame`. É isso que faz mover, renomear e
reordenar parecerem contínuos em vez de redesenhos.
