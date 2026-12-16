import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import {
  assertLiberadoContractAccess,
  getLiberadoContractAccessForUser,
} from '../lib/contractAccess';
import {
  RelatorioFotograficoService,
  RelatorioFotograficoData,
  RelatorioCamposData,
} from '../services/RelatorioFotograficoService';
import { OrcamentoService } from '../services/OrcamentoService';

const service = new RelatorioFotograficoService();
const orcamentos = new OrcamentoService();

export class RelatorioFotograficoController {
  /** Lista global: relatórios de todos os contratos Liberado para o usuário (admin: todos). */
  async getAll(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Não autenticado.' });
      const access = await getLiberadoContractAccessForUser(req.user.id, req.user.isAdmin);
      if (access.filter === 'none') return res.json({ success: true, data: [] });

      // O ID fica gravado em cada relatório; os antigos são numerados uma vez, pela ordem de criação.
      await service.garantirNumeracao();
      // Todos os contratos; só os liberados são devolvidos.
      const contracts = await prisma.contract.findMany({
        orderBy: { name: 'asc' },
        select: { id: true, name: true, number: true, costCenterId: true },
      });
      const liberados = access.filter === 'ids' ? new Set(access.ids) : null;
      const lists = await Promise.all(
        contracts.map(async (c) => {
          try {
            const liberado = !liberados || liberados.has(c.id);
            const idx = liberado ? await service.getIndexComResumo(c.id) : await service.getIndex(c.id);
            if (!liberado) return [];
            // Relatórios nascidos de um orçamento mostram o nome dele (lido na hora, acompanha renomeações).
            const doOrcamento = new Map<string, { nome: string; os: string; pasta: string; unidade: string; local: string }>();
            if (c.costCenterId && idx.relatorios.some((r) => r.orcamentoFamiliaId)) {
              const lista = (await orcamentos.getIndex(c.costCenterId)).orcamentos;
              for (const o of lista) {
                doOrcamento.set(o.familiaId || o.id, {
                  nome: (o.nome || '').trim(),
                  os: (o.osCodigo || '').trim(),
                  pasta: (o.numeroPasta || '').trim(),
                  unidade: (o.unidade || '').trim(),
                  local: (o.localObra || '').trim(),
                });
              }
            }
            return idx.relatorios.map((r) => ({
              ...r,
              orcamentoNome: r.orcamentoFamiliaId ? doOrcamento.get(r.orcamentoFamiliaId)?.nome : undefined,
              orcamentoOs: r.orcamentoFamiliaId ? doOrcamento.get(r.orcamentoFamiliaId)?.os : undefined,
              orcamentoPasta: r.orcamentoFamiliaId ? doOrcamento.get(r.orcamentoFamiliaId)?.pasta : undefined,
              orcamentoLocal: r.orcamentoFamiliaId ? doOrcamento.get(r.orcamentoFamiliaId)?.local : undefined,
              orcamentoUnidade: r.orcamentoFamiliaId ? doOrcamento.get(r.orcamentoFamiliaId)?.unidade : undefined,
              contractId: c.id,
              contractName: c.name,
              contractNumber: c.number,
            }));
          } catch {
            return [];
          }
        })
      );
      const data = lists
        .flat()
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      return res.json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  }

  async getList(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const idx = await service.getIndex(contractId);
      res.json({ success: true, data: idx.relatorios });
    } catch (err) {
      next(err);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const { titulo, campos } = req.body as {
        titulo?: string;
        campos?: Partial<RelatorioCamposData>;
      };
      if (!titulo?.trim()) {
        return res.status(400).json({ success: false, message: 'Título é obrigatório.' });
      }
      const entry = await service.createRelatorio(contractId, titulo.trim(), campos);
      return res.status(201).json({ success: true, data: entry });
    } catch (err) {
      return next(err);
    }
  }

  async get(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, relatorioId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const data = await service.getRelatorio(contractId, relatorioId);
      if (!data) {
        return res.status(404).json({ success: false, message: 'Relatório não encontrado.' });
      }
      return res.json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  }

  async save(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, relatorioId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const { data, titulo } = req.body as { data: RelatorioFotograficoData; titulo?: string };
      if (!data) {
        return res.status(400).json({ success: false, message: 'Dados do relatório são obrigatórios.' });
      }
      await service.saveRelatorio(contractId, relatorioId, data, titulo);
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  async rename(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, relatorioId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const { titulo } = req.body as { titulo?: string };
      if (!titulo?.trim()) {
        return res.status(400).json({ success: false, message: 'Título é obrigatório.' });
      }
      await service.renameRelatorio(contractId, relatorioId, titulo.trim());
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  /** Marca o relatório como finalizado ou reabre (body: { finalizado: boolean }). */
  async finalizar(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, relatorioId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      const finalizado = Boolean((req.body as { finalizado?: boolean })?.finalizado);
      const usuario = req.user
        ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } })
        : null;
      const ok = await service.setFinalizado(contractId, relatorioId, finalizado, usuario?.name?.trim() || undefined);
      if (!ok) return res.status(404).json({ success: false, message: 'Relatório não encontrado.' });
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, relatorioId } = req.params;
      await assertLiberadoContractAccess(req, contractId);
      await service.deleteRelatorio(contractId, relatorioId);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }
}
