# 💗 Sophia + ⚽ bot de campeonato no mesmo número

**Desde 26/12/2026 o serviço roda `src/whatsapp.js` de novo (o bot de campeonato foi religado a pedido do dono).** Nos **grupos** funciona o bot de campeonato completo (camps, jogos, castigo, mutar...), e no **privado** quem atende é a **Sophia** (`src/vendas/sophia.js`). Quem está no meio de um jogo (Cidade Dorme, Técnico...) fala com o jogo no privado; o resto das conversas vai pra Sophia. Pra deixar só a Sophia, troque o start do package.json (e o CMD do Dockerfile) pra `src/sophia.js`.

Chave geral (só o dono, no grupo): `/desligarbot` desliga o bot de campeonato inteiro (a Sophia continua no privado), `/ligarbot` liga, `/statusbot` mostra. Cada função também liga/desliga com `/desativar ...` e `/ativar ...` (veja /ajuda).

Variáveis na Railway: `BOT_NUMBER`, `ADMIN_KEY`, `GEMINI_API_KEY` ou `ANTHROPIC_API_KEY`, `DONOS`, `PROTEGIDOS`, `FECHAR_MANTER`, `FECHAR_BLOQUEADOS` e um volume em `/data`. `src/sophia.js` (só a Sophia, sem o bot de campeonato) continua no código.

No celular do número: `/bloquear` numa conversa = a Sophia nunca mais responde ali; qualquer mensagem sua pausa a Sophia naquela conversa; `/ia` liga de novo.

---

# ⚽ Bot de Campeonato para WhatsApp

Bot que organiza campeonatos **X1, X2 e X3** em grupos de WhatsApp. O jogo roda fora do WhatsApp; o bot só forma os times, sorteia os confrontos, controla a sala e guarda os rankings.

## Como funciona

1. **Novo jeito:** `/iniciarcampx1`, `/iniciarcampx2` ou `/iniciarcampx3` (admin: `aleatorio` no final pro modo aleatório). O bot pergunta a *liga* (20 opções, responde só o número) e *quantos clubes entram* (64/32/16/8/4/2). Depois é só digitar o nome do time (ou só as 3 primeiras letras: se só um time do campeonato começa assim, o bot já coloca a pessoa; se forem vários, pede mais letras). Entrou, não sai mais; só admin tira com `/removertime` (respondendo a mensagem da pessoa ou marcando). `/listacamp` mostra times livres e preenchidos. Quando enche, o bot avisa, cria os confrontos e segue o *cria*. No fim: `/vitoria eu` ou `/vitoria @quem` (admin), ou o jogador fala *ganhei* e o bot pergunta aos admins (`/confirmar` ou `/negar`). As ligas e os clubes ficam em `src/ligas.js` (edite à vontade).
   **Camp aberto:** `/campabertox1`, `/campabertox2` ou `/campabertox3` (só admin). Mesmo menu de liga e tamanho, mas ninguém escolhe time: é só digitar *vou jogar* (ou `/voujogar`). Quando as vagas fecham (clubes × jogadores por time, ex.: 4 clubes no x3 = 12), o bot sorteia os clubes e embaralha todo mundo entre os times. `/listacamp` mostra os inscritos, `/removertime` (admin) tira alguém e `/comecar` (admin) sorteia antes de encher, com quem já entrou.
   _Jeito antigo (ainda funciona):_ `/iniciar` e escolher a competição (`/champions`, `/libertadores`, `/brasileirao`) e o modo (`/x1`, `/x2`, `/x3`)
2. Cada pessoa **digita o nome do clube** pra entrar nele (aceita apelido e erro de digitação)
3. Quando todos os clubes enchem, o bot sorteia os confrontos (mata-mata, com folga se o número for ímpar)
4. Em cada jogo, alguém manda `cria`: quem mandar primeiro faz o **time adversário** criar a sala. O bot marca o time que vai criar
5. O criador manda `/sala CÓDIGO` e o bot marca o outro time
6. Fim do jogo: `/placar 3x1` (seu time primeiro) e o adversário confirma com `/confirmar`. Empate: `/placar 2x2 pen 4x3`
7. Cada jogador registra `/gols N` e `/assist N` da última partida

