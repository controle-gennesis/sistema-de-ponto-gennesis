import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { obterPreviaFolha } from '../services/PreviaFolhaService';
import { carregarBoletosEmAberto } from './previsaoCustoBoletos';
import { carregarPrevisaoCustoObra } from './previsaoCustoObra';

/**
 * Controladoria → Controle Gennesis: resumo dos módulos da Controladoria (Custo e Faturamento,
 * Folha de Pagamento, Previsão de Custo Boletos e Previsão de Custo em Obra). Somente leitura.
 * Permissão própria: quem tem o Controle Gennesis vê os resumos mesmo sem a permissão de cada módulo.
 * A Folha usa a cópia já guardada no Conecta — nenhuma consulta nova ao TOTVS.
 */
export const CONTROLE_GENNESIS_MODULE_KEY = pathToModuleKey('/ponto/metricas/controle-gennesis');

async function assertAcesso(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: CONTROLE_GENNESIS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar o Controle Gennesis', 403);
}

const router = Router();
router.use(authenticate);

/** Cada parte separada: se uma falhar, as outras continuam aparecendo na tela. */
router.get('/folha', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    // Mesma cópia guardada que a tela da Folha lê (o resumo é montado na tela, igual ao módulo).
    const snap = await obterPreviaFolha();
    return res.json({ success: true, data: { atualizadoEm: snap.fetchedAt, rows: snap.rows || [] } });
  } catch (error) {
    return next(error);
  }
});

router.get('/boletos', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarBoletosEmAberto() });
  } catch (error) {
    return next(error);
  }
});

router.get('/obra', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarPrevisaoCustoObra() });
  } catch (error) {
    return next(error);
  }
});

export default router;
