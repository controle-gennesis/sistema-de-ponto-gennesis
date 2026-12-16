import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, requireAdministrator } from '../middleware/auth';
import { AuthRequest } from '../middleware/auth';
import { PurchaseOrderService } from '../services/PurchaseOrderService';
import { createError } from '../middleware/errorHandler';
import { fasesFluigDasOcs, type FluigOcFase } from '../lib/fluigOcFase';

/** OC enviada ao TOTVS ganha a etapa atual no Fluig (G3/G4), lida do espelho — só leitura. */
async function comFaseFluig<T>(orders: T[]): Promise<Array<T & { fluigFase: FluigOcFase | null }>> {
  const idDe = (o: T) => {
    const id = (o as { totvsIdMov?: unknown }).totvsIdMov;
    return typeof id === 'number' && id > 0 ? id : null;
  };
  const fases = await fasesFluigDasOcs(orders.map(idDe)).catch((err) => {
    console.error('[PurchaseOrders] fase Fluig das OCs', err);
    return new Map<number, FluigOcFase>();
  });
  return orders.map((o) => {
    const id = idDe(o);
    return { ...o, fluigFase: id != null ? fases.get(id) ?? null : null };
  });
}
import { savePersistentUpload } from '../lib/persistentUpload';
import { fixMulterOriginalName } from '../lib/fixUploadFileName';
import {
  assertOcFlowStatusChange,
  assertUserHasOcModule,
  getOcGestorApproverListScopeCostCenterIds,
  OC_APPROVE_COMPRAS_MODULE_KEY,
  OC_TAB_ATTACH_BOLETO_KEY,
  OC_TAB_ATTACH_NF_KEY,
  OC_TAB_PAYMENT_KEY,
  OC_TAB_PROOF_CORRECTION_KEY,
} from '../lib/ocApprovalAccess';
import {
  applyUnbCostCenterScopeToIdFilter,
  assertCostCenterAllowedForOcRmUser,
  getUserOcRmListCostCenterScope,
} from '../lib/unbCostCenterScope';

const router = Router();
const service = new PurchaseOrderService();

const boletoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const ok =
      file.mimetype === 'application/pdf' ||
      file.mimetype.startsWith('image/') ||
      /\.(pdf|png|jpg|jpeg|webp)$/i.test(name);
    if (ok) cb(null, true);
    else cb(new Error('Envie PDF ou imagem (PNG, JPG, WEBP)'));
  }
});

router.use(authenticate);

router.get('/totvs-link', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    // Sempre o usuário autenticado — nunca aceita userId de outro na query/body.
    const { userTotvsCredentialService } = await import('../services/UserTotvsCredentialService');
    const data = await userTotvsCredentialService.getStatus(req.user.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.put('/totvs-link', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const totvsUser = typeof req.body?.totvsUser === 'string' ? req.body.totvsUser : '';
    const totvsPassword = typeof req.body?.totvsPassword === 'string' ? req.body.totvsPassword : '';
    const { userTotvsCredentialService } = await import('../services/UserTotvsCredentialService');
    // Grava só no userId da sessão; ignora qualquer targetUserId enviado no body.
    const data = await userTotvsCredentialService.link(req.user.id, totvsUser, totvsPassword);
    res.json({ success: true, data, message: 'Usuário TOTVS vinculado' });
  } catch (error) {
    next(error);
  }
});