Rankings: `/ranking` (ELO), `/trofeus`, `/artilharia`, `/derrotas`, `/duplas`, `/trios`, `/meuperfil`, `/meudesempenho`, `/historico`.

Admins do grupo (ou quem iniciou o campeonato) podem usar `/comecar`, `/cancelar` e `/forcar`.

## Contagem de gols e assistências (com print)

1. O jogador manda o **print** do fim da partida e escreve, por exemplo, `fiz 2 gols, dei 1 assistência` (na legenda do print, ou antes/depois dele, em até 15 minutos). Sem print, o bot não anota nada.
2. O bot registra um pedido pendente. Um **admin** responde ao print com `/ok` para confirmar.
3. Para corrigir os números: `/reg @fulano 2 gols 1 assistência`, também **respondendo ao print**. O `/reg` não funciona sem citar um print.
4. Cada registro conta 1 partida jogada. Um mesmo print não pode ser contado duas vezes.
5. **Remover (admin):** `/remover3gol @fulano` ou `/remover5assistencia @fulano` tira gols/assistências (só se a pessoa tiver essa quantidade). **Resetar (admin):** `/resetartilharia` pede confirmação; `/resetartilharia confirmar` zera tudo.
6. **Adição manual (admin, sem print):** `/add @fulano 3 gols 2 assistências` soma direto. Opcional `4 jogos` para contar partidas (por padrão soma 0 jogos). Vários jogadores: um por linha, separados por `;` ou só marcando um depois do outro.

Consultas: `/artilheiros` ou `/assistencias` (mesma lista: todos marcados, por participações = gols + assistências), `/pendentes`.

## Variáveis de ambiente

| Variável | Para quê |
|---|---|
| `BOT_NUMBER` | Número do WhatsApp do bot, só dígitos com DDI (ex.: `5511999998888`) |
| `ADMIN_KEY` | Senha da página de pareamento |
| `DATA_DIR` | Pasta de dados (login + campeonatos). **Precisa ser um volume** (`/data`) |
| `PORT` | Porta da página web (a Railway define sozinha) |
| `PREFIX` | Prefixo dos comandos (padrão `/`) |

## Conectando o WhatsApp (sem QR code)

1. Abra `https://SEU-SITE/?key=SUA_ADMIN_KEY` no navegador do celular
2. A página mostra um código de 8 caracteres
3. No WhatsApp **do número do bot**: Aparelhos conectados → Conectar um aparelho → **Conectar com número de telefone** → digite o código
4. Adicione o número do bot no grupo e deixe como admin

A sessão fica salva no volume, então não precisa parear de novo a cada atualização.

## Usando o WhatsApp pessoal

Funciona. O bot entra como "aparelho conectado": não muda foto, nome nem recado. As respostas do bot aparecem no grupo como mensagens enviadas pelo dono do número, e o que o dono digitar (`/iniciar`, nome de clube, `cria`) também vale como comando. O dono é sempre admin do bot. Mantenha o celular com internet pelo menos a cada poucos dias, senão o WhatsApp desconecta o aparelho.

## Editando os clubes

Abra `src/clubs.js`. Cada clube tem um nome e uma lista de apelidos. É só adicionar, tirar ou corrigir.

## Rodando os testes

```
npm install
npm test
```

## Avisos

- A conexão usa uma biblioteca **não oficial** (Baileys). Use um número só do bot; existe risco de banimento do número
- Os dados ficam num arquivo JSON, suficiente para grupos de amigos


## Modo aleatório

O admin manda `/x3aleatorio` (ou `/x1aleatorio`, `/x2aleatorio`). Dá pra já incluir a competição e a fase: `/x3aleatorio libertadores quartas`.

