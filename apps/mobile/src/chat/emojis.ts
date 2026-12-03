/** Emojis do chat. Cada item é "emoji palavras usadas na busca", separados por vírgula. */
export type CategoriaEmoji = { id: string; nome: string; itens: { emoji: string; busca: string }[] };

const lista = (texto: string) =>
  texto
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const i = t.indexOf(' ');
      return { emoji: t.slice(0, i), busca: t.slice(i + 1) };
    });

export const CATEGORIAS_EMOJI: CategoriaEmoji[] = [
  {
    id: 'pessoas',
    nome: 'Smileys e pessoas',
    itens: lista(`
      😀 sorriso feliz, 😃 sorriso feliz olhos, 😄 rindo feliz, 😁 dentes sorriso, 😆 gargalhada risada, 😅 suor alivio risada,
      🤣 rolando de rir kkk, 😂 chorando de rir kkk, 🙂 leve sorriso, 🙃 de cabeça para baixo ironia, 😉 piscadela, 😊 feliz corado,
      😇 anjo inocente, 🥰 apaixonado corações amor, 😍 olhos de coração amor, 🤩 estrelas encantado, 😘 beijo coração, 😗 beijo,
      ☺️ sorriso timido, 😚 beijo olhos fechados, 😙 beijo sorrindo, 🥲 sorriso com lagrima, 😋 delicia gostoso, 😛 lingua,
      😜 lingua piscando, 🤪 doido maluco, 😝 lingua olhos fechados, 🤑 dinheiro rico, 🤗 abraço, 🤭 risadinha mao na boca,
      🤫 silencio segredo, 🤔 pensando duvida, 🤐 boca fechada ziper, 🤨 desconfiado sobrancelha, 😐 neutro serio, 😑 sem expressao,
      😶 sem boca mudo, 😏 malicia deboche, 😒 tedio chateado, 🙄 revirando olhos, 😬 sem graça careta dentes, 🤥 mentira nariz,
      😌 aliviado calmo, 😔 triste pensativo, 😪 sono cansado, 🤤 babando, 😴 dormindo sono, 😷 mascara doente,
      🤒 febre doente termometro, 🤕 machucado curativo, 🤢 enjoo nojo, 🤮 vomitando, 🤧 espirro gripe, 🥵 calor quente,
      🥶 frio gelado, 🥴 tonto bebado, 😵 zonzo, 🤯 cabeça explodindo chocado, 🤠 cowboy chapeu, 🥳 festa comemorar aniversario,
      🥸 disfarce, 😎 oculos escuros legal, 🤓 nerd oculos, 🧐 monoculo analisando, 😕 confuso, 😟 preocupado,
      🙁 triste, ☹️ muito triste, 😮 surpreso boca aberta, 😯 espantado, 😲 chocado, 😳 envergonhado corado,
      🥺 por favor pidao, 😦 espanto, 😧 angustiado, 😨 medo, 😰 ansioso suor frio, 😥 decepcionado alivio,
      😢 chorando triste, 😭 chorando muito, 😱 grito medo pavor, 😖 aflito, 😣 sofrendo, 😞 desapontado,
      😓 suando frustrado, 😩 exausto, 😫 cansado, 🥱 bocejo sono, 😤 bufando raiva, 😡 raiva bravo,
      😠 zangado, 🤬 xingando palavrao, 😈 diabinho, 👿 diabo bravo, 💀 caveira morri, 💩 coco,
      🤡 palhaço, 👻 fantasma, 👽 alien et, 🤖 robo, 😺 gato sorrindo, 😹 gato rindo,
      😻 gato apaixonado, 🙈 macaco não vejo, 🙉 macaco não ouço, 🙊 macaco não falo,
      👋 tchau oi aceno, 🤚 mao levantada, ✋ mao pare, 🖖 vulcano, 👌 ok perfeito, 🤌 italiano gesto,
      🤏 pouquinho, ✌️ paz vitoria, 🤞 dedos cruzados sorte, 🤟 te amo gesto, 🤘 rock, 🤙 me liga hang loose,
      👈 apontando esquerda, 👉 apontando direita, 👆 apontando cima, 👇 apontando baixo, ☝️ dedo para cima atenção, 👍 joinha positivo curti sim,
      👎 negativo não curti, ✊ punho, 👊 soco, 🤛 soco esquerda, 🤜 soco direita, 👏 palmas parabens,
      🙌 mãos para o alto comemorar, 👐 mãos abertas, 🤲 mãos juntas abertas, 🤝 aperto de mão acordo fechado, 🙏 obrigado por favor rezar, ✍️ escrevendo assinar,
      💅 unha esmalte, 🤳 selfie, 💪 força musculo, 🧠 cerebro, 👀 olhos olhando, 👁️ olho,
      👄 boca, 👶 bebe, 🧒 criança, 👦 menino, 👧 menina, 🧑 pessoa,
      👨 homem, 👩 mulher, 🧓 idoso, 👴 vovo, 👵 vova, 👮 policial,
      👷 obra construção capacete pedreiro, 👷‍♀️ obra construção capacete mulher, 🕵️ detetive, 👨‍⚕️ medico, 👩‍⚕️ medica, 👨‍🍳 cozinheiro,
      👨‍💻 programador computador, 👩‍💻 programadora computador, 👨‍💼 escritorio homem, 👩‍💼 escritorio mulher, 👨‍🔧 mecanico manutenção, 👨‍🏫 professor,
      🤦 facepalm decepção, 🤦‍♂️ facepalm homem, 🤦‍♀️ facepalm mulher, 🤷 sei lá tanto faz, 🤷‍♂️ sei lá homem, 🤷‍♀️ sei lá mulher,
      🙋 levantando a mão eu, 🙅 não negativo, 🙆 ok sim, 🏃 correndo pressa, 🚶 andando, 💃 dançando mulher,
      🕺 dançando homem, 👫 casal, 👨‍👩‍👧 familia, 🗣️ falando, 👥 pessoas grupo
    `),
  },
  {
    id: 'natureza',
    nome: 'Animais e natureza',
    itens: lista(`
      🐶 cachorro, 🐕 cao, 🐱 gato, 🐭 rato, 🐹 hamster, 🐰 coelho, 🦊 raposa, 🐻 urso, 🐼 panda, 🐨 coala,
      🐯 tigre, 🦁 leao, 🐮 vaca, 🐷 porco, 🐸 sapo, 🐵 macaco, 🐔 galinha, 🐧 pinguim, 🐦 passaro, 🐤 pintinho,
      🦆 pato, 🦅 aguia, 🦉 coruja, 🦇 morcego, 🐺 lobo, 🐗 javali, 🐴 cavalo, 🦄 unicornio, 🐝 abelha, 🐛 lagarta,
      🦋 borboleta, 🐌 caracol lesma, 🐞 joaninha, 🐜 formiga, 🕷️ aranha, 🐢 tartaruga, 🐍 cobra, 🦎 lagarto, 🐙 polvo, 🦐 camarao,
      🦀 caranguejo, 🐠 peixe tropical, 🐟 peixe, 🐬 golfinho, 🐳 baleia, 🦈 tubarao, 🐊 jacare, 🐘 elefante, 🦒 girafa, 🦓 zebra,
      🐂 boi, 🐑 ovelha, 🐐 bode, 🦌 veado, 🐓 galo, 🦜 papagaio, 🐾 patas pegadas, 🐉 dragao, 🌵 cacto, 🎄 arvore de natal,
      🌲 pinheiro, 🌳 arvore, 🌴 palmeira coqueiro, 🌱 broto muda, 🌿 erva folha, ☘️ trevo, 🍀 trevo sorte, 🍃 folhas vento, 🍂 folhas secas outono, 🍁 folha,
      🍄 cogumelo, 💐 buque flores, 🌷 tulipa, 🌹 rosa flor, 🥀 flor murcha, 🌺 hibisco, 🌸 flor cerejeira, 🌼 flor, 🌻 girassol, 🌞 sol rosto,
      🌝 lua cheia rosto, 🌚 lua nova rosto, 🌙 lua noite, ⭐ estrela, 🌟 estrela brilhante, ✨ brilho, ⚡ raio energia, 🔥 fogo quente, 🌈 arco iris, ☀️ sol,
      ⛅ nublado, ☁️ nuvem, 🌧️ chuva, ⛈️ tempestade, ❄️ neve frio, ⛄ boneco de neve, 💨 vento rapido, 💧 gota agua, 🌊 onda mar, 🌍 mundo terra
    `),
  },
  {
    id: 'comida',
    nome: 'Comida e bebida',
    itens: lista(`
      🍏 maça verde, 🍎 maça, 🍐 pera, 🍊 laranja, 🍋 limao, 🍌 banana, 🍉 melancia, 🍇 uva, 🍓 morango, 🍈 melao,
      🍒 cereja, 🍑 pessego, 🥭 manga, 🍍 abacaxi, 🥥 coco fruta, 🥝 kiwi, 🍅 tomate, 🍆 berinjela, 🥑 abacate, 🥦 brocolis,
      🥬 alface, 🥒 pepino, 🌶️ pimenta, 🌽 milho, 🥕 cenoura, 🧄 alho, 🧅 cebola, 🥔 batata, 🍞 pao, 🥐 croissant,
      🥖 baguete, 🧀 queijo, 🥚 ovo, 🍳 frigideira ovo frito, 🥞 panqueca, 🥓 bacon, 🥩 carne, 🍗 frango coxa, 🍖 carne osso, 🌭 cachorro quente,
      🍔 hamburguer lanche, 🍟 batata frita, 🍕 pizza, 🥪 sanduiche, 🌮 taco, 🌯 burrito, 🥗 salada, 🍝 macarrao, 🍜 miojo lamen, 🍲 panela sopa,
      🍛 curry, 🍣 sushi, 🍱 marmita, 🍚 arroz, 🍤 camarao frito, 🥟 pastel, 🍦 sorvete, 🍨 sorvete taça, 🍰 bolo fatia, 🎂 bolo aniversario,
      🧁 cupcake, 🍮 pudim, 🍭 pirulito, 🍬 bala doce, 🍫 chocolate, 🍿 pipoca, 🍩 rosquinha, 🍪 biscoito, 🥜 amendoim, 🍯 mel,
      🥛 leite, ☕ cafe, 🍵 cha, 🧃 suco caixa, 🥤 refrigerante copo, 🧋 bubble tea, 🍶 sake, 🍺 cerveja, 🍻 brinde cervejas, 🥂 brinde champanhe,
      🍷 vinho, 🥃 whisky, 🍸 coquetel drink, 🍹 drink tropical, 🍾 champanhe estouro, 🧊 gelo, 🍽️ prato almoço, 🍴 garfo faca, 🥄 colher, 🧂 sal
    `),
  },
  {
    id: 'atividades',
    nome: 'Atividades',
    itens: lista(`
      ⚽ futebol bola, 🏀 basquete, 🏈 futebol americano, ⚾ beisebol, 🎾 tenis, 🏐 volei, 🏉 rugby, 🎱 sinuca, 🏓 ping pong, 🏸 peteca badminton,
      🥅 gol trave, 🏒 hoquei, ⛳ golfe, 🏹 arco flecha, 🎣 pesca, 🥊 boxe luva, 🥋 luta kimono, 🛹 skate, ⛷️ esqui, 🏋️ academia peso,
      🤸 ginastica, 🏊 natacao, 🏄 surf, 🚴 bicicleta ciclismo, 🏇 hipismo, 🧘 yoga meditacao, 🏆 trofeu campeao, 🥇 ouro primeiro, 🥈 prata segundo, 🥉 bronze terceiro,
      🏅 medalha, 🎖️ condecoracao, 🎗️ fita, 🎫 ingresso, 🎪 circo, 🎭 teatro, 🎨 arte pintura, 🎬 cinema claquete, 🎤 microfone cantar, 🎧 fone musica,
      🎼 partitura, 🎹 piano teclado, 🥁 bateria tambor, 🎷 saxofone, 🎺 trompete, 🎸 guitarra violao, 🎻 violino, 🎲 dado jogo, ♟️ xadrez, 🎯 alvo meta,
      🎳 boliche, 🎮 videogame, 🎰 caça niquel, 🧩 quebra cabeça, 🎉 festa parabens, 🎊 confete, 🎈 balao, 🎁 presente, 🎀 laço, 🎆 fogos,
      🎇 faisca, 🎃 abobora halloween, 🎅 papai noel, 🪁 pipa
    `),
  },
  {
    id: 'viagens',
    nome: 'Viagens e lugares',
    itens: lista(`
      🚗 carro, 🚕 taxi, 🚙 suv carro, 🚌 onibus, 🚎 trolebus, 🏎️ carro corrida, 🚓 policia viatura, 🚑 ambulancia, 🚒 bombeiro, 🚐 van,
      🛻 caminhonete, 🚚 caminhao entrega, 🚛 carreta, 🚜 trator, 🛵 moto scooter, 🏍️ moto, 🚲 bicicleta, 🛴 patinete, 🚨 sirene alerta, 🚦 semaforo,
      🚧 obra interditado cone, ⚓ ancora, ⛽ combustivel gasolina posto, 🛣️ estrada rodovia, 🛤️ trilho, 🚂 locomotiva trem, 🚆 trem, 🚇 metro, ✈️ aviao viagem, 🛫 decolagem,
      🛬 pouso, 🚁 helicoptero, 🚀 foguete, 🛸 disco voador, ⛵ veleiro barco, 🚤 lancha, 🛳️ navio cruzeiro, 🚢 navio, 🗺️ mapa, 🧭 bussola,
      🏔️ montanha neve, ⛰️ montanha, 🌋 vulcao, 🏕️ acampamento, 🏖️ praia, 🏜️ deserto, 🏝️ ilha, 🏞️ parque, 🏟️ estadio, 🏛️ predio classico,
      🏗️ construção guindaste obra, 🧱 tijolo parede, 🪵 madeira, 🏘️ casas, 🏚️ casa abandonada, 🏠 casa, 🏡 casa jardim, 🏢 predio escritorio empresa, 🏣 correio, 🏥 hospital,
      🏦 banco, 🏨 hotel, 🏪 loja conveniencia, 🏫 escola, 🏬 loja departamento, 🏭 fabrica industria, 🏰 castelo, 💒 casamento, 🗼 torre, 🗽 estatua liberdade,
      ⛪ igreja, 🕌 mesquita, ⛲ fonte, 🌁 neblina, 🌃 noite cidade, 🏙️ cidade, 🌄 amanhecer, 🌅 nascer do sol, 🌆 entardecer, 🌇 por do sol,
      🌉 ponte noite, 🎡 roda gigante, 🎢 montanha russa, 🎠 carrossel, 📍 localização pino
    `),
  },
  {
    id: 'objetos',
    nome: 'Objetos',
    itens: lista(`
      ⌚ relogio pulso, 📱 celular telefone, 💻 notebook computador, ⌨️ teclado, 🖥️ monitor computador, 🖨️ impressora, 🖱️ mouse, 💽 disco, 💾 disquete salvar, 💿 cd,
      📷 camera foto, 📸 foto flash, 📹 filmadora video, 🎥 camera cinema, 📞 telefone, ☎️ telefone fixo, 📠 fax, 📺 televisao, 📻 radio, 🎙️ microfone estudio,
      ⏱️ cronometro, ⏰ despertador alarme, 🕐 relogio hora, ⌛ ampulheta, ⏳ ampulheta tempo, 🔋 bateria, 🔌 tomada, 💡 ideia lampada, 🔦 lanterna, 🕯️ vela,
      🧯 extintor, 🛢️ barril, 💸 dinheiro voando gasto, 💵 dinheiro nota, 💰 saco de dinheiro, 🪙 moeda, 💳 cartao, 💎 diamante, ⚖️ balança justiça, 🪜 escada,
      🧰 caixa de ferramentas, 🔧 chave inglesa, 🔨 martelo, ⚒️ ferramentas, 🛠️ ferramentas manutencao, ⛏️ picareta, 🪚 serrote, 🔩 parafuso porca, ⚙️ engrenagem configuração, 🪛 chave de fenda,
      🧲 ima, 🧪 tubo de ensaio, 🔬 microscopio, 🔭 telescopio, 📡 antena, 💉 vacina injeção, 💊 remedio, 🩺 estetoscopio, 🚪 porta, 🪑 cadeira,
      🛏️ cama, 🛋️ sofa, 🚽 privada banheiro, 🚿 chuveiro, 🧹 vassoura, 🧺 cesto, 🧻 papel higienico, 🧼 sabao, 🔑 chave, 🗝️ chave antiga,
      🛒 carrinho compras, 🎒 mochila, 👓 oculos, 🕶️ oculos de sol, 🦺 colete segurança, 👔 camisa gravata, 👕 camiseta, 👖 calça, 🧤 luvas, 🥾 bota,
      👟 tenis calçado, 👗 vestido, 👑 coroa, ⛑️ capacete segurança, 🎓 formatura, 💼 maleta trabalho, 👜 bolsa, ☂️ guarda chuva, 💍 anel aliança, 📦 caixa pacote,
      📫 caixa de correio, 📩 mensagem recebida, 📧 email, ✉️ envelope carta, 📥 entrada, 📤 saida envio, 📜 pergaminho, 📃 documento, 📄 pagina documento, 🧾 recibo nota fiscal,
      📊 grafico barras, 📈 grafico subindo, 📉 grafico caindo, 🗒️ bloco notas, 🗓️ calendario, 📅 data calendario, 🗑️ lixeira, 📇 fichario, 🗃️ arquivo, 🗄️ armario,
      📋 prancheta, 📁 pasta, 📂 pasta aberta, 📰 jornal noticia, 📓 caderno, 📚 livros, 📖 livro aberto, 🔖 marcador, 🔗 link corrente, 📎 clipe anexo,
      📐 esquadro, 📏 regua, 📌 alfinete fixar, ✂️ tesoura, 🖊️ caneta, ✏️ lapis, 📝 anotação memorando, 🔍 lupa pesquisar, 🔒 cadeado fechado, 🔓 cadeado aberto,
      🔔 sino notificação, 📢 megafone aviso, 📣 anuncio, 💬 balao conversa, 💭 pensamento
    `),
  },
  {
    id: 'simbolos',
    nome: 'Símbolos',
    itens: lista(`
      ❤️ coração vermelho amor, 🧡 coração laranja, 💛 coração amarelo, 💚 coração verde, 💙 coração azul, 💜 coração roxo, 🖤 coração preto, 🤍 coração branco, 🤎 coração marrom, 💔 coração partido,
      ❣️ exclamação coração, 💕 dois corações, 💞 corações girando, 💓 coração batendo, 💗 coração crescendo, 💖 coração brilhante, 💘 flecha cupido, 💝 coração presente, 💯 cem porcento, 💢 raiva simbolo,
      💥 explosão, 💫 tontura estrela, 💦 gotas suor, 💤 sono zzz, ✅ feito ok concluido check, ☑️ marcado, ✔️ certo, ❌ errado x cancelar, ❎ x verde, ➕ mais soma,
      ➖ menos, ➗ divisao, ✖️ multiplicacao, ❓ pergunta interrogação, ❔ interrogação branca, ❗ exclamação importante, ❕ exclamação branca, ‼️ dupla exclamação, ⚠️ atenção aviso cuidado, 🚫 proibido,
      ⛔ não entre, 🔞 maiores, 📵 sem celular, 🚭 não fumar, ♻️ reciclar, 🔴 bola vermelha, 🟠 bola laranja, 🟡 bola amarela, 🟢 bola verde, 🔵 bola azul,
      🟣 bola roxa, ⚫ bola preta, ⚪ bola branca, 🟥 quadrado vermelho, 🟩 quadrado verde, 🟦 quadrado azul, ⬆️ seta cima, ⬇️ seta baixo, ⬅️ seta esquerda, ➡️ seta direita,
      🔄 atualizar girar, 🔙 voltar, 🔜 em breve, 🔝 topo, 🆗 ok, 🆕 novo, 🆘 socorro sos, ℹ️ informacao, 🅿️ estacionamento, 💲 cifrao,
      ©️ copyright, ®️ registrado, ™️ marca, 🔊 som alto, 🔇 mudo, 🎵 nota musical, 🎶 musica notas, 🏁 bandeira chegada, 🚩 bandeira vermelha, 🏳️ bandeira branca, 🏴 bandeira preta
    `),
  },
];
