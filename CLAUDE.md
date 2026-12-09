# Gennesis Conecta

Monorepo:
- `apps/backend`: Express + Prisma (PostgreSQL). Schema em `apps/backend/prisma/schema.prisma`.
- `apps/frontend`: Next.js; as telas ficam em `src/app/ponto/*`.
- `apps/mobile`: React Native (Expo).
- `packages/permission-modules`: registro dos módulos usados nas permissões.

## Banco de dados

- Migrações são escritas à mão, com SQL que pode rodar duas vezes (`IF NOT EXISTS`). Toda coluna ou tabela nova também entra num arquivo de "ensure" (`apps/backend/src/lib/ensure*Schema.ts`), que roda quando o backend sobe.
- Depois de puxar migrações novas, em `apps/backend`: `npx prisma migrate deploy` e `npx prisma generate`. No Windows, se o generate der `EPERM`, é o backend rodando que segura o motor do Prisma: pare o backend e rode de novo.
- O `.env` local aponta para o banco local. Não rode migração contra produção.

## Commits

Mensagens em português, no formato `Área: o que mudou` (ex.: `Gestão de OS: aba Andamento para registrar a evolução da execução`).

## POC da licitação SRA/RN (em andamento)

O plano está em `docs/poc/PLANO.md`. Quando a tarefa for um tópico da POC (ex.: "tópico 1.3", "faz o 2.4 da POC" ou `/poc 1.3`), leia o plano antes e siga as regras dele:

- O trabalho está dividido em duas trilhas. A Trilha 1 é do David (git `David`) e a Trilha 2 do Lucas (git `lucassouzs`). Confira com `git config user.name` e não pegue tópico da outra trilha sem o usuário confirmar.
- Cada arquivo tem um dono (seção "Dono de cada arquivo"). Não edite arquivo da outra trilha nem os arquivos comuns: anote o que faltou em "Pendências para a Fase 3", na lista da sua trilha.
- Funcionalidade nova vai em arquivo novo. Modelos novos vão no fim do `schema.prisma`, no bloco da trilha. Para apontar para um modelo de outro dono, guarde só o id com índice, sem `@relation`.
- Migração só das tabelas da sua trilha, com `t1_` ou `t2_` no nome da pasta.
- Toda rota nova é protegida com `requireModuleAccess`.
- Um tópico por branch (`poc/<tópico>-<nome>`). O tópico só está pronto quando o roteiro "A comissão vai" do plano funciona no navegador.
- Não execute a Fase 0 nem a Fase 3 sem o usuário pedir explicitamente.