1. O bot mostra as fases: `/final` (2 times), `/semi` (4), `/quartas` (8), `/oitavas` (16). Só admin escolhe.
2. Aparecem os clubes e cada pessoa digita o nome de um clube pra entrar.
3. Quando todas as vagas enchem, o bot **embaralha os jogadores entre os times** e **sorteia os confrontos**.
4. O admin pode usar `/comecar` pra sortear antes de encher: forma quantos times completos der (mínimo 2) e quem sobrar fica de fora.

Depois disso o campeonato segue normal (`cria`, `/sala`, `/placar`, `/confirmar`).

## Times durante as inscrições

- Quando alguém entra num clube, o bot mostra o time (nome + jogadores marcados + vagas livres).
- `/listatimes` mostra todos os times: completos e com vagas.
- O bot **ignora `/lista`** de propósito, porque outro bot do grupo usa esse comando. Gols e assistências: `/artilheiros`.

## Prêmio Puskas (gol mais bonito do dia)

- O jogador manda o **vídeo do gol com a legenda `/puskas`** (ou responde ao vídeo com `/puskas`). Os gols **ficam guardados até acontecer uma votação** (não somem na virada do dia). Máximo de **10 gols esperando votação**; o 11º é recusado até o admin votar.
- `/puskas lista` mostra os gols esperando votação. `/puskas remover N` tira um gol (o autor ou admin).
- **Admin:** `/iniciar puskas` fecha o grupo (só admins falam), explica como funciona e reenvia os gols da lista, um de cada vez ("Gol 1 de N — gol do @fulano"), pedindo pra reagir no mais bonito. Depois reabre o grupo pra todos votarem. Precisa de pelo menos 2 gols. **O número do bot precisa ser admin do grupo** pra fechar/abrir (se não for, o bot avisa e segue sem fechar). Se o grupo já estava fechado, o bot não mexe nele.
- A votação é por **reação**: cada pessoa reage (qualquer emoji) no vídeo do gol que achou mais bonito. 1 voto por pessoa (reagir em outro gol muda o voto; tirar a reação tira o voto). Não vale votar no próprio gol.
- Plano B se a reação não funcionar: `/puskas votar N`.
- **Admin:** `/encerrar puskas` apura, revela os autores, reenvia o vídeo vencedor e soma 1 Puskas pro autor ("@fulano agora tem 2 Puskas"). **A votação não fecha sozinha: o admin precisa mandar `/encerrar puskas`.** `/puskas hall` (ou `/puskas ranking`) mostra todo mundo que já ganhou, com a contagem, marcando as pessoas. Tudo fica salvo no volume. Em caso de empate, todos os empatados vencem. `/cancelarpuskas` (ou `/puskas cancelar`) cancela a votação e descarta os votos, **mas mantém os gols**: dá pra abrir de novo com `/iniciar puskas`.
- Os vídeos ficam em `DATA_DIR/puskas`. Os que não ganham são apagados na apuração. **O hall e os vídeos dos vencedores nunca são apagados sozinhos.** Pra economizar espaço, um admin pode usar `/limparpuskas` (mostra quanto dá pra liberar) e `/limparpuskas confirmar`, que apaga só os *vídeos* de vencedores com mais de 60 dias; o hall e a contagem de Puskas ficam.

## Castigo (tirar o admin por 24h)

- **Admin:** `/castigo @fulano` tira o admin da pessoa por **24 horas**. `/castigos` mostra quem está de castigo e quanto falta.
- **Não dá pra perdoar nem renovar:** o castigo dura exatamente 24h. Castigar de novo quem já está de castigo só mostra quanto falta.
- Durante o castigo, **ninguém consegue promover a pessoa de novo** (nem manualmente, nem por outro bot): quando o WhatsApp avisa que ela virou admin, o bot tira o admin na hora e avisa o grupo. Há também uma conferência a cada 2 minutos e ao reconectar, caso algum aviso se perca.
- **Outro bot (o que puxa campeonato):** ao castigar, o bot também manda no grupo `/removeadmin @fulano` pra tirar a pessoa da lista de admins daquele bot. Se alguém mandar `/addadmin` marcando (ou respondendo) quem está de castigo, o bot espera 3 segundos e manda `/removeadmin` de novo. Os comandos podem ser trocados com as variáveis `CMD_TIRAR_ADMIN_OUTRO_BOT` e `CMD_DAR_ADMIN_OUTRO_BOT`. Limite: só percebe o `/addadmin` quando alguém manda a mensagem; se o outro bot der admin por outro caminho, o bot não vê.
- Depois de 24h o castigo acaba sozinho (o bot não promove ninguém; um admin pode promover de novo).
- **Números blindados:** a variável `PROTEGIDOS` (números separados por vírgula, só dígitos com DDI, ex.: `5511999998888,5511988887777`) lista quem **não pode ser castigado**.
- **O número do bot precisa ser admin do grupo.** O bot não consegue rebaixar a dona (criadora) do grupo.
- Os castigos ficam salvos no volume, então sobrevivem a reinícios.


