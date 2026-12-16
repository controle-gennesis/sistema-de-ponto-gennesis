import { podeEditarCotacaoEmpreitaFinalizada } from '../lib/cotacaoEmpreita';
import { podeEditarOsDefinitivaOrcamento } from '../lib/orcamentoTrava';
import { relatoriosAoSalvar, removerRelatoriosVazios } from '../lib/relatoriosDoOrcamento';
import { prisma } from '../lib/prisma';
import { broadcastOrcamentoSalvo } from '../realtime/orcamentoPresence';
import { Response, NextFunction } from 'express';
import { OrcamentoService, normalizeOrcamentoVersionFields } from '../services/OrcamentoService';
import {
  OrcamentoCronogramaSubServicoService,
  type EstimarPrazosInput,
  type GerarSubServicosInput
} from '../services/OrcamentoCronogramaSubServicoService';
import { AuthRequest } from '../middleware/auth';
import {
  orcamentoTrancado,
  statusDaSessao,
  STATUS_ORCAMENTO_TRANCADO,
  userCanUnlockOrcamento,
} from '../lib/orcamentoTrava';

const orcamentoService = new OrcamentoService();
const cronogramaSubServicoService = new OrcamentoCronogramaSubServicoService();

export class OrcamentoController {
  /** Lê serviços padrão + imports do contrato (sem orçamento aberto). */
  async getServicosPadrao(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      const data = await orcamentoService.getServicosPadrao(centroCustoId);
      return res.json({ data });
    } catch (err) {
      return next(err);
    }
  }

  /** Lista metadados dos orçamentos do contrato. */
  /** Salva só serviços padrão + imports do contrato (sem precisar de orçamento aberto). */
  async saveServicosPadrao(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      const { servicos, imports } = req.body;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      await orcamentoService.saveServicosPadrao(centroCustoId, {
        servicos: servicos || [],
        imports: imports || []
      });
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  async getList(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      const index = await orcamentoService.getIndex(centroCustoId);
      return res.json({
        orcamentos: index.orcamentos,
        ultimoOrcamentoId: index.ultimoOrcamentoId ?? null
      });
    } catch (err) {
      return next(err);
    }
  }

  async getNumeracao(_req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // Todos os centros com contrato, para o número ser o mesmo para qualquer usuário.
      const contratos = await prisma.contract.findMany({ select: { costCenterId: true } });
      const ids = Array.from(new Set(contratos.map((c) => c.costCenterId).filter((id): id is string => !!id)));
      return res.json({ numeros: await orcamentoService.numeracaoGeral(ids) });
    } catch (err) {
      return next(err);
    }
  }

  async createOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      const nome = req.body?.nome as string | undefined;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      const contratoId =
        typeof req.body?.contratoId === 'string' && req.body.contratoId.trim() ? req.body.contratoId.trim() : undefined;
      const criadoPorNome = req.user
        ? (await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } }))?.name ?? ''
        : '';
      const entry = await orcamentoService.createOrcamento(centroCustoId, nome, contratoId, criadoPorNome || undefined);
      return res.status(201).json(entry);
    } catch (err) {
      return next(err);
    }
  }

  async createVersao(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      const entry = await orcamentoService.createVersao(centroCustoId, orcamentoId);
      return res.status(201).json(entry);
    } catch (err: unknown) {
      const e = err as { message?: string };
      const msg = e?.message || '';
      if (msg === 'Orçamento não encontrado') {
        return res.status(404).json({ message: msg });
      }
      if (
        msg.includes('congelada') ||
        msg.includes('trancado') ||
        msg.includes('versão atual') ||
        msg.includes('ID de orçamento inválido')
      ) {
        return res.status(400).json({ message: msg });
      }
      return next(err);
    }
  }

  async getOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      const data = await orcamentoService.getOrcamento(centroCustoId, orcamentoId);
      if (!data) {
        return res.status(404).json({ message: 'Orçamento não encontrado' });
      }
      return res.json(data);
    } catch (err) {
      return next(err);
    }
  }

  async saveOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      const { servicos, imports, sessaoOrcamento, baseRevisao, force } = req.body;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      const raw = await orcamentoService.readOrcamentoFile(centroCustoId, orcamentoId);
      if (!raw) {
        return res.status(404).json({ message: 'Orçamento não encontrado' });
      }
      const persistTasks: Promise<unknown>[] = [];
      // Histórico de imports no catálogo do contrato (sem sobrescrever a árvore do orçamento perfeito).
      const somenteCronograma = res.locals.somenteCronograma === true;
      if (imports !== undefined && !somenteCronograma) {
        persistTasks.push(
          (async () => {
            const current = await orcamentoService.getServicosPadrao(centroCustoId);
            await orcamentoService.saveServicosPadrao(centroCustoId, {
              servicos: current.servicos,
              imports: imports as unknown[]
            });
          })()
        );
      }
      // Árvore editada na montagem fica no arquivo do orçamento; não gravar em servicos-padrao.json.
      let revisao: number | undefined;
      const autorNome = req.user
        ? (
            await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } })
          )?.name ?? ''
        : '';
      if (sessaoOrcamento !== undefined || servicos !== undefined) {
        const resultado = await orcamentoService.salvarOrcamentoComRevisao(
          centroCustoId,
          orcamentoId,
          {
            ...(sessaoOrcamento !== undefined ? { sessaoOrcamento } : {}),
            ...(servicos !== undefined ? { servicos: servicos as unknown[] } : {})
          },
          {
            baseRevisao: typeof baseRevisao === 'number' ? baseRevisao : undefined,
            force: force === true,
            respeitarTrava: true,
            somenteCronograma,
            podeEditarCotacaoFinalizada: req.user
              ? await podeEditarCotacaoEmpreitaFinalizada(req.user.id, !!req.user.isAdmin, centroCustoId)
              : false,
            podeEditarOsDefinitiva: req.user
              ? await podeEditarOsDefinitivaOrcamento(req.user.id, !!req.user.isAdmin, centroCustoId)
              : false,
            autor: req.user ? { id: req.user.id, nome: autorNome } : undefined,
            // Os outros são avisados assim que o arquivo é gravado, sem esperar o resto do salvamento.
            aoGravarArquivo: (novaRevisao) => {
              if (req.user) {
                broadcastOrcamentoSalvo(centroCustoId, orcamentoId, {
                  revisao: novaRevisao,
                  userId: req.user.id,
                  userName: autorNome
                });
              }
            }
          }
        );
        if (!resultado.ok) {
          // Outra pessoa salvou antes: nada foi gravado; o cliente decide (atualizar ou sobrescrever).
          return res.status(409).json({
            code: 'ORCAMENTO_REVISAO_DESATUALIZADA',
            message: 'Este orçamento foi alterado por outra pessoa.',
            revisaoAtual: resultado.revisaoAtual,
            ultimaAlteracao: resultado.ultimaAlteracao ?? null
          });
        }
        revisao = resultado.revisao;
      }
      await Promise.all(persistTasks);
      const relatoriosCriados = await relatoriosAoSalvar(centroCustoId, orcamentoId, req.body?.sessaoOrcamento, req.user?.id);
      return res.json({
        success: true,
        ...(revisao !== undefined ? { revisao } : {}),
        ...(relatoriosCriados.length > 0 ? { relatoriosCriados } : {}),
      });
    } catch (err: unknown) {
      const e = err as { message?: string };
      if (e?.message?.includes('congelado')) {
        return res.status(400).json({ message: e.message });
      }
      return next(err);
    }
  }

  /**
   * Destranca orçamento + FD (volta para Finalizado). Só administrador ou quem tem
   * Controle → Aprovações → Destrancar orçamento e FD neste centro de custo.
   */
  async destrancarOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!req.user) return res.status(401).json({ message: 'Usuário não autenticado' });
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      const pode = await userCanUnlockOrcamento(req.user.id, req.user.isAdmin, centroCustoId);
      if (!pode) {
        return res.status(403).json({ message: 'Você não tem autorização para destrancar orçamentos deste centro de custo.' });
      }
      const raw = await orcamentoService.readOrcamentoFile(centroCustoId, orcamentoId);
      if (!raw) return res.status(404).json({ message: 'Orçamento não encontrado' });
      if (!orcamentoTrancado(statusDaSessao(raw.sessaoOrcamento))) {
        return res.status(400).json({ message: 'Este orçamento não está trancado.' });
      }
      const nome =
        (await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } }))?.name ?? '';
      await orcamentoService.updateStatusAprovacao(centroCustoId, orcamentoId, 'finalizado', undefined, {
        tipo: 'destrancamento',
        usuario: nome,
      });
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  async renameOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      const nome = req.body?.nome as string | undefined;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      if (nome === undefined || String(nome).trim() === '') {
        return res.status(400).json({ message: 'nome é obrigatório' });
      }
      await orcamentoService.renameOrcamento(centroCustoId, orcamentoId, String(nome));
      return res.json({ success: true });
    } catch (err: unknown) {
      const e = err as { message?: string };
      if (e?.message === 'Orçamento não encontrado') {
        return res.status(404).json({ message: e.message });
      }
      return next(err);
    }
  }

  async deleteOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }
      // Excluir apaga o orçamento inteiro: todas as revisões da mesma família (R01, R02...).
      let familia: { id: string; status: string }[] = [];
      let familiaDoAlvo = orcamentoId;
      try {
        const index = await orcamentoService.getIndex(centroCustoId);
        const alvo = index.orcamentos.find((o) => o.id === orcamentoId);
        if (alvo) {
          const fid = normalizeOrcamentoVersionFields(alvo).familiaId;
          familiaDoAlvo = fid || orcamentoId;
          familia = index.orcamentos
            .filter((o) => normalizeOrcamentoVersionFields(o).familiaId === fid)
            .map((o) => ({ id: o.id, status: String(o.statusAprovacao || '').toLowerCase() }));
        }
      } catch {
        /* sem índice: o serviço responde "não encontrado" */
      }
      if (!familia.length) familia = [{ id: orcamentoId, status: '' }];
      const idsFamilia = new Set(familia.map((o) => o.id));

      // FD já lançada (aguardando aprovação ou trancada) em qualquer revisão: só o administrador exclui.
      const isAdmin = !!req.user?.isAdmin;
      const fdsLancadas = await prisma.demandSheetApproval.findMany({
        where: { status: { in: ['WAITING_MANAGER', 'APPROVED'] } },
        select: { id: true, anexos: true },
      });
      const temFdLancada = fdsLancadas.some((fd) => {
        if (!Array.isArray(fd.anexos)) return false;
        return (fd.anexos as Array<Record<string, unknown>>).some(
          (a) =>
            a?.kind === 'orcamento-ref' &&
            String(a.centroCustoId || '') === centroCustoId &&
            idsFamilia.has(String(a.orcamentoId || ''))
        );
      });
      const algumaTrancada = familia.some(
        (o) => o.status === 'aguardando_aprovacao' || o.status === STATUS_ORCAMENTO_TRANCADO
      );
      if (!isAdmin && (temFdLancada || algumaTrancada)) {
        return res.status(400).json({
          message: 'Não é possível excluir o orçamento: a Ficha de Demanda já foi lançada.',
        });
      }

      // A revisão aberta por último; as outras em seguida (uma que já sumiu não impede as demais).
      await orcamentoService.deleteOrcamento(centroCustoId, orcamentoId);
      for (const o of familia) {
        if (o.id === orcamentoId) continue;
        await orcamentoService.deleteOrcamento(centroCustoId, o.id).catch(() => undefined);
      }
      await removerRelatoriosVazios(centroCustoId, familiaDoAlvo).catch((e) =>
        console.error('[Relatórios do orçamento] Falha ao remover RVI/RVF vazios:', e)
      );

      // Cancelar FDs pendentes/rejeitadas vinculadas a este orçamento
      try {
        const allFds = await prisma.demandSheetApproval.findMany({
          where: { status: { in: ['WAITING_MANAGER', 'APPROVED', 'REJECTED'] } },
          select: { id: true, anexos: true },
        });
        const idsToCancel = allFds
          .filter((fd) => {
            if (!Array.isArray(fd.anexos)) return false;
            return (fd.anexos as Array<Record<string, unknown>>).some(
              (a) =>
                a?.kind === 'orcamento-ref' &&
                String(a.centroCustoId || '') === centroCustoId &&
                idsFamilia.has(String(a.orcamentoId || ''))
            );
          })
          .map((fd) => fd.id);
        if (idsToCancel.length > 0) {
          await prisma.demandSheetApproval.updateMany({
            where: { id: { in: idsToCancel } },
            data: {
              status: 'CANCELLED',
              managerRejectionComment: 'Cancelada por exclusão de orçamento',
            },
          });
        }
      } catch {
        // Não impede a exclusão do orçamento
      }

      return res.json({ success: true });
    } catch (err: unknown) {
      const e = err as { message?: string };
      if (e?.message === 'Orçamento não encontrado') {
        return res.status(404).json({ message: e.message });
      }
      return next(err);
    }
  }

  /** @deprecated usar GET lista + GET por id */
  async get(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      const data = await orcamentoService.get(centroCustoId);
      return res.json(data || { servicos: [], composicoes: [], imports: [] });
    } catch (err) {
      return next(err);
    }
  }

  /** Compat: grava no orçamento “ativo” ou único. */
  async save(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const centroCustoId = req.params.centroCustoId;
      const { servicos, imports, sessaoOrcamento } = req.body;
      if (!centroCustoId) {
        return res.status(400).json({ message: 'centroCustoId é obrigatório' });
      }
      const existing = await orcamentoService.get(centroCustoId);
      await orcamentoService.saveLegacy(centroCustoId, {
        servicos: servicos || [],
        composicoes: [],
        imports: imports || [],
        sessaoOrcamento:
          sessaoOrcamento !== undefined ? sessaoOrcamento : existing?.sessaoOrcamento
      });
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  async getComposicoesGeral(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const data = await orcamentoService.getComposicoesGeral();
      return res.json(data || []);
    } catch (err) {
      return next(err);
    }
  }

  async saveComposicoesGeral(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { items } = req.body;
      await orcamentoService.saveComposicoesGeral(items || []);
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  /** Gera subserviços do cronograma a partir das composições (IA ou heurística). */
  async gerarSubServicosCronograma(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }

      const orcamento = await orcamentoService.getOrcamento(centroCustoId, orcamentoId);
      if (!orcamento) {
        return res.status(404).json({ message: 'Orçamento não encontrado' });
      }

      const body = req.body ?? {};
      const servicoNome = String(body.servicoNome ?? '').trim();
      if (!servicoNome) {
        return res.status(400).json({ message: 'servicoNome é obrigatório' });
      }

      const composicoesRaw = Array.isArray(body.composicoes) ? body.composicoes : [];
      const composicoes = composicoesRaw
        .map((c: unknown) => {
          if (!c || typeof c !== 'object') return null;
          const o = c as Record<string, unknown>;
          const descricao = String(o.descricao ?? '').trim();
          if (!descricao) return null;
          return {
            chave: typeof o.chave === 'string' ? o.chave : undefined,
            codigo: String(o.codigo ?? '').trim(),
            descricao,
            subtitulo: String(o.subtitulo ?? o.subtituloNome ?? '').trim(),
            unidade: typeof o.unidade === 'string' ? o.unidade : undefined,
            quantidade:
              typeof o.quantidade === 'number' && Number.isFinite(o.quantidade)
                ? o.quantidade
                : undefined
          };
        })
        .filter(Boolean) as GerarSubServicosInput['composicoes'];

      const input: GerarSubServicosInput = {
        servicoNome,
        subtituloNome:
          typeof body.subtituloNome === 'string' ? body.subtituloNome.trim() : undefined,
        dataInicioObra:
          typeof body.dataInicioObra === 'string' ? body.dataInicioObra : undefined,
        dataFimObra: typeof body.dataFimObra === 'string' ? body.dataFimObra : undefined,
        composicoes
      };

      const result = await cronogramaSubServicoService.gerarSubServicos(input);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }

  /** Estima duração em dias de cada etapa do cronograma (IA ou heurística). */
  async estimarPrazosCronograma(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { centroCustoId, orcamentoId } = req.params;
      if (!centroCustoId || !orcamentoId) {
        return res.status(400).json({ message: 'centroCustoId e orcamentoId são obrigatórios' });
      }

      const orcamento = await orcamentoService.getOrcamento(centroCustoId, orcamentoId);
      if (!orcamento) {
        return res.status(404).json({ message: 'Orçamento não encontrado' });
      }

      const body = req.body ?? {};
      const dataInicioObra =
        typeof body.dataInicioObra === 'string' ? body.dataInicioObra.trim() : '';
      const dataFimObra = typeof body.dataFimObra === 'string' ? body.dataFimObra.trim() : '';
      if (!dataInicioObra || !dataFimObra) {
        return res.status(400).json({ message: 'dataInicioObra e dataFimObra são obrigatórios' });
      }

      const etapasRaw = Array.isArray(body.etapas) ? body.etapas : [];
      const etapas = etapasRaw
        .map((e: unknown) => {
          if (!e || typeof e !== 'object') return null;
          const o = e as Record<string, unknown>;
          const etapaKey = String(o.etapaKey ?? '').trim();
          const servicoNome = String(o.servicoNome ?? '').trim();
          const etapaNome = String(o.etapaNome ?? '').trim();
          if (!etapaKey || !servicoNome || !etapaNome) return null;

          const composicoesRaw = Array.isArray(o.composicoes) ? o.composicoes : [];
          const composicoes = composicoesRaw
            .map((c: unknown) => {
              if (!c || typeof c !== 'object') return null;
              const co = c as Record<string, unknown>;
              const descricao = String(co.descricao ?? '').trim();
              if (!descricao) return null;
              return {
                chave: typeof co.chave === 'string' ? co.chave : undefined,
                codigo: String(co.codigo ?? '').trim(),
                descricao,
                subtitulo: String(co.subtitulo ?? co.subtituloNome ?? '').trim(),
                unidade: typeof co.unidade === 'string' ? co.unidade : undefined,
                quantidade:
                  typeof co.quantidade === 'number' && Number.isFinite(co.quantidade)
                    ? co.quantidade
                    : undefined
              };
            })
            .filter(Boolean) as EstimarPrazosInput['etapas'][number]['composicoes'];

          return {
            etapaKey,
            servicoNome,
            etapaNome,
            valorTotal:
              typeof o.valorTotal === 'number' && Number.isFinite(o.valorTotal)
                ? o.valorTotal
                : undefined,
            composicoes
          };
        })
        .filter(Boolean) as EstimarPrazosInput['etapas'];

      if (etapas.length === 0) {
        return res.status(400).json({ message: 'Informe ao menos uma etapa' });
      }

      const input: EstimarPrazosInput = {
        dataInicioObra,
        dataFimObra,
        etapas
      };

      const result = await cronogramaSubServicoService.estimarPrazosEtapas(input);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
}
