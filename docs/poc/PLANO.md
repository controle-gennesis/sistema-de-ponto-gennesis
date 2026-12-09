# Plano da POC — Gestão de manutenção predial (SRA/RN)

Prova de conceito do pregão da Superintendência Regional de Administração no RN (MGI): plataforma de manutenção predial com três atores — a **Administração**, a **empresa gerenciadora** (nós) e a **rede credenciada** (empresas que executam os serviços).

Versão visual deste plano: https://claude.ai/artifact/9aGnAFfhBW6YfU6PsZoJMQ

## Resumo

- 45 requisitos: **23 críticos**, 17 essenciais, 4 relevantes, 1 complementar (contando um a um; ver "Observações do edital").
- **11 já funcionam.** Os outros 34 viraram **20 tópicos** em duas trilhas, mais 2 extras e uma fase final.
- Para passar: todos os críticos; 16 de 18 essenciais; 3 de 4 relevantes; 4 de 5 complementares (item 4.2 do edital).
- Só conta o que estiver funcionando na hora (item 4.6). A POC acontece até 5 dias úteis depois da convocação, então tudo precisa estar pronto antes do resultado do pregão.

## Quem faz o quê

| Trilha | Pessoa | Usuário do git | Tema |
|---|---|---|---|
| Trilha 1 | David | `David` | Rede credenciada e ciclo da OS |
| Trilha 2 | Lucas | `lucassouzs` | Dinheiro, orçamento e controle |

Extras: quem terminar a própria trilha primeiro. Fase 3: os dois juntos.

## Regras para um não atrapalhar o outro

1. **Cada arquivo tem um dono** (lista abaixo). Precisou mexer no arquivo do outro? Não mexe: anota em "Pendências para a Fase 3" ou pede para o dono.
2. **Coisa nova é arquivo novo**: rota, service, página e componente novos, cada um no seu arquivo.
3. **Tudo pendura no chamado**: as duas trilhas ligam suas tabelas ao id da OS que já existe (`GestaoOsWorkOrder.id`). Nenhuma trilha precisa das tabelas da outra para funcionar.
4. **Banco em blocos separados**: modelo novo vai no fim do `apps/backend/prisma/schema.prisma`, no bloco da sua trilha. Para apontar para um modelo que não é seu, guarde só o id com `@@index`, **sem `@relation`** — assim você não edita o modelo do outro, que é onde dá conflito.
5. **Migração só das suas tabelas**: SQL que pode rodar duas vezes (`IF NOT EXISTS`, como o projeto já faz), pasta com `t1_` ou `t2_` no nome (ex.: `20261215120000_t2_empenhos`) e o "ensure" no arquivo da sua trilha.
6. **Rota nova já nasce protegida** com `requireModuleAccess` (`apps/backend/src/middleware/permissionAuth.ts`). Hoje muita rota só confere o login, e a comissão vai testar bloqueio por perfil.
7. **Branch por tópico, merge rápido**: branch `poc/<tópico>-<nome>`, PR pequeno, merge no main ao fechar o tópico. Todo dia: `git pull`, e em `apps/backend` `npx prisma migrate deploy` e `npx prisma generate`.

## Dono de cada arquivo

**Trilha 1 (David)** — tudo que já existe da Gestão de OS:
- `apps/backend/src/services/GestaoOs*.ts`, `controllers/GestaoOsController.ts`, `routes/gestaoOs.ts`, `lib/gestaoOs*.ts` (inclui `gestaoOsAccess.ts`)
- `apps/frontend/src/components/gestao-os/*`, `app/ponto/sistema-gestao-os/*`, `app/ponto/meus-chamados/*`
- upload de anexos (`apps/backend/src/lib/persistentUpload.ts`) e o que for novo da rede credenciada e do portal

**Trilha 2 (Lucas)**:
- módulo de Contratos: `controllers/ContractController.ts`, `lib/contractOverview.ts`, `app/ponto/contratos/*`
- auditoria: `lib/auditLog.ts` e a extensão de auditoria em `lib/prisma.ts`
- permissões: `routes/permissions.ts`, `packages/permission-modules/*`, editor de permissões
- Drive (`services/DriveService.ts`, `components/drive/*`)
- o que for novo de empenhos, orçamento da demanda, auditoria, acervo e assinatura

**Arquivos comuns** (só na Fase 0, ou combinando antes): `apps/backend/src/index.ts`, `apps/frontend/src/components/layout/Sidebar.tsx`, `apps/backend/src/lib/ensureProductionSchema.ts`.

## Fase 0 — Preparação