## /fechar grupo eu (REMOVIDO em 23/12/2026 a pedido do dono — o que segue é histórico)
- Quem está em `FECHAR_MANTER` (variável no servidor) ou foi marcado pelo dono com `/manteradm @fulano` nunca perde o admin no `/fechar grupo eu` (ex.: os donos do outro bot, que tira o admin do nosso bot se mexerem neles, e o próprio outro bot). `/tirarmanteradm @fulano` tira, `/manteradms` lista.
- `FECHAR_BLOQUEADOS` (servidor) e `/bloquearfechar @fulano` (dono): admin que não pode usar o `/fechar` nem o `/abrir`. `/desbloquearfechar @fulano` libera, `/bloqueadosfechar` lista.
- Quando o grupo abre (do jeito que for) e o admin de todo mundo volta, o bot manda `/addadmin @fulano` de cada um no grupo, pra eles voltarem a ser ADM do outro bot — sem flood: 4 de cada vez, com pausa entre os lotes, espalhado em ~30 min (a fila continua se o bot reiniciar) (`CMD_ADDADMIN` muda o comando; `nao` desliga).

## Ligar e desligar funções (só o dono, pelo grupo)
Vale pra todos os grupos. O campeonato e os jogos nunca desligam por aqui (jogo tem o `/desativar <jogo>` próprio).
- `/desativar tudo` / `/ativar tudo` — boas-vindas, gols e assistências, rankings, Puskas, moderação (/ban, advertências, /marcar, /votacao; o /fechar e o /abrir continuam). O castigo, o mutar (/mutar, /desmutar, /mutados — apaga até de admin) e a zoeira ficam ligados (só desligam com `/desativar castigo`, `/desativar mutar` ou `/desativar zoeira`).
- `/desativar bem-vindo`, `/desativar assistência e gol`, `/desativar rankings`... (`/ativar ...` liga). Também colado: `/desativartudo`, `/ativarbemvindo`.
- `/funcoes` — mostra o que está ligado. Comando de função desligada é ignorado em silêncio (pode ser de outro bot), e o `/ajuda` só mostra o que está ligado.
- Na primeira subida desta versão tudo foi desligado (pedido do dono), menos o camp e os jogos.

## Boas-vindas
Quando alguém novo entra no grupo, o bot manda a foto de perfil da pessoa (se ela deixar ver; senão só o texto) com uma mensagem de boas-vindas marcando ela. Para desligar, coloque a variável `BOAS_VINDAS=nao` na Railway. O bot precisa estar no grupo (admin não é obrigatório).

## Jogos 🎮

