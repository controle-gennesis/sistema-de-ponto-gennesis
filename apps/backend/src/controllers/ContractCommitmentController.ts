import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { contractCommitmentService, resolveContractAccess } from '../services/ContractCommitmentService';

/** Empenhos e situação do contrato (POC 2.1, req 09). */
export class ContractCommitmentController {
  private async guard(req: AuthRequest, manage: boolean) {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const access = await resolveContractAccess(req.user.id, !!req.user.isAdmin, req.params.contractId);
    if (!access.canView) throw createError('Você não tem acesso a este contrato', 403);
    if (manage && !access.canManage) {
      throw createError('Só o gestor do contrato (ou administrador) cadastra empenhos e muda a situação', 403);
    }
    return access;
  }

  overview = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const access = await this.guard(req, false);
      const data = await contractCommitmentService.overview(req.params.contractId);
      res.json({ success: true, data: { ...data, canManage: access.canManage } });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      await this.guard(req, true);
      const data = await contractCommitmentService.create(req.params.contractId, req.user!.id, req.body ?? {});
      res.json({ success: true, data: { ...data, canManage: true } });
    } catch (error) {
      next(error);
    }
  };

  adjust = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      await this.guard(req, true);
      const data = await contractCommitmentService.adjust(
        req.params.contractId,
        req.params.commitmentId,
        req.user!.id,
        req.body ?? {}
      );
      res.json({ success: true, data: { ...data, canManage: true } });
    } catch (error) {
      next(error);
    }
  };

  changeStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      await this.guard(req, true);
      const data = await contractCommitmentService.changeStatus(req.params.contractId, req.user!.id, req.body ?? {});
      res.json({ success: true, data: { ...data, canManage: true } });
    } catch (error) {
      next(error);
    }
  };
}

export const contractCommitmentController = new ContractCommitmentController();
