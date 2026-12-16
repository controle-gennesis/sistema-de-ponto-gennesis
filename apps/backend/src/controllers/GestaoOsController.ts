import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { gestaoOsService } from '../services/GestaoOsService';
import { isScheduleManager } from '../lib/gestaoOsSchedule';
import {
  isGestaoOsManager,
  GestaoOsAccessContext,
  assertCanViewAllWorkOrders,
  assertCanViewWorkOrder,
  resolveGestaoOsAccess,
  resolveGestaoOsAccessAllowPersonal
} from '../lib/gestaoOsAccess';

function withAttachmentRights<T extends { attachments: unknown; deletedAttachments: unknown }>(
  data: T,
  access: GestaoOsAccessContext
) {
  const manager = isGestaoOsManager(access);
  const extra = data as unknown as { assigneeId?: string | null; teamUserIds?: unknown };
  const canAddProgress =
    manager ||
    extra.assigneeId === access.userId ||
    (Array.isArray(extra.teamUserIds) && extra.teamUserIds.map(String).includes(access.userId));
  const list = (value: unknown) => (Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []);
  return {
    ...data,
    canAddProgress,
    canInspect: canAddProgress,
    canSuspend: canAddProgress,
    canRevertStep: manager,
    canSetProvider: manager,
    canEditSchedule: isScheduleManager(access),
    canMeasure: canAddProgress,
    canDecideMeasurement: isScheduleManager(access),
    viewerId: access.userId,
    viewerIsAdmin: access.isAdmin,
    attachments: list(data.attachments).map((file) => ({
      ...file,
      canRemove: manager || file.uploadedById === access.userId,
      canReview:
        manager &&
        Boolean(file.docType) &&
        (file.uploadedById !== access.userId || access.isAdmin)
    })),
    // Arquivo excluído continua guardado; só o gestor consegue abrir.
    deletedAttachments: list(data.deletedAttachments).map((file) =>
      manager ? file : { ...file, url: '' }
    )
  };
}