- `/quiz [N]` (admin): quiz de futebol — o bot pergunta no grupo, o primeiro que escreve a resposta certa ganha 1 ponto. Banco de perguntas em `src/quiz_dados.js`.
- `/cidadedorme` (admin): abre as inscrições (digitar *eu*), `/iniciarjogo` começa. Cada um recebe o papel no privado (assassino, detetive, médico, cidadão); de noite agem por privado (`/matar N`, `/salvar N`, `/investigar N`), de dia `/votar N`.
- `/lugares` (admin): Adivinha o Lugar — cada um recebe um lugar secreto no privado e descreve na sua vez sem dizer o nome; quem adivinhar primeiro pontua. Lugares em `src/lugares_dados.js`.
- `/tecnico` (admin): Jogo do Técnico 11x11. Lista aberta ("eu", de 2 a 12 jogadores; o ideal é 6 a 10) e o admin começa com `/iniciarjogo`. Os times (🔵 Azul x 🔴 Vermelho, no máximo 1 pessoa de diferença) são sorteados e **tudo é montado no privado**: 1) cada time vota a *formação* (4-4-2, 4-3-3, 4-2-3-1, 4-3-2-1, 3-5-2, 3-4-3, 5-3-2, 5-4-1; 2 votos iguais valem, todos diferentes = sorteio); 2) as funções são sorteadas: com 1 técnico ele faz tudo; com 2, ataque+meio e defesa+goleiro; com 3, ataque / meio / defesa+goleiro; com 4 ou mais, ataque / meio / defesa e os *extras* (extra 1 = goleiro, com a tática do goleiro + 1 jogador de um setor sorteado; extra 2 = 1 jogador de cada um de 2 setores; extra 3+ = 1 jogador de um setor; quem cuida do setor sempre fica com pelo menos 1); 3) cada técnico escolhe a *tática* e os *jogadores* respondendo com os números (vários de uma vez, ex.: `3 7 9`). Nada de dica, e os colegas não veem a escolha uns dos outros. Os dois times recebem listas espelhadas (mesmos arquétipos, notas quase iguais), com jogadores atuais e lendas. Nota do time = coesão (5 pares: ataque+meio, meio+defesa, ataque+defesa, goleiro+defesa, goleiro+meio) + encaixe dos jogadores + formação + confronto de estilos. Depois a partida sai no grupo lance a lance (10 lances, 7s entre eles, placar nos gols, pênaltis se empatar) e o bot mostra *por que deu isso*. Quem não terminar a tempo (2,5 min na formação, 6 min nas escolhas) tem o resto sorteado. `/reenviar` manda o privado de novo. Regras, jogadores e arquétipos em `src/tecnico_dados.js`; liga/desliga com `/ligarjogo tecnico` e `/desativar tecnico` (dono).
- `/desenho` (admin): Desenhe e Adivinhe (tipo Gartic) — abre a lista ("eu"), `/iniciarjogo` com 3+ jogadores. Na vez de cada um, o bot manda uma palavra secreta no privado; a pessoa desenha (no celular ou no papel + foto) e **manda a imagem pro bot no privado**; o bot posta no grupo sem dizer quem fez e quem escrever a palavra certa primeiro pontua (quem desenhou também). Quem desenha e fala a palavra no grupo perde a vez. `/minhapalavra` ou `/reenviar` no privado reenviam a palavra. Palavras em `src/desenho_dados.js`; liga/desliga com `/ligarjogo desenho` e `/desativar desenho` (dono).
- (removido em 23/12/2026) `/fechar grupo eu` (qualquer admin): fecha o grupo só pra quem mandou e pro criador — tira o admin de **todos** os outros. Também aceita `/fechar @fulano` (deixa o marcado no seu lugar). O bot e o criador do grupo continuam. A lista fica salva. `/abrir` (admin marcado ou o dono) devolve o admin pra todo mundo e reabre o grupo. O WhatsApp mostra no grupo os avisos de "fulano deixou de ser admin" (o bot não consegue esconder isso). **Qualquer abertura do grupo devolve o admin automaticamente** (pelo `/abrir`, manualmente nas configurações ou por outro bot que abra o grupo depois de um campeonato). Outros bots marcados com `/ignorarbot` não são rebaixados (precisam continuar admin pra abrir o grupo).
- Os três jogos (Quiz, Cidade Dorme e Adivinha o Lugar) vêm **ligados**. Um admin pode desligar ou ligar com `/desligarjogo` e `/ligarjogo` `[quiz|cidadedorme|lugares]`; a escolha fica salva.
- Ao abrir cada jogo o bot marca todo mundo do grupo (marcação oculta) e explica as regras em poucas linhas.
- Comuns: `/entrar`, `/sairjogo`, `/pular`, `/apurar` (admin), `/cancelarjogo` (admin). Os prazos são retomados se o bot reiniciar.
- `/reenviar` (no grupo ou no privado): quem está jogando recebe de novo, no privado, o papel/lugar secreto (e a ação da noite). Serve quando a mensagem não chegou ou apareceu como "Aguardando mensagem". Há uma espera de 15 s entre pedidos.