**Status: não feita.** Só fazer quando os dois combinarem. Uma pessoa faz num PR só, a outra revisa; depois disso ninguém mais abre os arquivos comuns.

1. **Rotas novas registradas**: criar os arquivos de rota vazios de cada trilha e registrá-los no `apps/backend/src/index.ts`. Trilha 1: rede credenciada e portal. Trilha 2: empenhos, orçamento da demanda, auditoria, acervo e assinatura. Extra: BI.
2. **Permissões e menu**: cadastrar as chaves novas em `packages/permission-modules` e os itens no `Sidebar.tsx`, já apontando para as páginas de cada um (escondidos até ficarem prontos, porque o main vai para produção).
3. **Encaixe de abas na OS**: as abas da OS estão em `CHAMADO_DETAIL_TABS` (`SistemaGestaoOsPageClient.tsx`) e em `MEUS_CHAMADOS_DETAIL_TABS` (`MeusChamadosPageClient.tsx`). As duas listas passam a juntar dois arquivos novos, `abasTrilha1.tsx` e `abasTrilha2.tsx`, para a Trilha 2 colocar "Orçamento" e "Medição" na OS sem abrir os arquivos da Trilha 1.
4. **Ensure separado**: `ensureTrilha1Schema.ts` e `ensureTrilha2Schema.ts`, chamados pelo `ensureProductionSchema.ts`.
5. **Blocos no schema**: marcar `// ===== Trilha 1 =====` e `// ===== Trilha 2 =====` no fim do `schema.prisma`.
6. **Formato do anexo**: combinar em `gestaoOsTypes.ts` (`GestaoOsAttachment`) o campo de nível de acesso. A Trilha 1 grava (tópico 1.10), a Trilha 2 respeita no acervo (tópico 2.9).

## Trilha 1 — Rede credenciada e ciclo da OS (David)

Tamanho: P pequeno, M médio, G grande. Requisitos marcados com **C** são críticos.

### 1.1 Cadastro da rede credenciada — G — req. 23 (C)
**Entregar:** tela da rede com razão social, CNPJ, endereço, contatos, responsável, especialidades e situação (ativa, suspensa, inativa, descredenciada). Cada troca de situação fica guardada. A tabela `GestaoOsProvider` já existe (sem tela e só com `isActive`); o código novo vai em arquivo próprio.
**A comissão vai:** ver o cadastro de uma empresa com especialidades, mudar a situação dela e conferir que isso afeta a disponibilidade na rede sem apagar o histórico.
**Status:** a fazer

### 1.2 Portal da credenciada — G — req. 02 (C)
**Entregar:** usuário ligado à empresa credenciada entra e vê só o portal: as OS e os pedidos de proposta dela. Atenção: ao subir, o sistema dá permissões padrão a todo usuário e só tira de empreiteiro; a credenciada precisa entrar nessa exceção.
**A comissão vai:** fazer uma operação num ambiente (ex.: gerenciadora) e ver o reflexo no ambiente de outro agente (credenciada), sem usar sistema paralelo.
**Status:** a fazer

### 1.3 Executora na OS — P — req. 24 (C)
**Entregar:** gravar a credenciada na OS (o campo `providerId` já existe e nunca é preenchido; hoje só vai o nome em texto) e recusar empresa que não esteja ativa, com mensagem clara.
**A comissão vai:** vincular uma credenciada a uma demanda e ver o executor no registro; depois tentar vincular uma empresa suspensa ou inativa e ver o bloqueio.
**Status:** a fazer

### 1.4 Autorização eletrônica — M — req. 25 (C)
**Entregar:** botão "Autorizar execução" que registra quem autorizou e quando; a autorização aparece no portal da credenciada com a OS, o objeto e o local.
**A comissão vai:** autorizar uma OS para a empresa já vinculada e conferir o ato registrado e disponível no ambiente da credenciada.
**Status:** a fazer

### 1.5 Pedido de proposta, propostas e comparação — G — req. 14 (C), 15, 17
**Entregar:** escolher credenciadas por especialidade e enviar pelo sistema, com registro de destinatários e datas e aviso para elas. Cada uma responde no portal com itens, valores e anexo. Uma tela compara por item e no total e marca a mais vantajosa (dá para reaproveitar a regra do mapa de cotação, `QuoteMapService.ts`).
**A comissão vai:** (14) ver a seleção dos destinatários, o envio e o registro; (15) abrir propostas de pelo menos 3 empresas para a mesma demanda, todas ligadas à mesma cotação; (17) comparar valores, ver a classificação e os elementos usados.
**Status:** a fazer