export class GestaoOsController {
  async myAccess(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      res.json({
        success: true,
        data: {
          isAdmin: access.isAdmin,
          canAnalisar: access.canAnalisar,
          canExecutar: access.canExecutar,
          canEncerrar: access.canEncerrar,
          canCadastros: access.canCadastros,
          canMeusChamados: access.canMeusChamados,
          canViewAll: access.canViewAll,
          // legado UI — single tenant
          memberships: [],
          activeCompanyId: null,
          profile: null
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async summary(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      assertCanViewAllWorkOrders(access);
      const data = await gestaoOsService.summary(access);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async locationTree(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const tree = await gestaoOsService.getLocationTree(null);
      const scope = access.isAdmin ? null : access.scopeBuildingIds;
      const data = scope ? (tree as Array<{ id: string }>).filter((b) => scope.includes(b.id)) : tree;
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async technicians(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.listTechnicians(null);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async filterOptions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.filterOptions(access.canViewAll);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const priority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const buildingId = typeof req.query.buildingId === 'string' ? req.query.buildingId : undefined;
      const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : undefined;
      const origin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const assigneeIdFilter =
        typeof req.query.assigneeId === 'string' ? req.query.assigneeId : undefined;
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const mine = req.query.mine === '1' || req.query.mine === 'true';
      const assignedToMe = req.query.assignedToMe === '1' || req.query.assignedToMe === 'true';
      const involved = req.query.involved === '1' || req.query.involved === 'true';
      const unitPortal = req.query.unitPortal === '1' || req.query.unitPortal === 'true';
      const overdue = req.query.overdue === '1' || req.query.overdue === 'true';
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
      const sectorId = typeof req.query.sectorId === 'string' ? req.query.sectorId : undefined;
      const costCenterId =
        typeof req.query.costCenterId === 'string' ? req.query.costCenterId : undefined;
      const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined;
      const sortDir = typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined;
      const page = Number(req.query.page) > 0 ? Math.floor(Number(req.query.page)) : undefined;

      const access =
        mine || assignedToMe || involved || unitPortal
          ? await resolveGestaoOsAccessAllowPersonal({
              userId: req.user.id,
              isAdmin: !!req.user.isAdmin
            })
          : await resolveGestaoOsAccess({
              userId: req.user.id,
              isAdmin: !!req.user.isAdmin
            });

      // Sem visão geral: só o que a pessoa abriu, recebeu ou a unidade que gerencia.
      if (!access.canViewAll && !mine && !assignedToMe && !involved && !unitPortal) {
        throw createError(
          'Sem permissão para listar todos os chamados. Use Meus Chamados (mine=1).',
          403
        );
      }

      const result = await gestaoOsService.list(
        {
          sortBy,
          sortDir,
          page,
          search,
          status,
          priority,
          buildingId,
          teamId,
          origin,
          category,
          dateFrom,
          dateTo,
          limit,
          overdue,
          userId,
          sectorId,
          costCenterId,
          unitPortal,
          requesterId: mine && !involved && !unitPortal ? req.user.id : undefined,
          assigneeId:
            assignedToMe && !involved && !unitPortal ? req.user.id : assigneeIdFilter,
          involvedUserId: involved && !unitPortal ? req.user.id : undefined
        },
        access
      );
      res.json({
        success: true,
        data: result.rows,
        ...(page ? { pagination: { page, total: result.total } } : {})
      });
    } catch (error) {
      next(error);
    }
  }

  async getById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.getById(req.params.id, access);
      try {
        assertCanViewWorkOrder(access, {
          requesterId: data.requesterId,
          assigneeId: data.assigneeId,
          teamUserIds: (data as { teamUserIds?: unknown }).teamUserIds
        });
      } catch (err) {
        const { loadUnitBuildingIds } = await import('../lib/gestaoOsEdital');
        const unitIds = await loadUnitBuildingIds(access.userId);
        if (!data.buildingId || !unitIds.includes(data.buildingId)) throw err;
      }
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const body = req.body ?? {};
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      if (!access.canMeusChamados) {
        throw createError('Sem permissão para abrir chamados', 403);
      }
      const data = await gestaoOsService.create(
        {
          requesterId: req.user.id,
          category: body.category,
          description: body.description,
          priority: body.priority,
          buildingId: body.buildingId,
          sectorId: body.sectorId,
          placeId: body.placeId,
          assetId: body.assetId,
          attachments: body.attachments,
          companyId: null,
          dueAt: body.dueAt,
          maintenanceType: body.maintenanceType,
          relatedWorkOrderId: body.relatedWorkOrderId,
          autoAssign: body.autoAssign === true,
          origin: body.origin,
          sacKind: body.sacKind,
          teamUserIds: body.teamUserIds,
          teamId: body.teamId
        },
        access
      );
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const body = req.body ?? {};
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.update(
        req.params.id,
        req.user.id,
        {
          priority: body.priority,
          maintenanceType: body.maintenanceType,
          assigneeId: body.assigneeId,
          providerName: body.providerName,
          providerId: body.providerId,
          category: body.category,
          description: body.description,
          attachments: body.attachments,
          completionNote: body.completionNote,
          dueAt: body.dueAt,
          checklistResponses: body.checklistResponses,
          safetyChecklistResponses: body.safetyChecklistResponses,
          safetyPhotoUrl: body.safetyPhotoUrl,
          signatureRequesterUrl: body.signatureRequesterUrl,
          signatureTechnicianUrl: body.signatureTechnicianUrl,
          parts: body.parts,
          relatedWorkOrderId: body.relatedWorkOrderId,
          startPhotoUrl: body.startPhotoUrl,
          endPhotoUrl: body.endPhotoUrl,
          autoAssign: body.autoAssign === true,
          teamUserIds: body.teamUserIds,
          teamId: body.teamId
        },
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async transition(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const body = req.body ?? {};
      // Técnico atribuído pode executar sem módulo completo (acesso pessoal)
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.transitionStatus(
        req.params.id,
        req.user.id,
        {
          status: body.status,
          note: body.note,
          cancelReason: body.cancelReason,
          priority: body.priority,
          maintenanceType: body.maintenanceType,
          assigneeId: body.assigneeId,
          providerName: body.providerName,
          completionNote: body.completionNote,
          rating: body.rating,
          ratingComment: body.ratingComment,
          attachments: body.attachments,
          checklistResponses: body.checklistResponses,
          signatureRequesterUrl: body.signatureRequesterUrl,
          signatureTechnicianUrl: body.signatureTechnicianUrl,
          dueAt: body.dueAt,
          safetyChecklistResponses: body.safetyChecklistResponses,
          safetyPhotoUrl: body.safetyPhotoUrl,
          parts: body.parts,
          startPhotoUrl: body.startPhotoUrl,
          endPhotoUrl: body.endPhotoUrl,
          autoAssign: body.autoAssign === true,
          relatedWorkOrderId: body.relatedWorkOrderId,
          teamUserIds: body.teamUserIds,
          fiscalRating: body.fiscalRating,
          fiscalRatingComment: body.fiscalRatingComment,
          closeQrToken: body.closeQrToken
        },
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async listComments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.listComments(req.params.id, access);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getTimeline(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.getTimeline(req.params.id, access);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async addAttachments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.addAttachments(
        req.params.id,
        req.user.id,
        req.body?.attachments,
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async addProgress(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.addProgress(
        req.params.id,
        req.user.id,
        req.body ?? {},
        access
      );
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  private async scheduleAction(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
    run: (
      id: string,
      userId: string,
      body: Record<string, unknown>,
      access: GestaoOsAccessContext
    ) => ReturnType<typeof gestaoOsService.getById>
  ) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await run(req.params.id, req.user.id, req.body ?? {}, access);
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async getCommitment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
      res.json({ success: true, data: await gestaoOsService.getCommitmentInfo(req.params.id, access) });
    } catch (error) {
      next(error);
    }
  }

  async setCommitment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
      res.json({
        success: true,
        data: await gestaoOsService.setCommitment(req.params.id, req.user.id, req.body ?? {}, access)
      });
    } catch (error) {
      next(error);
    }
  }

  saveSchedule(req: AuthRequest, res: Response, next: NextFunction) {
    return this.scheduleAction(req, res, next, (id, uid, body, access) =>
      gestaoOsService.saveSchedule(id, uid, body, access)
    );
  }

  setScheduleBaseline(req: AuthRequest, res: Response, next: NextFunction) {
    return this.scheduleAction(req, res, next, (id, uid, _body, access) =>
      gestaoOsService.setScheduleBaseline(id, uid, access)
    );
  }

  addStageProgress(req: AuthRequest, res: Response, next: NextFunction) {
    return this.scheduleAction(req, res, next, (id, uid, body, access) =>
      gestaoOsService.addStageProgress(id, uid, body, access)
    );
  }

  createMeasurement(req: AuthRequest, res: Response, next: NextFunction) {
    return this.scheduleAction(req, res, next, (id, uid, body, access) =>
      gestaoOsService.createMeasurement(id, uid, body, access)
    );
  }

  decideMeasurement(req: AuthRequest, res: Response, next: NextFunction) {
    return this.scheduleAction(req, res, next, (id, uid, body, access) =>
      gestaoOsService.decideMeasurement(id, uid, body, access)
    );
  }

  async suspend(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.suspend(req.params.id, req.user.id, req.body ?? {}, access);
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async resume(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.resume(req.params.id, req.user.id, access);
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async revertStep(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.revertStep(req.params.id, req.user.id, req.body ?? {}, access);
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async addInspection(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.addInspection(
        req.params.id,
        req.user.id,
        req.body ?? {},
        access
      );
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async addInspectionAction(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.addInspectionAction(
        req.params.id,
        req.user.id,
        req.body ?? {},
        access
      );
      res.json({ success: true, data: withAttachmentRights(data, access) });
    } catch (error) {
      next(error);
    }
  }

  async reviewAttachment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.reviewAttachment(
        req.params.id,
        req.user.id,
        req.body ?? {},
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async removeAttachment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccessAllowPersonal({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const data = await gestaoOsService.removeAttachment(
        req.params.id,
        req.user.id,
        req.body ?? {},
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createComment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      const data = await gestaoOsService.createComment(req.params.id, req.user.id, content, access, {
        internal: req.body?.internal === true
      });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteComment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      await gestaoOsService.deleteComment(
        req.params.commentId,
        req.user.id,
        !!req.user.isAdmin
      );
      res.json({ success: true, message: 'Comentário excluído' });
    } catch (error) {
      next(error);
    }
  }

  async atteste(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      const body = req.body ?? {};
      const data = await gestaoOsService.atteste(
        req.params.id,
        req.user.id,
        {
          fiscalRating: body.fiscalRating,
          fiscalRatingComment: body.fiscalRatingComment
        },
        access
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}

export const gestaoOsController = new GestaoOsController();