router.delete('/totvs-link', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const { userTotvsCredentialService } = await import('../services/UserTotvsCredentialService');
    const data = await userTotvsCredentialService.unlink(req.user.id);
    res.json({ success: true, data, message: 'Vínculo TOTVS removido' });
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const {
      status,
      supplierId,
      materialRequestId,
      costCenterId,
      serviceOrderId,
      serviceOrderText,
      page,
      limit,
      orderDateFrom,
      orderDateTo,
      q,
      includeItems,
      summary
    } = req.query;
    const wantItems =
      summary === '1' ||
      summary === 'true' ||
      includeItems === '0' ||
      includeItems === 'false'
        ? false
        : true;

    const gestorScope = await getOcGestorApproverListScopeCostCenterIds(
      req.user.id,
      !!req.user.isAdmin,
    );
    const { scopeCostCenterIds, expandUnbLabels } = await getUserOcRmListCostCenterScope(
      req.user.id,
      !!req.user.isAdmin,
      gestorScope,
      // Mapa de Cotação: as OCs dos contratos em que a pessoa é Comprador entram na conta de itens já comprados.
      { paraMapaCotacao: String(req.query.paraMapaCotacao ?? '') === '1' },
    );

    const scoped = applyUnbCostCenterScopeToIdFilter(
      scopeCostCenterIds,
      typeof costCenterId === 'string' ? costCenterId : undefined,
    );
    if (scoped.denyAll) {
      res.json({
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
      return;
    }

    const result = await service.list({
      status: status as string,
      supplierId: supplierId as string,
      materialRequestId: materialRequestId as string,
      costCenterId: scoped.costCenterId,
      costCenterIds: scoped.costCenterIds,
      alsoMatchUnbLabeledCostCenters: expandUnbLabels,
      serviceOrderId: typeof serviceOrderId === 'string' ? serviceOrderId : undefined,
      serviceOrderText: typeof serviceOrderText === 'string' ? serviceOrderText : undefined,
      orderDateFrom: typeof orderDateFrom === 'string' ? orderDateFrom : undefined,
      orderDateTo: typeof orderDateTo === 'string' ? orderDateTo : undefined,
      q: typeof q === 'string' ? q : undefined,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 20,
      includeItems: wantItems
    });
    const ordersComFase = await comFaseFluig(result.orders as unknown[]);
    res.json({ success: true, data: ordersComFase, pagination: result.pagination });
  } catch (error) {
    next(error);
  }
});

router.get('/export-finalized-csv', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const { supplierId, costCenterId, orderDateFrom, orderDateTo, q } = req.query;
    const gestorScope = await getOcGestorApproverListScopeCostCenterIds(
      req.user.id,
      !!req.user.isAdmin,
    );
    const { scopeCostCenterIds, expandUnbLabels } = await getUserOcRmListCostCenterScope(
      req.user.id,
      !!req.user.isAdmin,
      gestorScope,
    );
    const scoped = applyUnbCostCenterScopeToIdFilter(
      scopeCostCenterIds,
      typeof costCenterId === 'string' ? costCenterId : undefined,
    );
    if (scoped.denyAll) {
      const name = `ocs-finalizadas-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.send('');
      return;
    }
    const csv = await service.exportFinalizedOrdersCsv({
      supplierId: typeof supplierId === 'string' ? supplierId : undefined,
      costCenterId: scoped.costCenterId,
      costCenterIds: scoped.costCenterIds,
      alsoMatchUnbLabeledCostCenters: expandUnbLabels,
      orderDateFrom: typeof orderDateFrom === 'string' ? orderDateFrom : undefined,
      orderDateTo: typeof orderDateTo === 'string' ? orderDateTo : undefined,
      q: typeof q === 'string' ? q : undefined
    });
    const name = `ocs-finalizadas-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const ok =
      file.mimetype === 'application/pdf' ||
      file.mimetype.startsWith('image/') ||
      /\.(pdf|png|jpg|jpeg|webp|doc|docx|xls|xlsx)$/i.test(name);
    if (ok) cb(null, true);
    else cb(new Error('Envie PDF, imagem ou documento Office (PDF, PNG, JPG, DOC, XLS…)'));
  },
});