### 1.6 Conversa com a credenciada na OS — P — req. 26
**Entregar:** os comentários da OS aparecem no portal e a credenciada responde por lá, com anexo, data e hora.
**A comissão vai:** mandar uma mensagem sobre uma OS para a credenciada, entrar no perfil dela, ver o recebimento e responder; conferir a conversa ligada à OS.
**Status:** a fazer

### 1.7 Ciclo da OS e histórico completo — M — req. 20 (C), 22 (C)
**Entregar:** suspender com motivo, retomar e voltar etapa com motivo (hoje só existe "refazer" e "aguardando peça"). Linha do tempo com etapas feitas, atual e pendentes, e o tempo em cada uma. O histórico passa a registrar também edições (responsável, prioridade, prazo), anexos e atestes.
**A comissão vai:** (20) fazer uma OS avançar e passar por suspensão, retrocesso ou retomada, e conferir status, etapas, datas e movimentações; (22) abrir o histórico de uma OS que passou por várias etapas e ver em ordem os responsáveis, etapas e documentos.
**Status:** a fazer

### 1.8 Unidades e escopo por unidade — M — req. 03, 06 (C)
**Entregar:** tela de filiais (hoje só existe na API), ligar usuário à unidade e filtrar as OS pela unidade do usuário. Hoje `workOrderVisibilityWhere` em `gestaoOsAccess.ts` devolve vazio e quem tem acesso à Central vê tudo.
**A comissão vai:** (03) criar ou mostrar uma estrutura com níveis e incluir, alterar ou vincular algo; (06) entrar com usuários de unidades diferentes e ver que o restrito não acessa registro de fora da sua abrangência.
**Status:** a fazer

### 1.9 Ficha do imóvel — P — req. 08
**Entregar:** página do prédio com os dados, o histórico de alterações e todas as OS dele (hoje a edição sobrescreve sem histórico).
**A comissão vai:** cadastrar um imóvel com identificação e vínculo organizacional e consultar o histórico ligado a ele.
**Status:** a fazer

### 1.10 Anexos e segurança — M — req. 32, 43 (C), ajustes em 28 e 36
**Entregar:** nível de acesso por anexo; arquivos da OS deixam de abrir sem login (hoje `/uploads` é público); regra de senha mais forte. Junto: o fiscal do prédio passa a registrar fiscalização (hoje só técnico, equipe ou gestor) e anexo excluído pode ser restaurado por quem tem permissão.
**A comissão vai:** (32) usar um documento restrito com dois usuários: um acessa, o outro é impedido; (43) tentar uma ação com o perfil errado, ver o bloqueio, fazer com o perfil certo e ver o registro com o responsável.
**Status:** a fazer

## Trilha 2 — Dinheiro, orçamento e controle (Lucas)

Nos arquivos da Gestão de OS a Trilha 2 não entra: lê a OS pelo id e coloca abas na OS pelo encaixe da Fase 0.

### 2.1 Contratos e empenhos — M — req. 09 (C)
**Entregar:** empenho com valor original, valor usado e saldo, preso ao contrato, e situação do contrato (vigente, suspenso, encerrado). Hoje não existe empenho no sistema (só um texto `empenhoNumber` no espelho da NF).
**A comissão vai:** ver ou cadastrar um contrato com empenho e fazer uma operação que atualiza a vigência, os valores usados e o saldo.
**Status:** a fazer

### 2.2 Orçamento da demanda — G — req. 13
**Entregar:** orçamento novo, em tabelas, preso ao chamado, ao imóvel, ao centro de custo, ao contrato e ao empenho. Itens de serviço e material com quantidade e preço. Situações: elaboração, análise, complementação, contestação, validado, aprovado, rejeitado e cancelado, com histórico de quem, quando e motivo. Entra como aba da OS pelo encaixe. Melhor não adaptar o Orçamento atual: ele fica em arquivos JSON no S3 (`OrcamentoService.ts`) e a tela tem 27 mil linhas.
**A comissão vai:** ver um orçamento ligado a uma requisição, com serviços, materiais, quantidades e valores, consultar a composição e mudar a situação dele.
**Status:** a fazer

### 2.3 SINAPI, SBC e trava de preço — M — req. 16 (C)
**Entregar:** guardar o preço de referência de cada item, com a base e a data usadas: SINAPI pela consulta que já existe (`SinapiService.ts`), SBC importado de planilha. A aprovação fica bloqueada quando um item passa do teto, mostrando qual.
**A comissão vai:** ver um orçamento com um item dentro da referência e outro acima, e conferir que o acima bloqueia a aprovação e aparece destacado.
**Status:** a fazer

