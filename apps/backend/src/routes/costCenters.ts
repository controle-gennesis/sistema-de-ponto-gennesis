import { Router } from 'express';
import { CostCenterController } from '../controllers/CostCenterController';
import { authenticate } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { pathToModuleKey } from '@sistema-ponto/permission-modules';
import { buscarCentrosCustoNovosDoTotvs, adicionarCentrosCustoDoTotvs, atualizarPolosCentrosCustoDoTotvs } from '../services/CostCenterTotvsService';

const router = Router();
const costCenterController = new CostCenterController();

router.use(authenticate);

// Centros de custo do TOTVS que ainda não existem aqui (só mostra; não cadastra nada)
router.get('/totvs/novos', requireModuleAccess(pathToModuleKey('/ponto/centros-custo')), async (_req, res, next) => {
  try {
    res.json({ success: true, data: await buscarCentrosCustoNovosDoTotvs() });
  } catch (error) {
    next(error);
  }
});

// Cadastra só os que o usuário escolheu na lista do TOTVS
router.post('/totvs/adicionar', requireModuleAccess(pathToModuleKey('/ponto/centros-custo')), async (req, res, next) => {
  try {
    const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];
    if (itens.length === 0) {
      res.status(400).json({ success: false, message: 'Escolha ao menos um centro de custo' });
      return;
    }
    res.json({ success: true, data: await adicionarCentrosCustoDoTotvs(itens.slice(0, 2000)) });
  } catch (error) {
    next(error);
  }
});

// Atualiza o polo dos centros já cadastrados conforme a coluna POLO da consulta do TOTVS
router.post('/totvs/atualizar-polos', requireModuleAccess(pathToModuleKey('/ponto/centros-custo')), async (_req, res, next) => {
  try {
    res.json({ success: true, data: await atualizarPolosCentrosCustoDoTotvs() });
  } catch (error) {
    next(error);
  }
});

// Listar todos os centros de custo
router.get('/', (req, res, next) => 
  costCenterController.getAllCostCenters(req, res, next)
);

// Obter centro de custo por ID
router.get('/:id', (req, res, next) => 
  costCenterController.getCostCenterById(req, res, next)
);

// Criar centro de custo
router.post('/', (req, res, next) => 
  costCenterController.createCostCenter(req, res, next)
);

// Atualizar centro de custo
router.patch('/:id', (req, res, next) => 
  costCenterController.updateCostCenter(req, res, next)
);

// Deletar centro de custo
router.delete('/:id', (req, res, next) => 
  costCenterController.deleteCostCenter(req, res, next)
);

// Importar centros de custo em massa
router.post('/import/bulk', (req, res, next) => 
  costCenterController.importBulkCostCenters(req, res, next)
);

export default router;
