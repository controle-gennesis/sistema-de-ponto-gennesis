import { Router } from 'express';
import { ContractController } from '../controllers/ContractController';
import { ContractBillingController } from '../controllers/ContractBillingController';
import { ContractMeasurementController } from '../controllers/ContractMeasurementController';
import { ContractAnnualValueController } from '../controllers/ContractAnnualValueController';
import { ContractAddendumController } from '../controllers/ContractAddendumController';
import { ContractPleitoController } from '../controllers/ContractPleitoController';
import { ContratoSocioSubitemController } from '../controllers/ContratoSocioSubitemController';
import { ContractWeeklyProductionController } from '../controllers/ContractWeeklyProductionController';
import { authenticate } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { prisma } from '../lib/prisma';
import { pathToModuleKey } from '@sistema-ponto/permission-modules';
import { contractCommitmentController } from '../controllers/ContractCommitmentController';

const router = Router();
const contractController = new ContractController();
const billingController = new ContractBillingController();
const measurementController = new ContractMeasurementController();
const weeklyProductionController = new ContractWeeklyProductionController();
const annualValueController = new ContractAnnualValueController();
const addendumController = new ContractAddendumController();
const pleitoController = new ContractPleitoController();
const socioSubitemController = new ContratoSocioSubitemController();

router.use(authenticate);

router.get('/', (req, res, next) =>
  contractController.getAllContracts(req, res, next)
);

router.get('/overview', (req, res, next) =>
  contractController.getOverview(req, res, next)
);

router.get('/socios-subitens', (req, res, next) => socioSubitemController.list(req, res, next));
router.post('/socios-subitens', (req, res, next) => socioSubitemController.create(req, res, next));
router.patch('/socios-subitens/:id', (req, res, next) => socioSubitemController.update(req, res, next));
router.delete('/socios-subitens/:id', (req, res, next) => socioSubitemController.remove(req, res, next));

router.get('/gastos-operacionais', (req, res, next) =>
  contractController.getGastosOperacionais(req, res, next)
);

/**
 * Boletos em aberto do Controle de Boletos (não confirmados pelo técnico), só centro de custo,
 * vencimento e valor: coluna "Previsão em boletos" do Gastos Operacionais.
 */
router.get(
  '/gastos-operacionais/boletos-em-aberto',
  requireModuleAccess(pathToModuleKey('/ponto/contratos/gastos-operacionais')),
  async (_req, res, next) => {
    try {
      const rows = await prisma.boletoControlEntry.findMany({
        where: { technicalConfirmed: false },
        select: { costCenterName: true, dueDate: true, value: true }
      });
      res.json({
        success: true,
        data: rows.map((r) => ({
          centroCusto: r.costCenterName || '',
          vencimento: r.dueDate ? r.dueDate.toISOString().slice(0, 10) : null,
          valor: r.value != null ? Number(r.value) : 0
        }))
      });
    } catch (error) {
      next(error);
    }
  }
);

router.get('/gastos-operacionais/naturezas-config', (req, res, next) =>
  contractController.getGastosOperacionaisNaturezasConfig(req, res, next)
);

router.put('/gastos-operacionais/naturezas-config', (req, res, next) =>
  contractController.putGastosOperacionaisNaturezasConfig(req, res, next)
);

router.get('/gastos-operacionais/natureza-solicitacoes', (req, res, next) =>
  contractController.getGastosOperacionaisNaturezaSolicitacoes(req, res, next)
);

router.get('/sheets-financial-summary', (req, res, next) =>
  contractController.getSheetsFinancialSummary(req, res, next)
);

router.post('/', (req, res, next) =>
  contractController.createContract(req, res, next)
);

// Rotas de faturamento e andamento da OS (devem vir antes de /:id para não conflitar)
// Empenhos e situação do contrato (POC 2.1, req 09/10).
const requireContractsModule = requireModuleAccess(pathToModuleKey('/ponto/contratos'));
router.get('/:contractId/commitments', requireContractsModule, contractCommitmentController.overview);
router.post('/:contractId/commitments', requireContractsModule, contractCommitmentController.create);
router.post('/:contractId/commitments/:commitmentId/movements', requireContractsModule, contractCommitmentController.adjust);
router.post('/:contractId/status', requireContractsModule, contractCommitmentController.changeStatus);

router.get('/:contractId/overview-summary', (req, res, next) =>
  contractController.getOverviewSummary(req, res, next)
);
router.get('/:contractId/billings', (req, res, next) =>
  billingController.getBillingsByContract(req, res, next)
);
router.get('/:contractId/pleitos', (req, res, next) =>
  pleitoController.getPleitosByContract(req, res, next)
);
router.post('/:contractId/pleitos/sync-from-orcamento', (req, res, next) =>
  pleitoController.syncFromOrcamento(req, res, next)
);
router.post('/:contractId/pleitos', (req, res, next) =>
  pleitoController.createPleito(req, res, next)
);
router.post('/:contractId/billings', (req, res, next) =>
  billingController.createBilling(req, res, next)
);
router.patch('/:contractId/billings/:id', (req, res, next) =>
  billingController.updateBilling(req, res, next)
);
router.delete('/:contractId/billings/:id', (req, res, next) =>
  billingController.deleteBilling(req, res, next)
);

router.get('/:contractId/measurements', (req, res, next) => measurementController.list(req, res, next));
router.post('/:contractId/measurements/sync-from-orcamento', (req, res, next) => measurementController.syncFromOrcamento(req, res, next));
router.post('/:contractId/measurements', (req, res, next) => measurementController.create(req, res, next));
router.patch('/:contractId/measurements/:id', (req, res, next) => measurementController.update(req, res, next));
router.delete('/:contractId/measurements/:id', (req, res, next) => measurementController.remove(req, res, next));

router.get('/:contractId/weekly-productions', (req, res, next) =>
  weeklyProductionController.getProductionsByContract(req, res, next)
);
router.post('/:contractId/weekly-productions', (req, res, next) =>
  weeklyProductionController.createProduction(req, res, next)
);
router.patch('/:contractId/weekly-productions/:id', (req, res, next) =>
  weeklyProductionController.updateProduction(req, res, next)
);
router.delete('/:contractId/weekly-productions/:id', (req, res, next) =>
  weeklyProductionController.deleteProduction(req, res, next)
);

// Rotas de valor anual por ano
router.get('/:contractId/annual-values', (req, res, next) =>
  annualValueController.getAnnualValues(req, res, next)
);
router.put('/:contractId/annual-values/:year', (req, res, next) =>
  annualValueController.setAnnualValue(req, res, next)
);
router.get('/:contractId/totvs-total-pago', (req, res, next) =>
  contractController.getTotvsTotalPago(req, res, next)
);

router.get('/:contractId/access-users', (req, res, next) =>
  contractController.getAccessUsers(req, res, next)
);

router.get('/:contractId/addenda', (req, res, next) =>
  addendumController.listByContract(req, res, next)
);
router.post('/:contractId/addenda', (req, res, next) =>
  addendumController.create(req, res, next)
);
router.delete('/:contractId/addenda/:id', (req, res, next) =>
  addendumController.delete(req, res, next)
);

router.get('/:id', (req, res, next) =>
  contractController.getContractById(req, res, next)
);

router.patch('/:id', (req, res, next) =>
  contractController.updateContract(req, res, next)
);

router.delete('/:id', (req, res, next) =>
  contractController.deleteContract(req, res, next)
);

export default router;