### 2.4 Validação, aprovação, alçadas e saldo — G — req. 18 (C), 07 (C), 10 (C)
**Entregar:** validação técnica e aprovação em etapas separadas, por pessoas diferentes, gravando nome, CPF, data e hora, decisão e justificativa. Faixas de valor por perfil: acima da alçada, sobe para o próximo nível. Na aprovação, conferir o saldo do empenho e bloquear com mensagem se não houver.
**A comissão vai:** (18) fazer um orçamento passar por validação e aprovação com dois usuários diferentes e ver cada manifestação identificada no histórico; (07) ver um usuário sem alçada não conseguir concluir e o competente conseguir; (10) tentar uma operação acima do saldo, ver o bloqueio com a mensagem, e depois uma com saldo suficiente passar.
**Status:** a fazer

### 2.5 Consolidação das despesas — M — req. 11
**Entregar:** tela por contrato, empenho, centro de custo e imóvel somando orçamentos aprovados e medições, mostrando os registros que formam cada total.
**A comissão vai:** ver registros financeiros de várias operações já lançadas e conferir que os totais batem com os registros individuais.
**Status:** a fazer

### 2.6 Cronograma e medição na OS — M — req. 29
**Entregar:** etapas previstas com datas e percentuais, e reprogramação com justificativa. Medição é quantidade executada vezes preço aprovado, com situação prevista, medida, aprovada, rejeitada ou pendente. Aba da OS pelo encaixe. Dá para se inspirar no cronograma e no boletim de medição que já existem no Orçamento.
**A comissão vai:** ver uma OS com cronograma e evolução, fazer ao menos uma medição e conferir a ligação entre o percentual executado e o valor; consultar o planejamento e as medições anteriores.
**Status:** a fazer

### 2.7 Auditoria — M — req. 41 (C), 42 (C)
**Entregar:** registrar também as edições, com antes e depois, em todos os modelos (com lista de exclusão em vez de lista de inclusão, assim as tabelas novas da Trilha 1 entram sozinhas). Hoje o log só guarda criação, exclusão, aprovação e rejeição, e sem os valores. Tela de consulta só leitura, com filtros por usuário, período, módulo, registro, OS, operação, unidade e transação, e exportação.
**A comissão vai:** (41) fazer operações em mais de um módulo e achar os eventos com data, hora, usuário, transação, registro e o antes e depois; (42) escolher uma operação e achá-la pela auditoria usando critérios diferentes.
**Status:** a fazer

### 2.8 Perfis de acesso — M — req. 05 (C)
**Entregar:** perfis com nome (Fiscal, Gestor do contrato, Credenciada…) e um conjunto de permissões, aplicados a vários usuários de uma vez. Hoje há só a matriz por usuário e um modelo por cargo.
**A comissão vai:** ver pelo menos dois perfis com permissões diferentes e conferir que uma ação liberada para um fica bloqueada para o outro.
**Status:** a fazer

### 2.9 Acervo e pesquisa de documentos — M — req. 31, 33
**Entregar:** tela única com todos os documentos (anexos das OS, documentos dos prédios, anexos dos orçamentos) e filtros combinados: OS, imóvel, unidade, credenciada, tipo, período e responsável. Respeita o nível de acesso do anexo combinado na Fase 0.
**A comissão vai:** (31) entrar no acervo e achar documentos de etapas e OS diferentes; (33) pesquisar com critérios diferentes, depois combinar dois ou mais, e abrir o documento direto do resultado.
**Status:** a fazer

### 2.10 Assinatura eletrônica — P — req. 35
**Entregar:** assinar um documento confirmando a senha, gravando quem, quando, a finalidade e o hash do arquivo. Se o arquivo mudar, a assinatura fica invalidada.
**A comissão vai:** assinar um documento e ver responsável, data, hora, finalidade e versão; depois alterar o documento e ver o que acontece com a assinatura anterior.
**Status:** a fazer

## Extras — quem terminar primeiro

Só arquivos novos. Se o prazo apertar, são os dois essenciais candidatos a ficar de fora.

### E1 Visualizador de projetos — M — req. 34
**Entregar:** componente que abre PDF, imagem, DWG/DXF em 2D e RVT em 3D no navegador, sem instalar nada. Para DWG e RVT o caminho realista é o Autodesk APS Viewer (pago por uso). É plugado nos anexos e no acervo na Fase 3.
**A comissão vai:** abrir um PDF, uma imagem, um DWG ou DXF e um modelo 3D na plataforma, usando zoom, deslocamento e rotação.
**Status:** a fazer

