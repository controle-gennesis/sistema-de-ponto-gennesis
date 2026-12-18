import { Router } from 'express';
import { authenticate, requireAdministrator } from '../middleware/auth';
import {
  requireFuelAnalysesReadAccess,
  requireFuelApproverAccess,
  requireFuelSuppliesAccess,
} from '../middleware/permissionAuth';
import { fuelRefuelRequestController } from '../controllers/FuelRefuelRequestController';

const router = Router();

router.use(authenticate);

router.get('/satellite-cities', (req, res, next) =>
  fuelRefuelRequestController.listSatelliteCitiesForRequester(req, res, next),
);
router.get('/contracts', (req, res, next) =>
  fuelRefuelRequestController.listContractsForRequester(req, res, next),
);
router.get('/driver-lookup', (req, res, next) =>
  fuelRefuelRequestController.lookupDriver(req, res, next),
);
router.get('/driver-options', (req, res, next) =>
  fuelRefuelRequestController.listDriverOptions(req, res, next),
);
router.get('/open-for-driver', (req, res, next) =>
  fuelRefuelRequestController.listOpenForDriver(req, res, next),
);
router.get('/mine', (req, res, next) =>
  fuelRefuelRequestController.listMine(req, res, next),
);
router.post('/', (req, res, next) =>
  fuelRefuelRequestController.create(req, res, next),
);

router.get('/gas-stations', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.listGasStationsByRegion(req, res, next),
);
router.get('/administrative-regions', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.listAdministrativeRegions(req, res, next),
);
router.get('/administrative-regions/:regionId/gas-stations', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.listGasStationsByRegion(req, res, next),
);
router.get('/supplies-sla', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.getSuppliesSla(req, res, next),
);
router.get('/pending-count', (req, res, next) =>
  fuelRefuelRequestController.pendingCount(req, res, next),
);
router.get('/supplies-pending-count', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.suppliesPendingCount(req, res, next),
);
router.get(
  '/aprovacoes',
  requireFuelApproverAccess,
  (req, res, next) => fuelRefuelRequestController.listManagerApprovals(req, res, next),
);
router.get('/contract-resumo', (req, res, next) =>
  fuelRefuelRequestController.listContractResumo(req, res, next),
);
router.get('/', requireFuelAnalysesReadAccess, (req, res, next) =>
  fuelRefuelRequestController.list(req, res, next),
);
router.get('/requesters-missing-phone', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.listRequestersMissingPhone(req, res, next),
);
router.put('/requesters-phones', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.setRequesterPhones(req, res, next),
);
router.get('/quota-balance', (req, res, next) =>
  fuelRefuelRequestController.getQuotaBalance(req, res, next),
);
router.get('/quota-balances', requireFuelAnalysesReadAccess, (req, res, next) =>
  fuelRefuelRequestController.listQuotaBalances(req, res, next),
);
router.get('/quota-urgency-chart', requireFuelAnalysesReadAccess, (req, res, next) =>
  fuelRefuelRequestController.listUrgencyChart(req, res, next),
);
router.get('/quota-config', requireAdministrator, (req, res, next) =>
  fuelRefuelRequestController.getQuotaConfig(req, res, next),
);
router.patch('/quota-config/tank-price', requireAdministrator, (req, res, next) =>
  fuelRefuelRequestController.updateTankPrice(req, res, next),
);
router.patch('/quota-config/contracts/:contractId', requireAdministrator, (req, res, next) =>
  fuelRefuelRequestController.updateContractQuota(req, res, next),
);
router.put('/:id/supplies-approve', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.suppliesApprove(req, res, next),
);
router.put('/:id/supplies-reject', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.suppliesReject(req, res, next),
);
router.put('/:id/admin-update', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.adminUpdate(req, res, next),
);
router.put('/:id/receipt-photo', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.updateReceiptPhoto(req, res, next),
);
router.put('/:id/report-correction', requireFuelSuppliesAccess, (req, res, next) =>
  fuelRefuelRequestController.correctReport(req, res, next),
);
router.get('/:id', (req, res, next) => fuelRefuelRequestController.getById(req, res, next));
router.put('/:id/manager-approve', requireFuelApproverAccess, (req, res, next) =>
  fuelRefuelRequestController.approve(req, res, next),
);
router.put('/:id/manager-reject', requireFuelApproverAccess, (req, res, next) =>
  fuelRefuelRequestController.reject(req, res, next),
);
router.post('/:id/approve', requireFuelApproverAccess, (req, res, next) =>
  fuelRefuelRequestController.approve(req, res, next),
);
router.post('/:id/reject', requireFuelApproverAccess, (req, res, next) =>
  fuelRefuelRequestController.reject(req, res, next),
);
router.post('/:id/cancel', (req, res, next) =>
  fuelRefuelRequestController.cancel(req, res, next),
);
router.post('/:id/report', (req, res, next) =>
  fuelRefuelRequestController.submitReport(req, res, next),
);

export default router;
