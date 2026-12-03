import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { savePersistentUpload } from '../lib/persistentUpload';
import { OrcamentoController } from '../controllers/OrcamentoController';
import {
  userAcessaCronogramas,
  userCanAccessOrcamentoCostCenter,
  userTemAcaoOrcamento,
  type AcaoOrcamento,
} from '../lib/orcamentoAcesso';
import { OrcamentoService } from '../services/OrcamentoService';
import { podeEditarCotacaoEmpreitaFinalizada } from '../lib/cotacaoEmpreita';
import { podeEditarOsDefinitivaOrcamento } from '../lib/orcamentoTrava';

const router = Router();
const controller = new OrcamentoController();

router.use(authenticate);

// Toda rota com centro de custo: só administrador ou quem tem contrato Liberado nesse centro de custo.
router.param('centroCustoId', async (req: AuthRequest, _res: Response, next: NextFunction, centroCustoId: string) => {
  try {
    if (!req.user) return next(createError('Usuário não autenticado', 401));
    const ok = await userCanAccessOrcamentoCostCenter(req.user.id, req.user.isAdmin, String(centroCustoId || ''));
    if (!ok) return next(createError('Você não tem acesso aos orçamentos deste contrato.', 403));
    next();
  } catch (error) {
    next(error);
  }
});

/** Tempo para quem só tem «Criar» terminar de gravar (ou desfazer) o orçamento que acabou de criar. */
const JANELA_CRIACAO_MS = 10 * 60 * 1000;
const orcamentoService = new OrcamentoService();

async function recemCriado(centroCustoId: string, orcamentoId: string): Promise<boolean> {
  const index = await orcamentoService.getIndex(centroCustoId);
  const criadoEm = new Date(index.orcamentos.find((o) => o.id === orcamentoId)?.createdAt || '').getTime();
  return Number.isFinite(criadoEm) && Date.now() - criadoEm < JANELA_CRIACAO_MS;
}

type Excecoes = {
  /** Vale também «Criar», no orçamento que acabou de ser criado. */
  criacao?: boolean;
  /** Sem a ação, quem acessa Cronogramas segue — o controlador grava só o cronograma. */
  cronograma?: boolean;
};

/** Exige uma das ações de Orçamentos marcadas na permissão do usuário. */
function exigir(acoes: AcaoOrcamento[], excecoes: Excecoes = {}) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next(createError('Usuário não autenticado', 401));
      const { id, isAdmin } = req.user;
      if (await userTemAcaoOrcamento(id, !!isAdmin, acoes)) return next();
      if (
        excecoes.criacao &&
        (await userTemAcaoOrcamento(id, false, ['criar'])) &&
        (await recemCriado(String(req.params.centroCustoId), String(req.params.orcamentoId)))
      ) {
        return next();
      }
      if (excecoes.cronograma && (await userAcessaCronogramas(id))) {
        res.locals.somenteCronograma = true;
        return next();
      }
      return next(createError(`Você não tem permissão para ${acoes.join(' ou ')} orçamentos.`, 403));
    } catch (error) {
      return next(error);
    }
  };
}

const uploadMapaCotacao = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

/** Print/imagem de uma proposta do Mapa de Cotação (composições próprias com "COMP. COTAÇÃO"). */
router.post(
  '/mapa-cotacao/anexo',
  exigir(['editar']),
  (req: AuthRequest, res: Response, next: NextFunction) => {
    uploadMapaCotacao.single('file')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ success: false, message: err instanceof Error ? err.message : 'Erro no upload' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.file?.buffer) throw createError('Selecione uma imagem', 400);
      if (!/^image\//i.test(req.file.mimetype || '')) throw createError('Envie um arquivo de imagem', 400);
      const saved = await savePersistentUpload({
        folder: 'orcamento/mapa-cotacao',
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
      });
      res.json({
        success: true,
        data: { url: saved.url, name: req.file.originalname || saved.fileName, mimeType: req.file.mimetype },
      });
    } catch (error) {
      next(error);
    }
  }
);

/** Cotação Empreita: o usuário pode alterar a cotação depois de finalizada (gestor do contrato / administrador)? */
router.get('/:centroCustoId/cotacao-empreita/permissao', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const pode = await podeEditarCotacaoEmpreitaFinalizada(
      req.user.id,
      !!req.user.isAdmin,
      String(req.params.centroCustoId || '')
    );
    res.json({ success: true, data: { podeEditarFinalizada: pode } });
  } catch (error) {
    next(error);
  }
});

/** OS definitiva do orçamento: só administrador / gestor do contrato altera. */
router.get('/:centroCustoId/os/permissao', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const pode = await podeEditarOsDefinitivaOrcamento(
      req.user.id,
      !!req.user.isAdmin,
      String(req.params.centroCustoId || '')
    );
    res.json({ success: true, data: { podeEditarOsDefinitiva: pode } });
  } catch (error) {
    next(error);
  }
});

router.get('/numeracao', (req, res, next) => controller.getNumeracao(req as any, res, next));
router.get('/composicoes/geral', (req, res, next) => controller.getComposicoesGeral(req as any, res, next));
router.put('/composicoes/geral', exigir(['criar', 'editar']), (req, res, next) => controller.saveComposicoesGeral(req as any, res, next));

router.post('/:centroCustoId/orcamentos', exigir(['criar']), (req, res, next) => controller.createOrcamento(req as any, res, next));
router.post('/:centroCustoId/orcamentos/:orcamentoId/versoes', exigir(['editar']), (req, res, next) =>
  controller.createVersao(req as any, res, next)
);
router.post('/:centroCustoId/orcamentos/:orcamentoId/destrancar', (req, res, next) =>
  controller.destrancarOrcamento(req as any, res, next)
);
router.patch('/:centroCustoId/orcamentos/:orcamentoId', exigir(['editar'], { criacao: true }), (req, res, next) =>
  controller.renameOrcamento(req as any, res, next)
);
router.get('/:centroCustoId/orcamentos/:orcamentoId', (req, res, next) =>
  controller.getOrcamento(req as any, res, next)
);
router.put('/:centroCustoId/orcamentos/:orcamentoId', exigir(['editar'], { criacao: true, cronograma: true }), (req, res, next) =>
  controller.saveOrcamento(req as any, res, next)
);
router.post('/:centroCustoId/orcamentos/:orcamentoId/cronograma/gerar-sub-servicos', exigir(['editar'], { cronograma: true }), (req, res, next) =>
  controller.gerarSubServicosCronograma(req as any, res, next)
);
router.post('/:centroCustoId/orcamentos/:orcamentoId/cronograma/estimar-prazos', exigir(['editar'], { cronograma: true }), (req, res, next) =>
  controller.estimarPrazosCronograma(req as any, res, next)
);
router.delete('/:centroCustoId/orcamentos/:orcamentoId', exigir(['excluir'], { criacao: true }), (req, res, next) =>
  controller.deleteOrcamento(req as any, res, next)
);

router.get('/:centroCustoId/servicos-padrao', (req, res, next) =>
  controller.getServicosPadrao(req as any, res, next)
);
router.put('/:centroCustoId/servicos-padrao', exigir(['criar', 'editar']), (req, res, next) =>
  controller.saveServicosPadrao(req as any, res, next)
);

router.get('/:centroCustoId', (req, res, next) => controller.getList(req as any, res, next));
router.put('/:centroCustoId', exigir(['editar']), (req, res, next) => controller.save(req as any, res, next));

export default router;