## Moderação

- `/mutar @fulano` (admin; dá pra marcar várias pessoas ou responder a mensagem dela): tudo que a pessoa mandar no grupo é **apagado automaticamente**, mesmo que ela seja admin (o bot precisa ser admin do grupo pra apagar). Nem os comandos dela são lidos.
- `/desmutar @fulano`: só um admin que **não** esteja mutado libera. `/mutados` lista quem está mutado. Os números protegidos (`PROTEGIDOS`) não podem ser mutados. O mute fica salvo e continua depois de reiniciar o bot.
- `/fechar` e `/abrir` (admin): fecha o grupo (só admin fala) ou abre de novo. O bot precisa ser admin do grupo; se já estiver como pedido, ele avisa.
- `/marcar texto` (admin): o bot apaga a mensagem do admin e reenvia o mesmo texto marcando todo mundo do grupo (marcação oculta). Pra apagar, o bot precisa ser admin do grupo; senão a original fica e só o reenvio sai.
- `/votacao` (admin): marca todo mundo e manda uma enquete do WhatsApp: *Vamos jogar X2 ou X3?* e **fecha o grupo** (só admin fala; um admin libera com `/abrir`). Os votos aparecem na própria enquete.

- `/ban @fulano [motivo]` (admin; ou responda a mensagem da pessoa): tira a pessoa do grupo. O bot precisa ser admin e não consegue tirar o criador do grupo. Números protegidos não podem ser banidos.
- `/advertencia @fulano motivo` (admin): advertência **por escrito**: o bot publica o motivo, quem aplicou, a data e o total. O motivo é obrigatório. `/advertencias` lista quem tem advertência (marcando as pessoas) e `/advertencias @fulano` mostra o histórico. `/removeradvertencia @fulano` (admin) tira a última. Fica salvo.

## Zoeira

- `/castigoeterno @fulano` (qualquer um; ou responda a mensagem da pessoa): brincadeira, o bot só manda um texto dramático de "castigo eterno" marcando a pessoa. Não muda nada de verdade (não muta, não tira admin).

## Grupos autorizados (só o dono libera o bot)

- O dono é quem tem o número em `DONOS` (se não existir, vale `PROTEGIDOS`). Sem nenhum número, a regra fica desligada.
- Na primeira vez que o bot liga com a regra, **todos os grupos em que ele já está ficam autorizados** (nada quebra). Dali em diante, grupo novo precisa de autorização.
- Se **o dono** adicionar o bot num grupo, o grupo é autorizado sozinho. Se **outra pessoa** adicionar, o bot avisa que só funciona em grupos do dono e **sai**. Se não der pra saber quem adicionou, o bot **fica quieto** (ignora tudo, sem boas-vindas) até o dono mandar `/autorizar` no grupo.
- `/autorizar` (só o dono, dentro do grupo): libera o grupo. `/desautorizar` (só o dono): o bot avisa e sai do grupo.
- Ao ligar, o bot escreve no log quantos grupos tem e quais estão autorizados (`[grupos] ...`).
- Limite do WhatsApp: ninguém consegue impedir que alguém adicione o bot ou o promova a admin; o que o bot faz é ignorar ou sair de grupos que o dono não liberou.

## Jogos rolando e votação

- `/listatimes` e `/listacamp` agora também funcionam **depois que as inscrições fecham**: mostram os jogos da rodada com quem joga (marcado), o estado de cada um (esperando *cria*, criando a sala, jogando com o código da sala, aguardando confirmação, finalizado), os classificados e as reservas.
- `/votacao` **não abre enquanto houver campeonato rolando** (em configuração, inscrições ou com jogo sem vitória confirmada). Ela só volta a valer depois que o camp termina ou com `/cancelar`.

