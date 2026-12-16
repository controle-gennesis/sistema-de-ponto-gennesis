import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { gestaoOsCadastrosService } from '../services/GestaoOsCadastrosService';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { prisma } from '../lib/prisma';
import { GESTAO_OS_CREDENCIADAS_KEY, resolveGestaoOsAccess } from '../lib/gestaoOsAccess';
import { loadBuildingFicha } from '../lib/gestaoOsBuildingFicha';

/** Incluir, alterar e mudar a situação da credenciada: administrador ou quem tem a página Rede Credenciada. */
async function assertCanManageProviders(req: AuthRequest) {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const allowed = await prisma.userPermission.findFirst({
    where: { userId: req.user.id, module: GESTAO_OS_CREDENCIADAS_KEY, action: PERMISSION_ACCESS_ACTION, allowed: true },
    select: { id: true }
  });
  if (!allowed) throw createError('Sem permissão para administrar a rede credenciada', 403);
}

export class GestaoOsCadastrosController {
  // Empresas
  async listCompanies(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.listCompanies({
        userId: req.user.id,
        isAdmin: !!req.user.isAdmin
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createCompany(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createCompany(req.body ?? {}, req.user.id);
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateCompany(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateCompany(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createBranch(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createBranch(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateBranch(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateBranch(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async myUnitBuildings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.listMyUnitBuildings(req.user.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async fieldBuildings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.listFieldBuildings(req.user.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  // Locais / ativos
  async locationTreeAdmin(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const data = await gestaoOsCadastrosService.getLocationTreeAdmin(companyId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createBuilding(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createBuilding(req.body ?? {}, { id: req.user.id });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateBuilding(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateBuilding(req.params.id, req.body ?? {}, { id: req.user.id });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /** Ficha do imóvel (req 08): dados, histórico de alterações e OS ligadas. */
  async buildingFicha(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const access = await resolveGestaoOsAccess({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
      const data = await loadBuildingFicha(req.params.id, access);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createSector(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createSector(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateSector(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateSector(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createPlace(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createPlace(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updatePlace(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updatePlace(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createAsset(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createAsset(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateAsset(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateAsset(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteBuilding(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteBuilding(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteSector(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteSector(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deletePlace(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deletePlace(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteAsset(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteAsset(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async equipmentCatalog(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.getEquipmentCatalog();
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createEquipmentGroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createEquipmentGroup(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateEquipmentGroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateEquipmentGroup(
        req.params.id,
        req.body ?? {}
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteEquipmentGroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteEquipmentGroup(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createEquipmentSubgroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createEquipmentSubgroup(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateEquipmentSubgroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateEquipmentSubgroup(
        req.params.id,
        req.body ?? {}
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteEquipmentSubgroup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteEquipmentSubgroup(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createEquipment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createEquipment(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateEquipment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateEquipment(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteEquipment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteEquipment(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async deleteCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.deleteCategory(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async assetQr(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.getAssetQrCode(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async assetQrLabels(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const data = await gestaoOsCadastrosService.getAssetQrCodes(ids);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async buildingCloseQr(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.getBuildingCloseQr(req.params.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async resolveQr(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const token = typeof req.query.token === 'string' ? req.query.token : req.params.token;
      const data = await gestaoOsCadastrosService.getAssetByQrToken(token);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  // Prestadores
  async listProviders(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const data = await gestaoOsCadastrosService.listProviders(companyId, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        available: req.query.available === '1' || req.query.available === 'true',
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createProvider(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await assertCanManageProviders(req);
      const data = await gestaoOsCadastrosService.createProvider(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateProvider(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await assertCanManageProviders(req);
      const data = await gestaoOsCadastrosService.updateProvider(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async changeProviderStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await assertCanManageProviders(req);
      const data = await gestaoOsCadastrosService.changeProviderStatus(
        req.params.id,
        req.user!.id,
        req.body ?? {}
      );
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  // Categorias
  async listCategories(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const data = await gestaoOsCadastrosService.listCategories(companyId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.createCategory(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateCategory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateCategory(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  // Memberships
  async listMemberships(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const data = await gestaoOsCadastrosService.listMemberships(companyId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async upsertMembership(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.upsertMembership(req.body ?? {});
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateMembership(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateMembership(req.params.id, req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async listUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.listUsersForMembership();
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.getSettings();
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const data = await gestaoOsCadastrosService.updateSettings(req.body ?? {});
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}

export const gestaoOsCadastrosController = new GestaoOsCadastrosController();