router.post('/upload-attachment', (req: AuthRequest, res: Response, next: NextFunction) => {
  attachmentUpload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Erro no upload';
      res.status(400).json({ success: false, message: msg });
      return;
    }
    next();
  });
}, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.file?.buffer) {
      throw createError('Selecione um arquivo', 400);
    }
    const saved = await savePersistentUpload({
      folder: 'purchase-orders',
      buffer: req.file.buffer,
      originalName: fixMulterOriginalName(req.file.originalname),
      mimeType: req.file.mimetype,
    });
    res.json({
      success: true,
      data: {
        url: saved.url,
        originalName: fixMulterOriginalName(req.file.originalname) || saved.originalName || saved.fileName,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/upload-boleto', (req: AuthRequest, res: Response, next: NextFunction) => {
  boletoUpload.single('boleto')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Erro no upload';
      res.status(400).json({ success: false, message: msg });
      return;
    }
    next();
  });
}, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.file?.buffer) {
      throw createError('Selecione um arquivo (PDF ou imagem)', 400);
    }
    const saved = await savePersistentUpload({
      folder: 'purchase-orders',
      buffer: req.file.buffer,
      originalName: fixMulterOriginalName(req.file.originalname),
      mimeType: req.file.mimetype,
    });
    res.json({
      success: true,
      data: {
        url: saved.url,
        originalName: fixMulterOriginalName(req.file.originalname) || saved.originalName || saved.fileName
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/upload-nf', (req: AuthRequest, res: Response, next: NextFunction) => {
  boletoUpload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Erro no upload';
      res.status(400).json({ success: false, message: msg });
      return;
    }
    next();
  });
}, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.file?.buffer) {
      throw createError('Selecione um arquivo (PDF ou imagem)', 400);
    }
    const saved = await savePersistentUpload({
      folder: 'purchase-orders',
      buffer: req.file.buffer,
      originalName: fixMulterOriginalName(req.file.originalname),
      mimeType: req.file.mimetype,
      fileNamePrefix: 'nf-',
    });
    res.json({
      success: true,
      data: {
        url: saved.url,
        originalName: fixMulterOriginalName(req.file.originalname) || saved.originalName || saved.fileName
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/upload-payment-proof', (req: AuthRequest, res: Response, next: NextFunction) => {
  boletoUpload.single('proof')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Erro no upload';
      res.status(400).json({ success: false, message: msg });
      return;
    }
    next();
  });
}, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.file?.buffer) {
      throw createError('Selecione um arquivo (PDF ou imagem)', 400);
    }
    const saved = await savePersistentUpload({
      folder: 'purchase-orders',
      buffer: req.file.buffer,
      originalName: fixMulterOriginalName(req.file.originalname),
      mimeType: req.file.mimetype,
      fileNamePrefix: 'proof-',
    });
    res.json({
      success: true,
      data: {
        url: saved.url,
        originalName: fixMulterOriginalName(req.file.originalname) || saved.originalName || saved.fileName
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const order = await service.create(req.body, req.user.id);
    res.status(201).json({ success: true, data: order, message: 'Ordem de compra criada com sucesso' });
  } catch (error) {
    next(error);
  }
});