## Reservas

- `/reserva`: entra na fila de reservas do campeonato. Só vale quando as vagas já encheram (se ainda tem vaga, o bot manda a pessoa entrar de verdade). `/sairreserva` sai da fila e `/reservas` mostra a fila.
- Quando um admin tira alguém de um time (`/removertime`), **o primeiro reserva entra automaticamente no lugar**, no mesmo time, e também nas partidas que ainda não terminaram. No camp aberto, quem sobrar no sorteio vira reserva e, se alguém sair antes de fechar, o reserva entra. Sem reserva, o time fica com menos gente.
- `/removertime` agora também funciona com o campeonato em andamento. Um admin que quer sair do próprio time manda `/removertime eu`. O atalho **`/RM`** faz o mesmo: `/RM @fulano` remove outra pessoa e `/RM eu` você sai.

### Marcações no fim do jogo e na lista
- Quando a vitória é confirmada, o bot mostra os dois times e marca **todo mundo**: quem avança e quem foi eliminado.
- Em /listatimes e /status, os clubes **já classificados** na fase aparecem com todos os jogadores marcados.

### /preencherboot (preencher o time do outro bot)
- Admin manda `/preencherboot 3 nome do time` (ou `/preencher boot 3 nome do time`). O bot sorteia 3 pessoas do grupo sem histórico e sem mensagens e escreve no grupo, uma por vez (pausa de 2,5 s), `/at @fulano nome do time`, o comando do outro bot. Quem foi colocado não é sorteado de novo. O bot **fecha o grupo** antes de começar (só admin fala); um admin libera depois com `/abrir`.
- O bot não enxerga o camp do outro bot: você informa quantas vagas faltam e o nome do time. Se o outro bot ignorar comandos de outro bot, não vai funcionar.

### Voltar pro time depois de sair
- Quem foi removido do time (por um admin, ou o admin que usou `/removertime eu` / `/RM eu`) volta **digitando o nome do time**: o mesmo ou outro que tenha vaga livre, em qualquer fase do camp (inscrições ou camp rolando). Se o time estiver cheio, o bot avisa e mostra os times com vaga. Quem nunca saiu de um time não entra assim depois que o camp começa.
- **/adicionar @fulano nome do time** (admin): coloca a pessoa no time (também respondendo à mensagem dela; `/adicionar eu nome do time` pra você). Vale nas inscrições e com o camp rolando. Avisa se o time está cheio ou se a pessoa já está em outro time. Sem o nome do time, devolve a pessoa pro time de onde ela saiu. No camp aberto entra na lista de inscritos. `/adicionar @fulano 3 gols` continua somando estatísticas, como o `/add`.

### Desativar jogos (só o dono)
- **/fechar time** (ou /fechartime, admin): durante as inscrições, os times que ainda têm vaga ficam de fora (não conta derrota) e o camp segue só com os completos; com número ímpar, um passa direto.
- **/desativar cidade dorme**, **/desativar lugares** e **/desativar quiz**: só o dono do bot (número em `DONOS`, ou `PROTEGIDOS` se não houver `DONOS`) usa. O jogo fica desligado em todos os grupos, encerra o que estiver rolando e **continua desligado, inclusive depois de reiniciar**, até o dono usar **/ativar** (ex.: `/ativar cidade dorme`).
- Enquanto estiver desativado pelo dono, o `/ligarjogo` dos admins não liga de volta.

### Camp com 3 times e /completar
- No menu "quantos clubes entram" a opção **7 — TRIANGULAR** monta o camp com 3 times (um jogo na 1ª fase e um time folga direto pra final).
- **/completar** (admin, durante as inscrições): preenche as vagas que faltam (ex.: um time inteiro faltando) sorteando membros do grupo que **não têm histórico de partidas e nunca mandaram mensagem no grupo**, e já começa o camp. Se não houver gente suficiente assim, não completa e avisa. O bot só sabe quem falou a partir do momento em que esta versão entrou no ar.

## Perfil, desempenho e histórico