### E2 API para BI e análise preditiva — G — req. 45
**Entregar:** API só leitura com token próprio para o Power BI (OS, despesas, medições, imóveis, centros de custo, credenciadas, prazos). Previsão de demanda e custo a partir do histórico das OS, mostrando período, dados usados e margem de erro. Planilha estática não vale.
**A comissão vai:** ver os dados chegando numa ferramenta de BI pela integração e rodar uma análise preditiva na própria plataforma, com o resultado e os elementos para interpretá-lo.
**Status:** a fazer

## Fase 3 — Amarração e ensaio (os dois juntos)

Começa quando as duas trilhas estiverem no main. É o único momento em que um mexe no que é do outro.

1. **Fluxo de ponta a ponta**: o pedido de proposta usa o orçamento como referência; a proposta vencedora alimenta o orçamento; a autorização da OS só sai com orçamento aprovado e empenho com saldo; a medição aprovada entra na despesa consolidada.
2. **Demonstrativo gerencial — req. 39 (C)**: por OS, valores, materiais e serviços, etapa atual do orçamento até a autorização, responsável, prazo, pendência e o alerta no sino e por e-mail. *A comissão vai:* escolher uma demanda num demonstrativo com OS em várias situações e ver valores, etapa, responsável, prazo, pendência e o alerta.
3. **Painel operacional e financeiro — req. 40 (C)**: filtros por período, unidade, centro de custo, contrato, imóvel, credenciada e situação; clicar no número abre os registros. *A comissão vai:* aplicar filtros, ver os indicadores mudarem e abrir os registros por trás de um número.
4. **Plugar o visualizador** (E1) nos anexos da OS e no acervo.
5. **Ambiente de homologação com dados prontos**: três credenciadas, contrato com empenho, OS em várias fases, histórico para a previsão.
6. **Ensaio**: rodar o roteiro dos 45 requisitos como se fosse a comissão, com dois ou três usuários de perfis diferentes.

### Pendências para a Fase 3

Quando um tópico precisar de algo num arquivo do outro, anote aqui (cada um na sua lista, para não dar conflito).

**Anotadas pela Trilha 1:**
- (nenhuma ainda)

**Anotadas pela Trilha 2:**
- (nenhuma ainda)

## Já funcionam (só manter e ensaiar)

| Req. | O quê | Onde | A comissão vai |
|---|---|---|---|
| 01 (C) | Sistema web com nome, logo e CNPJ | login e rodapé | navegar no sistema e ver a identificação da empresa |
| 04 | Ciclo de vida do usuário | Funcionários | cadastrar, alterar, desativar e ver os dados preservados |
| 12 | Requisição de serviço | chamado da Gestão de OS | cadastrar com um anexo e seguir no fluxo |
| 19 (C) | OS com numeração sequencial | Central de Chamados | emitir duas OS e ver números distintos e sequenciais |
| 21 (C) | Anexos em todas as fases | aba Documentos da OS | anexar documento e foto, avançar a OS e reabrir os arquivos |
| 27 | Andamento da execução | aba Andamento | registrar evolução física de uma OS em execução |
| 28 (C) | Fiscalização com inconformidades | aba Fiscalização | registrar ocorrência com evidência e mostrar o tratamento |
| 30 | ART, CAT e licenças com validação | anexos da OS | anexar documento técnico e validar ou rejeitar |
| 36 | Exclusão com justificativa | anexos da OS | excluir anexo, ver justificativa obrigatória e o registro preservado |
| 37 | Consulta com filtros combinados | Central de Chamados | combinar 3 critérios, refinar, ordenar e abrir o registro |
| 38 | Relatórios com exportação | Relatórios de Chamados | gerar com filtros e exportar em XLSX |

## Fica de fora

- **44 — Quantitativos a partir do projeto** (relevante): basta 3 de 4 relevantes. Em troca, o 15 e o 33 passam a ser obrigatórios.

## Observações do edital

- O item 4.2 fala em 18 críticos, 18 essenciais, 4 relevantes e 5 complementares, mas os requisitos classificados somam 23 críticos, 17 essenciais, 4 relevantes e 1 complementar. Como crítico precisa ser 100%, o plano trata os 23 como obrigatórios. Vale pedir esclarecimento ao pregoeiro.
- Em caso de dúvida sobre um requisito, vale o texto do Anexo IV do Termo de Referência (Prova de Conceito).
