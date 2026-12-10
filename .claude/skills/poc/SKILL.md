---
name: poc
description: Faz um tópico do plano da POC da licitação SRA/RN (ex.: /poc 1.3 ou /poc 2.4) seguindo docs/poc/PLANO.md. Confere se o tópico é da trilha de quem pediu, cria a branch, mexe só nos arquivos da trilha, testa pelo roteiro da comissão e só faz commit depois de mostrar o resultado. Use quando pedirem um tópico da POC, mesmo sem a barra.
argument-hint: <tópico, ex.: 1.3>
---

# Tópico da POC

Tópico pedido: $ARGUMENTS

Se nenhum tópico foi informado, pergunte qual é (ex.: 1.3) e mostre a lista de tópicos do plano com o status de cada um.

## 1. Entender o tópico

1. Leia `docs/poc/PLANO.md` inteiro: as regras, a seção "Dono de cada arquivo" e o tópico pedido.
2. Do tópico, guarde: requisitos, tamanho, o que entregar e o roteiro "A comissão vai". Esse roteiro é o critério de pronto.
3. Se o tópico já estiver como feito no plano, avise e pergunte o que a pessoa quer.
4. Se o tópico for "fase0", "fase 0", "fase3" ou "fase 3", não comece: as fases só são feitas quando os dois combinam. Pergunte se os dois já combinaram antes de seguir.

## 2. Conferir a trilha

1. Rode `git config user.name` e compare com a tabela "Quem faz o quê" do plano.
2. Se o tópico for da outra trilha, pare e avise quem é o dono. Só siga se o usuário confirmar que os dois combinaram a troca.
3. Extras (E1, E2) podem ser pegos por qualquer um, mas o status no plano só aparece para o outro depois do merge: pergunte se os dois já combinaram quem pega.

## 3. Preparar

1. `git status` precisa estar limpo. Se não estiver, mostre o que há e pergunte antes de mexer.
2. `git checkout main` e `git pull`.
3. Em `apps/backend`: `npx prisma migrate deploy` e `npx prisma generate`. Se o generate der `EPERM`, é o backend rodando; avise o usuário em vez de matar processo.
4. Crie a branch `poc/<tópico>-<nome-curto>` (ex.: `poc/1.3-executora-na-os`).
5. Marque o tópico como `em andamento` no plano, mexendo só na linha **Status** dele.

## 4. Planejar e confirmar

Antes de escrever código, mostre ao usuário em poucas linhas:
- o que vai ser feito, ligado a cada passo do roteiro "A comissão vai";
- os arquivos que vai criar e os que vai alterar, todos da trilha do usuário;
- tabelas e colunas novas, se houver.

Se algum passo exigir mexer num arquivo da outra trilha ou num arquivo comum (`apps/backend/src/index.ts`, `Sidebar.tsx`, `ensureProductionSchema.ts`), não mexa: diga isso no plano e proponha a saída (arquivo novo, ou anotar em "Pendências para a Fase 3"). Se a Fase 0 ainda não foi feita e o tópico depende dos encaixes dela (rota registrada, item de menu, permissão, aba na OS), explique o que fica pendente e pergunte como seguir.

Espere o OK do usuário antes de implementar.

## 5. Implementar

Siga as regras do plano:
- funcionalidade nova em arquivo novo;
- modelos novos no fim do `schema.prisma`, no bloco da trilha; para apontar para modelo de outro dono, só o id com `@@index`, sem `@relation`;
- migração só das tabelas da trilha, SQL com `IF NOT EXISTS`, pasta com `t1_` ou `t2_` no nome, e a mesma mudança no arquivo de "ensure" da trilha;
- toda rota nova protegida com `requireModuleAccess`;
- textos da tela em português, no estilo das telas que já existem.

## 6. Testar

1. Tipos: em `apps/frontend`, `npm run type-check`; em `apps/backend`, `npx tsc --noEmit`. O projeto pode já ter erros antigos: compare com o `main` e só se preocupe com erros novos.
2. Aplique a migração no banco local (`npx prisma migrate deploy`) e rode `npx prisma generate`.
3. Rode o roteiro "A comissão vai" no navegador (preview `gennesis-dev`), passo a passo, como se fosse a comissão. Quando o roteiro pedir dois perfis ou dois usuários, teste com os dois, incluindo o bloqueio de quem não pode.
4. Se algum passo do roteiro não funcionar, o tópico não está pronto.

## 7. Fechar

1. Mostre ao usuário o que foi feito, o resultado de cada passo do roteiro (com print quando for visual) e o que ficou para a Fase 3.
2. Atualize no plano só a linha **Status** do tópico (`pronto`, ou `parcial: <o que falta>`) e, se houver, a lista de pendências da sua trilha.
3. Pergunte antes de fazer commit. Mensagem no padrão do projeto: `POC <tópico>: <o que mudou>` (ex.: `POC 1.3: executora na OS com bloqueio de empresa inativa`).
4. Push e PR só se o usuário pedir. No PR, liste os requisitos cobertos e o roteiro testado.