- `/meuperfil [@fulano]`: ELO, jogos (V/D e aproveitamento), títulos, vices, gols, assistências, sequência atual, melhor sequência de vitórias e maior sequência de derrotas. Sem marcar, mostra o seu; marcando (ou respondendo a mensagem de alguém), mostra o da pessoa.
- `/meudesempenho [@fulano]`: vitórias, derrotas e aproveitamento **de hoje** (fuso de São Paulo).
- `/historico`: os 10 últimos campeonatos encerrados do grupo (data, competição, modo e campeões marcados).

- `/confronto @fulano` (ou responda a mensagem da pessoa): seu histórico de partidas **contra** ela: quantas partidas, vitórias de cada um, seu aproveitamento, as 5 últimas e, se houver, quantas jogaram juntos.

## História de amor (brincadeira)

- `/historiadeamor @fulano` (ou responda a mensagem da pessoa; também vale `/historia`): o bot conta a história de amor de quem mandou com a pessoa marcada e por que ela acabou (a culpa é sempre de quem foi marcado). Se marcar duas pessoas, o casal é formado pelas duas. Cada abertura e cada final só se repetem depois de passar por todos os outros, então sai sempre um diferente. Os textos ficam em `src/historias.js`.

## Marcações e sorteios

- Rankings e listas (`/ranking`, `/trofeus`, `/artilharia`, `/derrotas`, `/duplas`, `/trios`, `/meuperfil`, listas de times) **marcam as pessoas** que aparecem.
- Quando o camp chega na hora de escolher o time, o bot **abre o grupo** (se estiver fechado) e **marca todo mundo** na mensagem das inscrições.
- `/embaralhar` e o modo aleatório misturam os jogadores de verdade: nenhum time fica igual ao de antes e o sorteio escolhe a opção que menos repete quem já jogava junto (com 2 times de 3, o mínimo possível é manter 2 duplas).

### Estabilidade
- **Mensagens no mesmo instante:** o WhatsApp junta mensagens que chegam quase juntas num lote e marca o lote todo com o tipo da primeira. Quando uma mensagem do próprio bot vinha primeiro, as mensagens das pessoas no mesmo lote eram marcadas como "eco" e ignoradas (por isso, quando duas pessoas mandavam o nome do time ou "eu" ao mesmo tempo, só uma contava). Agora cada mensagem é avaliada sozinha (`src/entrada.js`): vale se for recente, e nunca é tratada duas vezes.
- O bot guarda por 5 minutos os dados de cada grupo (membros/admins) em vez de pedir ao WhatsApp a cada mensagem enviada. Isso evita o erro `rate-overlimit` (429) que travava o bot quando ele mandava várias mensagens seguidas.

## Modo prospecção

Quem joga ou já jogou Cidade Dorme / Adivinha o Lugar nunca recebe nada do atendente (o histórico é salvo a partir desta versão).

Ligar na Railway: `VENDAS_ATIVO=sim` e `VENDAS_MODO=prospeccao`. Só conversas em que o dono mandou a primeira mensagem com "teste sem custo" (ou "amostra sem custo") são atendidas. O atendente explica o teste, pede o material, avisa no Telegram e espera o dono enviar o teste em visualização única. Depois disso não manda nada sozinho: responde quando a pessoa falar, negocia e manda o Pix. Avisa se disserem que pagaram, ou se ficarem 2 h em silêncio após o Pix (`VENDAS_PIX_AVISO_HORAS`). Preços em `src/vendas/prospeccao.js`. Abordagem por saudação: se o dono mandar só "Opa, boa tarde, tudo bem?", o atendente se apresenta como o Estúdio Digital quando a pessoa responder, explica os serviços e manda os exemplos de `src/vendas/exemplos/` (lista em `exemplos.json`; só entra quem tem o arquivo na pasta; o dono recebe aviso e pode escrever `/parar` na conversa). `VENDAS_MENSAGENS` (opcional) guarda o texto que o dono já mandou a cada contato e o que a empresa respondeu: `{"parte do nome":{"m":"mensagem","r":"resposta","x":true}}` (`x` = já recusou).