/** Remessa CNAB400 (layout igual ao financeiro) para OCs aprovadas selecionadas */
router.post('/cnab400', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_PAYMENT_KEY,
      'Sem permissão na aba Pagamento da OC'
    );
    const { orderIds } = req.body as { orderIds?: string[] };
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      throw createError('Envie orderIds (array de ids das OCs)', 400);
    }
    const { content, skippedOrderNumbers } = await service.generateCnab400Remessa(orderIds);
    if (skippedOrderNumbers.length > 0) {
      res.setHeader('X-Skipped-Order-Numbers', encodeURIComponent(JSON.stringify(skippedOrderNumbers)));
    }
    res.setHeader('Content-Type', 'text/plain; charset=ISO-8859-1');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="CNAB400-OC-${new Date().toISOString().slice(0, 10)}.REM"`
    );
    res.send(content);
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.get('/:id/stock-receipt', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const stockReceipt = await service.getStockReceiptSummary(req.params.id);
    if (!stockReceipt) throw createError('Ordem de compra não encontrada', 404);
    res.json({ success: true, data: stockReceipt });
  } catch (error) {
    next(error);
  }
});

router.get('/check-nf-number', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const nfNumber = typeof req.query.nfNumber === 'string' ? req.query.nfNumber : '';
    const excludeId =
      typeof req.query.excludeId === 'string' && req.query.excludeId.trim()
        ? req.query.excludeId.trim()
        : undefined;
    const data = await service.checkInvoiceNumberAvailability(nfNumber, excludeId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/pdf-data', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const order = await service.getForPdf(req.params.id);
    if (!order) throw createError('Ordem de compra não encontrada', 404);
    res.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/comments', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const comments = await service.listComments(req.params.id);
    res.json({ success: true, data: comments });
  } catch (error) {
    if (error instanceof Error && /não encontrada/i.test(error.message)) {
      res.status(404).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

// Conferência antes do envio ao TOTVS (só dados do Conecta, sem chamar o RM).
router.get('/:id/totvs-preflight', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const data = await service.conferirEnvioTotvs(req.params.id);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof Error && !('statusCode' in error)) {
      const status = /não encontrada/i.test(error.message) ? 404 : 400;
      res.status(status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/:id/send-to-totvs', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    // Criador da OC reaberta para reenvio pode reenviar sem o módulo de compras.
    if (!(await service.isTotvsResendOpenForCreator(req.params.id, req.user.id))) {
      await assertUserHasOcModule(
        req.user.id,
        !!req.user.isAdmin,
        OC_APPROVE_COMPRAS_MODULE_KEY,
        'Sem permissão de compras para enviar a OC ao TOTVS'
      );
    }
    const order = await service.sendToTotvs(req.params.id, req.user.id);
    res.json({ success: true, data: order, message: 'OC enviada ao TOTVS (movimento 1.1.26)' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof Error && !('statusCode' in error)) {
      const status = /não encontrada/i.test(error.message) ? 404 : 400;
      res.status(status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/:id/totvs-resend/open', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const order = await service.reopenForTotvsResend(req.params.id, req.user.id, !!req.user.isAdmin);
    res.json({
      success: true,
      data: order,
      message: 'OC reaberta para ajuste. Depois de ajustar, envie novamente ao TOTVS.',
    });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof Error && !('statusCode' in error)) {
      const status = /não encontrada/i.test(error.message) ? 404 : 400;
      res.status(status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/:id/comments', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const comment = await service.createComment(req.params.id, req.user.id, content);
    res.status(201).json({ success: true, data: comment });
  } catch (error) {
    if (
      error instanceof Error &&
      /não encontrada|Escreva um comentário|muito longo/i.test(error.message)
    ) {
      const status = /não encontrada/i.test(error.message) ? 404 : 400;
      res.status(status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.delete('/comments/:commentId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await service.deleteComment(req.params.commentId, req.user.id, !!req.user.isAdmin);
    res.json({ success: true, message: 'Comentário excluído' });
  } catch (error) {
    if (error instanceof Error && /não encontrado|Sem permissão/i.test(error.message)) {
      const status = /Sem permissão/i.test(error.message) ? 403 : 404;
      res.status(status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.get('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const order = await service.getById(req.params.id);
    if (!order) throw createError('Ordem de compra não encontrada', 404);
    const costCenterId =
      (order as { materialRequest?: { costCenter?: { id?: string } | null } }).materialRequest
        ?.costCenter?.id;
    await assertCostCenterAllowedForOcRmUser(req.user.id, !!req.user.isAdmin, costCenterId);
    const [orderComFase] = await comFaseFluig([order]);
    res.json({ success: true, data: orderComFase });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/nf-attachments/remove', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_NF_KEY,
      'Sem permissão na aba Anexar NF da OC'
    );
    const index = Number((req.body as { index?: unknown })?.index);
    const order = await service.removeNfAttachment(req.params.id, index, req.user?.id);
    res.json({ success: true, data: order, message: 'Nota fiscal removida' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|Apenas quem criou|Índice|Usuário não autenticado/.test(error.message)
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/nf-attachments', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_NF_KEY,
      'Sem permissão na aba Anexar NF da OC'
    );
    const { nfUrl, nfName, nfNumber } = req.body as {
      nfUrl?: string;
      nfName?: string;
      nfNumber?: string;
    };
    const order = await service.appendNfAttachment(
      req.params.id,
      { nfUrl: nfUrl || '', nfName, nfNumber },
      req.user?.id
    );
    res.json({ success: true, data: order, message: 'Nota fiscal anexada' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|Apenas quem criou|obrigatório|já existe|Usuário não autenticado/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/status', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status, rejectionReason } = req.body;
    if (!status) throw createError('Status é obrigatório', 400);
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const existing = await service.getStatusChangeContext(req.params.id);
    if (!existing) throw createError('Ordem de compra não encontrada', 404);
    await assertOcFlowStatusChange(
      req.user.id,
      !!req.user.isAdmin,
      String(existing?.status ?? ''),
      String(status),
      existing?.materialRequest?.costCenter?.id ?? null,
    );
    const order = await service.updateStatus(req.params.id, status, req.user?.id, {
      rejectionReason: typeof rejectionReason === 'string' ? rejectionReason : undefined
    });
    res.json({ success: true, data: order, message: 'Status atualizado com sucesso' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Apenas |Status atual não permite|Anexe o comprovante|Envie a OC para a fase Pagamento|Aguarde o pagamento de todas as parcelas|Registre o comprovante|validação de comprovante|validação do comprovante|Pagamento ou em correção|ao menos uma nota|marcada como enviada|marcar como enviada|Usuário não autenticado|financeiro pode reenviar|financeiro pode anexar|OC de centro de custo UNB|A OC UNB só pode|A OC só pode ser aprovada/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/details', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const order = await service.updateDetails(req.params.id, req.body, req.user?.id);
    res.json({ success: true, data: order, message: 'Ordem de compra atualizada com sucesso' });
  } catch (error) {
    if (
      error instanceof Error &&
      /Apenas |Ordem de compra não encontrada|OC só pode|obrigatórios para pagamento|chave PIX|Frete não pode/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/payment-boleto', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_BOLETO_KEY,
      'Sem permissão na aba Anexar Boleto da OC'
    );
    const { paymentBoletoUrl, paymentBoletoName } = req.body as {
      paymentBoletoUrl?: string;
      paymentBoletoName?: string;
    };
    const order = await service.attachPaymentBoleto(
      req.params.id,
      { paymentBoletoUrl: paymentBoletoUrl || '', paymentBoletoName },
      req.user?.id
    );
    res.json({ success: true, data: order, message: 'Boleto de pagamento anexado com sucesso' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|apenas a OC|obrigatória|várias parcelas|Usuário não autenticado/.test(error.message)
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/payment-boleto-installments', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_BOLETO_KEY,
      'Sem permissão na aba Anexar Boleto da OC'
    );
    const body = req.body as { installments?: unknown };
    const order = await service.savePaymentBoletoInstallments(
      req.params.id,
      { installments: Array.isArray(body?.installments) ? body.installments : [] },
      req.user?.id
    );
    res.json({ success: true, data: order, message: 'Parcelas de boleto atualizadas com sucesso' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|apenas|Envie exatamente|inválid|parcela|Usuário não autenticado/.test(error.message)
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/payment-discount', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_BOLETO_KEY,
      'Sem permissão na aba Anexar Boleto da OC'
    );
    const raw = (req.body as { discountAmount?: unknown })?.discountAmount;
    const order = await service.applyPaymentDiscount(req.params.id, Number(raw), req.user.id);
    res.json({ success: true, data: order, message: 'Desconto aplicado' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|Não é possível|Desconto|Usuário não autenticado/.test(error.message)
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch(
  '/:id/boleto-parcel-count',
  requireAdministrator,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      const count = Number((req.body as { count?: unknown })?.count);
      const order = await service.setBoletoParcelCount(req.params.id, count, req.user.id);
      res.json({
        success: true,
        data: order,
        message: `OC ajustada para ${count} boleto(s)`,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|Só é possível|Não é possível|Total da OC|Informe uma quantidade|Remova os boletos|Usuário não autenticado/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

router.patch(
  '/:id/force-single-boleto-parcel',
  requireAdministrator,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      const order = await service.forceSingleBoletoParcel(req.params.id, req.user.id);
      res.json({
        success: true,
        data: order,
        message: 'OC ajustada para 1 boleto',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|Só é possível|Não é possível|Total da OC|Usuário não autenticado/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

/** Admin: remove/substitui NF, boleto ou comprovante na aba Documentos (qualquer fase). */
router.patch(
  '/:id/admin/documents',
  requireAdministrator,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      const body = req.body as {
        kind?: string;
        action?: string;
        index?: number;
        installmentIndex?: number;
        url?: string;
        name?: string | null;
        nfNumber?: string | null;
      };
      const kind = String(body.kind || '').trim();
      const action = String(body.action || '').trim() as 'remove' | 'replace';
      if (action !== 'remove' && action !== 'replace') {
        throw createError('Ação inválida', 400);
      }

      let order;
      if (kind === 'nf') {
        order = await service.adminManageNfAttachment(req.params.id, {
          action,
          index: Number(body.index),
          nfUrl: body.url,
          nfName: body.name,
          nfNumber: body.nfNumber,
        });
      } else if (kind === 'boleto') {
        order = await service.adminManagePaymentBoleto(req.params.id, {
          action,
          installmentIndex: body.installmentIndex,
          paymentBoletoUrl: body.url,
          paymentBoletoName: body.name,
        });
      } else if (kind === 'comprovante') {
        order = await service.adminManagePaymentProof(req.params.id, {
          action,
          installmentIndex: body.installmentIndex,
          paymentProofUrl: body.url,
          paymentProofName: body.name,
        });
      } else {
        throw createError('Tipo de documento inválido', 400);
      }

      res.json({
        success: true,
        data: order,
        message: action === 'remove' ? 'Documento removido' : 'Documento substituído',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|inválid|obrigatór|apenas|Índice|Ação|Tipo/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

router.patch(
  '/:id/payment-boleto-installment-due-dates',
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      await assertUserHasOcModule(
        req.user.id,
        !!req.user.isAdmin,
        OC_TAB_PAYMENT_KEY,
        'Sem permissão na aba Pagamento da OC'
      );
      const body = req.body as { dueDates?: Array<{ index: number; dueDate: string }> };
      const order = await service.updateUnpaidInstallmentDueDates(req.params.id, {
        dueDates: Array.isArray(body?.dueDates) ? body.dueDates : []
      });
      res.json({
        success: true,
        data: order,
        message: 'Vencimento(s) atualizado(s) com sucesso'
      });
    } catch (error) {
      if (error instanceof Error && /Sem permissão/.test(error.message)) {
        res.status(403).json({ success: false, message: error.message });
        return;
      }
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|Só é possível|apenas|Informe|Índice|inválid|já está paga|ainda não|Anexe os boletos|Usuário não autenticado/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

router.patch('/:id/payment-proof', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    const existing = await service.getStatusChangeContext(req.params.id);
    if (!existing) throw createError('Ordem de compra não encontrada', 404);
    const moduleKey =
      existing.status === 'PENDING_PROOF_CORRECTION'
        ? OC_TAB_PROOF_CORRECTION_KEY
        : OC_TAB_PAYMENT_KEY;
    const moduleMsg =
      existing.status === 'PENDING_PROOF_CORRECTION'
        ? 'Sem permissão na aba Correção Comprovante da OC'
        : 'Sem permissão na aba Pagamento da OC';
    await assertUserHasOcModule(req.user.id, !!req.user.isAdmin, moduleKey, moduleMsg);
    const { paymentProofUrl, paymentProofName } = req.body as {
      paymentProofUrl?: string;
      paymentProofName?: string;
    };
    const order = await service.attachPaymentProof(
      req.params.id,
      { paymentProofUrl: paymentProofUrl || '', paymentProofName },
      req.user?.id
    );
    res.json({ success: true, data: order, message: 'Comprovante de pagamento anexado com sucesso' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|obrigatório|Confirme o envio|Aguarde o pagamento de todas as parcelas|Apenas o financeiro|Usuário não autenticado/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/release-payment-boleto-phase', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_BOLETO_KEY,
      'Sem permissão na aba Anexar Boleto da OC'
    );
    const order = await service.releasePaymentBoletoPhase(req.params.id, req.user?.id);
    res.json({ success: true, data: order, message: 'OC enviada para a fase Pagamento.' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|apenas a OC|Anexe|Registre|Aguarde o financeiro|Não há parcela|já está com o financeiro|Usuário não autenticado/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/payment-boleto-installment-proof', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_PAYMENT_KEY,
      'Sem permissão na aba Pagamento da OC'
    );
    const { paymentProofUrl, paymentProofName, installmentIndex } = req.body as {
      paymentProofUrl?: string;
      paymentProofName?: string;
      installmentIndex?: number;
    };
    const order = await service.attachBoletoInstallmentPaymentProof(
      req.params.id,
      {
        paymentProofUrl: paymentProofUrl || '',
        paymentProofName,
        installmentIndex:
          installmentIndex != null && Number.isFinite(Number(installmentIndex))
            ? Number(installmentIndex)
            : undefined
      },
      req.user?.id
    );
    res.json({ success: true, data: order, message: 'Comprovante da parcela anexado com sucesso' });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|aplica-se apenas|Não há parcela|obrigatório|parcela única|fase Pagamento|Usuário não autenticado/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/return-after-boleto-installment-paid', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_PAYMENT_KEY,
      'Sem permissão na aba Pagamento da OC'
    );
    const order = await service.returnAfterBoletoInstallmentPaid(req.params.id, req.user?.id);
    res.json({
      success: true,
      data: order,
      message: 'Parcela marcada como paga. O comprador pode anexar o boleto da próxima parcela, se houver.'
    });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (
      error instanceof Error &&
      /Ordem de compra não encontrada|Só é possível|aplica-se apenas a OC|não está na fase Pagamento|mais de uma parcela|Não há parcela aguardando|Anexe o comprovante desta parcela|Usuário não autenticado/.test(
        error.message
      )
    ) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id/reopen-payment-boleto', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) throw createError('Usuário não autenticado', 401);
    await assertUserHasOcModule(
      req.user.id,
      !!req.user.isAdmin,
      OC_TAB_ATTACH_BOLETO_KEY,
      'Sem permissão na aba Anexar Boleto da OC'
    );
    const order = await service.reopenAttachPaymentBoleto(req.params.id, req.user?.id);
    res.json({
      success: true,
      data: order,
      message: 'Boleto removido. A OC voltou para a fase Anexar Boleto.'
    });
  } catch (error) {
    if (error instanceof Error && /Sem permissão/.test(error.message)) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof Error && /Ordem de compra não encontrada|Só é possível|apenas|Não há|Usuário não autenticado/.test(error.message)) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.post(
  '/:id/return-to-quote-map',
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      const reason =
        typeof req.body?.reason === 'string'
          ? req.body.reason
          : typeof req.body?.rejectionReason === 'string'
            ? req.body.rejectionReason
            : '';
      const order = await service.returnOrderToQuoteMap(
        req.params.id,
        req.user.id,
        !!req.user.isAdmin,
        reason
      );
      res.json({
        success: true,
        data: order,
        message: 'OC cancelada e itens devolvidos ao mapa de cotação. Outras OCs da mesma RM não foram alteradas.',
      });
    } catch (error) {
      if (error instanceof Error && /Sem permissão/.test(error.message)) {
        res.status(403).json({ success: false, message: error.message });
        return;
      }
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|já está cancelada|Só é possível|Informe o motivo|Motivo muito|Usuário não autenticado|lançamento financeiro/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

router.post(
  '/:id/items/:itemId/return-to-rm',
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      const reason =
        typeof req.body?.reason === 'string'
          ? req.body.reason
          : typeof req.body?.rejectionReason === 'string'
            ? req.body.rejectionReason
            : '';
      const cancelItem =
        req.body?.cancelItem === true ||
        req.body?.intent === 'cancel' ||
        req.body?.markItemCancelled === true;
      const order = await service.returnItemToMaterialRequest(
        req.params.id,
        req.params.itemId,
        req.user.id,
        !!req.user.isAdmin,
        reason,
        { cancelItem }
      );
      res.json({
        success: true,
        data: order,
        message: 'Item retirado da OC e devolvido à RM para nova cotação',
      });
    } catch (error) {
      if (error instanceof Error && /Sem permissão/.test(error.message)) {
        res.status(403).json({ success: false, message: error.message });
        return;
      }
      if (
        error instanceof Error &&
        /Ordem de compra não encontrada|Item não encontrado|Só é possível|precisa ficar|Informe o motivo|Motivo muito|Usuário não autenticado|lançamento financeiro/.test(
          error.message
        )
      ) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      next(error);
    }
  }
);

export default router;
