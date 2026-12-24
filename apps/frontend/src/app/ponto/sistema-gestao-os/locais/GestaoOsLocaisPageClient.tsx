'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  FileText,
  FolderTree,
  Layers,
  LayoutGrid,
  Link2,
  MapPin,
  Plus,
  Printer,
  QrCode,
  Search,
  Wrench,
  X
} from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  formatCadastroListId
} from '@/components/ui/CadastroListSummary';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
  listTableRowClasses
} from '@/components/ui/RowActionMenu';
import { ListRowNavigableLabel } from '@/components/ui/listTableUi';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { useCadastroCrudPermissions } from '@/hooks/useCadastroCrudPermissions';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { Modal } from '@/components/ui/Modal';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { FORM_FIELD_INPUT_CLS } from '@/lib/formFieldUi';
import { displayPhoneBR, formatPhoneBR } from '@/lib/phone';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { useModalCloseConfirm } from '@/hooks/useModalCloseConfirm';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { gestaoOsTechnicianSelectOptions } from '@/components/gestao-os/GestaoOsModalUi';
import type { GestaoOsTechnicianOption } from '@/components/gestao-os/GestaoOsModalUi';
import { GestaoOsAssetQrLabel } from '@/components/gestao-os/GestaoOsAssetQrLabel';
import { GestaoOsAssetQrLabelsPickerModal } from '@/components/gestao-os/GestaoOsAssetQrLabelsPickerModal';
import { useBrandingLogo } from '@/hooks/useBrandingLogo';
import { downloadGestaoOsAssetQrLabelsPdf } from '@/lib/printGestaoOsAssetQrLabels';
import type { GestaoOsAssetQr } from '../gestaoOsTypes';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { GestaoOsBuildingFichaModal } from '@/components/gestao-os/GestaoOsBuildingFichaModal';
import {
  EstruturaOrganizacionalPanel,
  ICONE_FUNDO,
  LigarPredioUnidadeModal,
  type ModoEstrutura,
  unidadesPorPredio,
} from '@/components/gestao-os/EstruturaOrganizacionalPanel';
import { fetchEstrutura } from '@/components/gestao-os/estruturaTypes';

type LocationAdminTree = Array<{
  id: string;
  displayNumber?: number | null;
  name: string;
  code: string | null;
  isActive: boolean;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  responsibleUserId?: string | null;
  prepostoUserId?: string | null;
  managerUserId?: string | null;
  fiscalUserId?: string | null;
  costCenterId?: string | null;
  responsibleName?: string | null;
  phone?: string | null;
  email?: string | null;
  qrToken?: string | null;
  sectors: Array<{
    id: string;
    displayNumber?: number | null;
    name: string;
    code: string | null;
    isActive: boolean;
    places: Array<{
      id: string;
      displayNumber?: number | null;
      name: string;
      code: string | null;
      isActive: boolean;
      assets: Array<{
        id: string;
        displayNumber?: number | null;
        name: string;
        code: string | null;
        category: string | null;
        serialNumber?: string | null;
        qrToken: string;
        isActive: boolean;
        warrantyEndsAt?: string | null;
      }>;
    }>;
  }>;
}>;

type LocaisTab = 'predios' | 'setores' | 'locais' | 'ativos';

const TABS: ReadonlyArray<{ id: LocaisTab; label: string }> = [
  { id: 'ativos', label: 'Ativos' },
  { id: 'predios', label: 'Prédios' },
  { id: 'setores', label: 'Andar' },
  { id: 'locais', label: 'Locais' }
];

const EMPTY_BUILDING_FORM = {
  name: '',
  code: '',
  address: '',
  latitude: '',
  longitude: '',
  responsibleUserId: '',
  prepostoUserId: '',
  managerUserId: '',
  fiscalUserId: '',
  costCenterId: '',
  responsibleName: '',
  phone: '',
  email: '',
  propertyType: '',
  areaM2: '',
  postalCode: '',
  street: '',
  streetNumber: '',
  complement: '',
  district: '',
  city: '',
  state: ''
};

const EMPTY_ASSET_FORM = {
  placeId: '',
  name: '',
  code: '',
  category: '',
  serialNumber: '',
  warrantyEndsAt: ''
};

type BuildingRow = {
  costCenterId?: string | null;
  id: string;
  displayNumber?: number | null;
  name: string;
  code: string | null;
  isActive: boolean;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  responsibleUserId?: string | null;
  prepostoUserId?: string | null;
  managerUserId?: string | null;
  fiscalUserId?: string | null;
  responsibleName?: string | null;
  phone?: string | null;
  email?: string | null;
  propertyType?: string | null;
  areaM2?: number | string | null;
  postalCode?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  complement?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
};
type SectorRow = {
  id: string;
  displayNumber?: number | null;
  name: string;
  code: string | null;
  isActive: boolean;
  buildingId: string;
  buildingName: string;
};
type PlaceRow = {
  id: string;
  displayNumber?: number | null;
  name: string;
  code: string | null;
  isActive: boolean;
  sectorId: string;
  sectorName: string;
  buildingName: string;
};
type AssetRow = {
  id: string;
  displayNumber?: number | null;
  name: string;
  code: string | null;
  category: string | null;
  isActive: boolean;
  placeId: string;
  placeName: string;
  sectorName: string;
  buildingName: string;
  warrantyEndsAt?: string | null;
  serialNumber?: string | null;
};

function flattenTree(tree: LocationAdminTree) {
  const buildings: BuildingRow[] = [];
  const sectors: SectorRow[] = [];
  const places: PlaceRow[] = [];
  const assets: AssetRow[] = [];
  for (const b of tree) {
    buildings.push({
      id: b.id,
      displayNumber: b.displayNumber ?? null,
      name: b.name,
      code: b.code,
      isActive: b.isActive,
      address: b.address ?? null,
      latitude: b.latitude ?? null,
      longitude: b.longitude ?? null,
      responsibleUserId: b.responsibleUserId ?? null,
      prepostoUserId: b.prepostoUserId ?? null,
      managerUserId: b.managerUserId ?? null,
      fiscalUserId: b.fiscalUserId ?? null,
      costCenterId: b.costCenterId ?? null,
      responsibleName: b.responsibleName ?? null,
      phone: b.phone ?? null,
      email: b.email ?? null
    });
    for (const s of b.sectors ?? []) {
      sectors.push({
        id: s.id,
        displayNumber: s.displayNumber ?? null,
        name: s.name,
        code: s.code,
        isActive: s.isActive,
        buildingId: b.id,
        buildingName: b.name
      });
      for (const p of s.places ?? []) {
        places.push({
          id: p.id,
          displayNumber: p.displayNumber ?? null,
          name: p.name,
          code: p.code,
          isActive: p.isActive,
          sectorId: s.id,
          sectorName: s.name,
          buildingName: b.name
        });
        for (const a of p.assets ?? []) {
          assets.push({
            id: a.id,
            displayNumber: a.displayNumber ?? null,
            name: a.name,
            code: a.code,
            category: a.category,
            isActive: a.isActive,
            placeId: p.id,
            placeName: p.name,
            sectorName: s.name,
            buildingName: b.name,
            warrantyEndsAt: a.warrantyEndsAt ?? null,
            serialNumber: a.serialNumber ?? null
          });
        }
      }
    }
  }
  return { buildings, sectors, places, assets };
}

export default function GestaoOsLocaisPageClient() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { canCreate, canEdit, canDelete } = useCadastroCrudPermissions('/ponto/sistema-gestao-os/locais');
  const { logoAlt, useUnbBranding } = useBrandingLogo();
  const printLogoSrc = useUnbBranding ? '/predialpreto.png' : '/logopv.png';
  const [tab, setTab] = useState<LocaisTab>('ativos');
  // Estrutura organizacional (Órgão → Unidade → Prédio): aba extra, com permissão própria.
  const searchParams = useSearchParams();
  const estruturaPerm = useCadastroCrudPermissions('/ponto/sistema-gestao-os/estrutura');
  // Estrutura é a primeira aba e a que abre por padrão (para quem tem permissão).
  // '' = uma das outras abas (Ativos, Prédios...) está aberta.
  const [estSecao, setEstSecao] = useState<ModoEstrutura | '' | null>(searchParams?.get('aba') === 'estrutura' ? 'arvore' : null);
  const modoEstrutura: ModoEstrutura | '' = estSecao ?? 'arvore';
  const mostrarEstrutura = modoEstrutura !== '' && estruturaPerm.canView;
  const [ligarPredio, setLigarPredio] = useState<{ id: string; name: string } | null>(null);
  const { data: arvoreEstrutura } = useQuery({
    queryKey: ['gestao-os-estrutura'],
    queryFn: fetchEstrutura,
    retry: false,
    enabled: estruturaPerm.canView,
  });
  const unidadeDoPredio = useMemo(() => unidadesPorPredio(arvoreEstrutura), [arvoreEstrutura]);
  const showActions = canEdit || canDelete || tab === 'predios' || tab === 'ativos';
  const [searchTerm, setSearchTerm] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [buildingForm, setBuildingForm] = useState({ ...EMPTY_BUILDING_FORM });
  const [sectorForm, setSectorForm] = useState({ buildingId: '', name: '', code: '' });
  const [placeForm, setPlaceForm] = useState({ sectorId: '', name: '', code: '' });
  const [assetForm, setAssetForm] = useState({
    placeId: '',
    name: '',
    code: '',
    category: '',
    serialNumber: '',
    warrantyEndsAt: ''
  });
  const [qrPreview, setQrPreview] = useState<GestaoOsAssetQr | null>(null);
  const [buildingCloseQr, setBuildingCloseQr] = useState<{
    name: string;
    dataUrl: string;
    payload: string;
  } | null>(null);
  const [printingLabels, setPrintingLabels] = useState(false);
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);
  const [labelPickerInitialIds, setLabelPickerInitialIds] = useState<string[]>([]);
  const [qrPreviewQty, setQrPreviewQty] = useState(1);
  const [viewing, setViewing] = useState<
    | { kind: 'predios'; row: BuildingRow }
    | { kind: 'setores'; row: SectorRow }
    | { kind: 'locais'; row: PlaceRow }
    | { kind: 'ativos'; row: AssetRow }
    | null
  >(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    kind: LocaisTab;
  } | null>(null);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingId(null);
  }, []);
  const { requestClose: requestCloseForm, confirmUi: formConfirmUi } = useModalCloseConfirm(
    closeForm,
    { isParentOpen: showForm }
  );

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    }
  });

  const {
    data: locations = [],
    isLoading,
    isError,
    error
  } = useQuery({
    queryKey: ['gestao-os-cadastros', 'locations'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: LocationAdminTree }>(
        '/gestao-os/cadastros/locations'
      );
      return res.data?.data ?? [];
    }
  });

  const { data: technicians = [] } = useQuery({
    queryKey: ['gestao-os-technicians'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: GestaoOsTechnicianOption[] }>(
        '/gestao-os/technicians'
      );
      return res.data?.data ?? [];
    }
  });

  const personOptions = useMemo(
    () => gestaoOsTechnicianSelectOptions(technicians),
    [technicians]
  );

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-cadastros', 'locations'] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-locations'] });
  };

  const { buildings, sectors, places, assets } = useMemo(
    () => flattenTree(locations),
    [locations]
  );

  const filterText = (parts: Array<string | null | undefined>) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return parts
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  };

  const buildingRows = useMemo(
    () => buildings.filter((r) => filterText([r.name, r.code])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildings, searchTerm]
  );
  const sectorRows = useMemo(
    () => sectors.filter((r) => filterText([r.name, r.code, r.buildingName])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sectors, searchTerm]
  );
  const placeRows = useMemo(
    () => places.filter((r) => filterText([r.name, r.code, r.sectorName, r.buildingName])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, searchTerm]
  );
  const assetRows = useMemo(
    () =>
      assets.filter((r) =>
        filterText([r.name, r.code, r.category, r.placeName, r.sectorName, r.buildingName])
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assets, searchTerm]
  );

  const menuRows =
    tab === 'predios'
      ? buildingRows
      : tab === 'setores'
        ? sectorRows
        : tab === 'locais'
          ? placeRows
          : assetRows;

  const buildingSelectOptions = useMemo(
    () =>
      labeledToSelectOptions(
        buildings.map((b) => ({ value: b.id, label: b.name, searchText: `${b.name} ${b.code ?? ''}` }))
      ),
    [buildings]
  );

  const sectorSelectOptions = useMemo(
    () =>
      labeledToSelectOptions(
        sectors.map((s) => ({
          value: s.id,
          label: `${s.buildingName} › ${s.name}`,
          searchText: `${s.buildingName} ${s.name} ${s.code ?? ''}`
        }))
      ),
    [sectors]
  );

  const placeSelectOptions = useMemo(
    () =>
      labeledToSelectOptions(
        places.map((p) => ({
          value: p.id,
          label: `${p.buildingName} › ${p.sectorName} › ${p.name}`,
          searchText: `${p.buildingName} ${p.sectorName} ${p.name} ${p.code ?? ''}`
        }))
      ),
    [places]
  );

  const {
    rowActionMenu,
    rowForActionMenu,
    toggleRowActionMenu,
    closeRowActionMenu,
    isRowMenuOpen
  } = useRowActionMenu(menuRows);

  const { data: costCenterOptions = [] } = useQuery({
    queryKey: ['gestao-os-filter-options', 'cost-centers'],
    queryFn: async () => {
      const res = await api.get<{
        data: { costCenters: Array<{ id: string; code: string; name: string }> };
      }>('/gestao-os/filter-options');
      return labeledToSelectOptions(
        res.data.data.costCenters.map((c) => ({ value: c.id, label: `${c.code} - ${c.name}` }))
      );
    }
  });

  const buildingPayload = () => ({
    name: buildingForm.name.trim(),
    code: buildingForm.code.trim() || null,
    address: buildingForm.address.trim() || null,
    latitude: buildingForm.latitude ? Number(buildingForm.latitude) : null,
    longitude: buildingForm.longitude ? Number(buildingForm.longitude) : null,
    responsibleUserId: buildingForm.responsibleUserId || null,
    prepostoUserId: buildingForm.prepostoUserId || null,
    managerUserId: buildingForm.managerUserId || null,
    fiscalUserId: buildingForm.fiscalUserId || null,
    costCenterId: buildingForm.costCenterId || null,
    responsibleName: buildingForm.responsibleName.trim() || null,
    phone: buildingForm.phone.trim() || null,
    email: buildingForm.email.trim() || null,
    propertyType: buildingForm.propertyType || null,
    areaM2: buildingForm.areaM2.trim() ? buildingForm.areaM2.trim().replace(',', '.') : null,
    postalCode: buildingForm.postalCode.trim() || null,
    street: buildingForm.street.trim() || null,
    streetNumber: buildingForm.streetNumber.trim() || null,
    complement: buildingForm.complement.trim() || null,
    district: buildingForm.district.trim() || null,
    city: buildingForm.city.trim() || null,
    state: buildingForm.state.trim() || null
  });

  const createBuilding = useMutation({
    mutationFn: async () => {
      await api.post('/gestao-os/cadastros/buildings', buildingPayload());
    },
    onSuccess: () => {
      toast.success('Prédio cadastrado.');
      setBuildingForm(EMPTY_BUILDING_FORM);
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao salvar prédio.');
    }
  });

  const updateBuilding = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/gestao-os/cadastros/buildings/${id}`, buildingPayload());
    },
    onSuccess: () => {
      toast.success('Prédio atualizado.');
      setBuildingForm(EMPTY_BUILDING_FORM);
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao atualizar prédio.');
    }
  });

  const createSector = useMutation({
    mutationFn: async () => {
      await api.post('/gestao-os/cadastros/sectors', {
        buildingId: sectorForm.buildingId,
        name: sectorForm.name.trim(),
        code: sectorForm.code.trim() || null
      });
    },
    onSuccess: () => {
      toast.success('Andar cadastrado.');
      setSectorForm({ buildingId: '', name: '', code: '' });
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao salvar andar.');
    }
  });

  const updateSector = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/gestao-os/cadastros/sectors/${id}`, {
        name: sectorForm.name.trim(),
        code: sectorForm.code.trim() || null
      });
    },
    onSuccess: () => {
      toast.success('Andar atualizado.');
      setSectorForm({ buildingId: '', name: '', code: '' });
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao atualizar andar.');
    }
  });

  const createPlace = useMutation({
    mutationFn: async () => {
      await api.post('/gestao-os/cadastros/places', {
        sectorId: placeForm.sectorId,
        name: placeForm.name.trim(),
        code: placeForm.code.trim() || null
      });
    },
    onSuccess: () => {
      toast.success('Local cadastrado.');
      setPlaceForm({ sectorId: '', name: '', code: '' });
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao salvar local.');
    }
  });

  const updatePlace = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/gestao-os/cadastros/places/${id}`, {
        name: placeForm.name.trim(),
        code: placeForm.code.trim() || null
      });
    },
    onSuccess: () => {
      toast.success('Local atualizado.');
      setPlaceForm({ sectorId: '', name: '', code: '' });
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao atualizar local.');
    }
  });

  const createAsset = useMutation({
    mutationFn: async () => {
      await api.post('/gestao-os/cadastros/assets', {
        placeId: assetForm.placeId,
        name: assetForm.name.trim(),
        code: assetForm.code.trim() || null,
        category: assetForm.category.trim() || null,
        serialNumber: assetForm.serialNumber.trim() || null,
        warrantyEndsAt: assetForm.warrantyEndsAt || null
      });
    },
    onSuccess: () => {
      toast.success('Ativo cadastrado (QR gerado).');
      setAssetForm(EMPTY_ASSET_FORM);
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao salvar ativo.');
    }
  });

  const updateAsset = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/gestao-os/cadastros/assets/${id}`, {
        name: assetForm.name.trim(),
        code: assetForm.code.trim() || null,
        category: assetForm.category.trim() || null,
        serialNumber: assetForm.serialNumber.trim() || null,
        warrantyEndsAt: assetForm.warrantyEndsAt || null
      });
    },
    onSuccess: () => {
      toast.success('Ativo atualizado.');
      setAssetForm(EMPTY_ASSET_FORM);
      closeForm();
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao atualizar ativo.');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (target: { id: string; kind: LocaisTab }) => {
      const path =
        target.kind === 'predios'
          ? `/gestao-os/cadastros/buildings/${target.id}`
          : target.kind === 'setores'
            ? `/gestao-os/cadastros/sectors/${target.id}`
            : target.kind === 'locais'
              ? `/gestao-os/cadastros/places/${target.id}`
              : `/gestao-os/cadastros/assets/${target.id}`;
      await api.delete(path);
    },
    onSuccess: () => {
      toast.success('Registro excluído.');
      setDeleteTarget(null);
      setViewing(null);
      invalidate();
    },
    onError: (e: { response?: { data?: { message?: string } } }) => {
      toast.error(e.response?.data?.message || 'Erro ao excluir.');
    }
  });

  const downloadLabelsPdf = async (
    picks: Array<{ id: string; quantity: number }>
  ) => {
    const ids = picks.map((pick) => pick.id).filter(Boolean).slice(0, 120);
    if (!ids.length) {
      toast.error('Selecione ao menos um ativo.');
      return;
    }
    const quantities = Object.fromEntries(
      picks.map((pick) => [pick.id, Math.min(20, Math.max(1, pick.quantity || 1))])
    );
    setPrintingLabels(true);
    try {
      const res = await api.post<{ success: boolean; data: GestaoOsAssetQr[] }>(
        '/gestao-os/cadastros/assets/qr-labels',
        { ids }
      );
      const labels = res.data?.data ?? [];
      if (!labels.length) {
        toast.error('Não foi possível gerar as etiquetas.');
        return;
      }
      const count = await downloadGestaoOsAssetQrLabelsPdf(labels, {
        companyName: logoAlt,
        forceUnbBranding: useUnbBranding,
        logoSrc: printLogoSrc,
        quantities
      });
      toast.success(`${count} etiqueta(s) no PDF.`);
      setLabelPickerOpen(false);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Erro ao gerar o PDF.'
      );
    } finally {
      setPrintingLabels(false);
    }
  };

  const openLabelPicker = (initialIds: string[] = []) => {
    setLabelPickerInitialIds(initialIds);
    setLabelPickerOpen(true);
  };

  const downloadSingleLabelPdf = async (label: GestaoOsAssetQr, quantity = 1) => {
    setPrintingLabels(true);
    try {
      const count = await downloadGestaoOsAssetQrLabelsPdf([label], {
        companyName: logoAlt,
        forceUnbBranding: useUnbBranding,
        logoSrc: printLogoSrc,
        quantities: { [label.assetId]: quantity }
      });
      toast.success(`${count} etiqueta(s) no PDF.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Erro ao gerar o PDF.');
    } finally {
      setPrintingLabels(false);
    }
  };

  const openQr = async (assetId: string) => {
    try {
      const res = await api.get<{ success: boolean; data: GestaoOsAssetQr }>(
        `/gestao-os/cadastros/assets/${assetId}/qr`
      );
      setQrPreview(res.data?.data ?? null);
      setQrPreviewQty(1);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Erro ao carregar QR Code.'
      );
    }
  };

  const openBuildingCloseQr = async (buildingId: string) => {
    try {
      const res = await api.get<{
        success: boolean;
        data: { name: string; dataUrl: string; payload: string };
      }>(`/gestao-os/cadastros/buildings/${buildingId}/close-qr`);
      setBuildingCloseQr(res.data?.data ?? null);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Erro ao gerar QR de encerramento.'
      );
    }
  };

  const regenerateQr = async (assetId: string) => {
    try {
      await api.patch(`/gestao-os/cadastros/assets/${assetId}`, { regenerateQr: true });
      toast.success('QR regenerado.');
      invalidate();
      await openQr(assetId);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Erro ao regenerar QR.'
      );
    }
  };

  const openNew = () => {
    setEditingId(null);
    if (tab === 'predios') setBuildingForm(EMPTY_BUILDING_FORM);
    if (tab === 'setores') setSectorForm({ buildingId: '', name: '', code: '' });
    if (tab === 'locais') setPlaceForm({ sectorId: '', name: '', code: '' });
    if (tab === 'ativos') setAssetForm(EMPTY_ASSET_FORM);
    setShowForm(true);
  };

  const [fichaBuildingId, setFichaBuildingId] = useState<string | null>(null);
  const openViewBuilding = (r: BuildingRow) => setFichaBuildingId(r.id);
  const openViewSector = (r: SectorRow) => setViewing({ kind: 'setores', row: r });
  const openViewPlace = (r: PlaceRow) => setViewing({ kind: 'locais', row: r });
  const openViewAsset = (r: AssetRow) => setViewing({ kind: 'ativos', row: r });

  const openEditBuilding = (r: BuildingRow) => {
    setViewing(null);
    setEditingId(r.id);
    setBuildingForm({
      name: r.name,
      code: r.code ?? '',
      address: r.address ?? '',
      latitude: r.latitude != null ? String(r.latitude) : '',
      longitude: r.longitude != null ? String(r.longitude) : '',
      responsibleUserId: r.responsibleUserId ?? '',
      prepostoUserId: r.prepostoUserId ?? '',
      managerUserId: r.managerUserId ?? '',
      fiscalUserId: r.fiscalUserId ?? '',
      costCenterId: r.costCenterId ?? '',
      responsibleName: r.responsibleName ?? '',
      phone: formatPhoneBR(r.phone ?? ''),
      email: r.email ?? '',
      propertyType: r.propertyType ?? '',
      areaM2: r.areaM2 != null ? String(r.areaM2) : '',
      postalCode: r.postalCode ?? '',
      street: r.street ?? '',
      streetNumber: r.streetNumber ?? '',
      complement: r.complement ?? '',
      district: r.district ?? '',
      city: r.city ?? '',
      state: r.state ?? ''
    });
    setShowForm(true);
  };

  const openEditSector = (r: SectorRow) => {
    setViewing(null);
    setEditingId(r.id);
    setSectorForm({ buildingId: r.buildingId, name: r.name, code: r.code ?? '' });
    setShowForm(true);
  };

  const openEditPlace = (r: PlaceRow) => {
    setViewing(null);
    setEditingId(r.id);
    setPlaceForm({ sectorId: r.sectorId, name: r.name, code: r.code ?? '' });
    setShowForm(true);
  };

  const openEditAsset = (r: AssetRow) => {
    setViewing(null);
    setEditingId(r.id);
    setAssetForm({
      placeId: r.placeId,
      name: r.name,
      code: r.code ?? '',
      category: r.category ?? '',
      serialNumber: r.serialNumber ?? '',
      warrantyEndsAt: r.warrantyEndsAt ? String(r.warrantyEndsAt).slice(0, 10) : ''
    });
    setShowForm(true);
  };

  const openDeleteForRow = (id: string, name: string) => {
    setDeleteTarget({ id, name, kind: tab });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId ? !canEdit : !canCreate) {
      toast.error(
        editingId ? 'Você não tem permissão para editar.' : 'Você não tem permissão para criar.'
      );
      return;
    }
    if (tab === 'predios') {
      if (!buildingForm.name.trim()) return toast.error('Nome do prédio é obrigatório.');
      if (editingId) updateBuilding.mutate(editingId);
      else createBuilding.mutate();
      return;
    }
    if (tab === 'setores') {
      if (!sectorForm.buildingId) return toast.error('Selecione o prédio.');
      if (!sectorForm.name.trim()) return toast.error('Nome do andar é obrigatório.');
      if (editingId) updateSector.mutate(editingId);
      else createSector.mutate();
      return;
    }
    if (tab === 'locais') {
      if (!placeForm.sectorId) return toast.error('Selecione o andar.');
      if (!placeForm.name.trim()) return toast.error('Nome do local é obrigatório.');
      if (editingId) updatePlace.mutate(editingId);
      else createPlace.mutate();
      return;
    }
    if (!assetForm.placeId) return toast.error('Selecione o local.');
    if (!assetForm.name.trim()) return toast.error('Nome do ativo é obrigatório.');
    if (editingId) updateAsset.mutate(editingId);
    else createAsset.mutate();
  };

  const loadError =
    isError &&
    ((error as { response?: { data?: { message?: string } } })?.response?.data?.message ||
      (error as Error)?.message ||
      'Não foi possível carregar os locais.');

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const tabMeta = TABS.find((t) => t.id === tab)!;
  const TabIcon =
    tab === 'predios'
      ? Building2
      : tab === 'setores'
        ? Layers
        : tab === 'locais'
          ? MapPin
          : Wrench;

  const novoLabel =
    tab === 'predios'
      ? 'Novo Prédio'
      : tab === 'setores'
        ? 'Novo Andar'
        : tab === 'locais'
          ? 'Novo Local'
          : 'Novo Ativo';

  const formTitle = editingId
    ? tab === 'predios'
      ? 'Editar Prédio'
      : tab === 'setores'
        ? 'Editar Andar'
        : tab === 'locais'
          ? 'Editar Local'
          : 'Editar Ativo'
    : novoLabel;

  const isSaving =
    createBuilding.isPending ||
    updateBuilding.isPending ||
    createSector.isPending ||
    updateSector.isPending ||
    createPlace.isPending ||
    updatePlace.isPending ||
    createAsset.isPending ||
    updateAsset.isPending;

  const countLabel =
    tab === 'predios'
      ? `${buildingRows.length} prédio(s)`
      : tab === 'setores'
        ? `${sectorRows.length} andar(es)`
        : tab === 'locais'
          ? `${placeRows.length} local(is)`
          : `${assetRows.length} ativo(s)`;

  if (loadingUser) {
    return <Loading message="Carregando..." fullScreen size="lg" />;
  }

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/locais">
      <MainLayout userRole={user.role || 'EMPLOYEE'} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Estrutura e Ativos"
            description="Consulte e gerencie a estrutura, os locais e os ativos da organização."
          />

          <AppUnderlineTabList aria-label="Seções de locais e ativos">
            {estruturaPerm.canView
              ? (
                  [
                    { id: 'arvore', label: 'Estrutura' },
                    { id: 'orgaos', label: 'Órgãos' },
                    { id: 'unidades', label: 'Unidades' }
                  ] as ReadonlyArray<{ id: ModoEstrutura; label: string }>
                ).map((item) => (
                  <AppUnderlineTabButton
                    key={item.id}
                    active={mostrarEstrutura && modoEstrutura === item.id}
                    onClick={() => {
                      setEstSecao(item.id);
                      setSearchTerm('');
                      closeRowActionMenu();
                    }}
                    className="whitespace-nowrap px-2 py-2.5 text-xs sm:px-3 sm:text-sm"
                  >
                    {item.label}
                  </AppUnderlineTabButton>
                ))
              : null}
            {TABS.map((item) => {
              const active = !mostrarEstrutura && tab === item.id;
              return (
                <AppUnderlineTabButton
                  key={item.id}
                  active={active}
                  onClick={() => {
                    setEstSecao('');
                    setTab(item.id);
                    setSearchTerm('');
                    closeRowActionMenu();
                  }}
                  className="whitespace-nowrap px-2 py-2.5 text-xs sm:px-3 sm:text-sm"
                >
                  {item.label}
                </AppUnderlineTabButton>
              );
            })}
          </AppUnderlineTabList>

          {mostrarEstrutura ? (
            <EstruturaOrganizacionalPanel key={modoEstrutura} modo={modoEstrutura as ModoEstrutura} />
          ) : null}

          {!mostrarEstrutura ? (
          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                    <TabIcon className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      {tabMeta.label}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {isError ? 'Erro ao carregar.' : countLabel}
                    </p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      placeholder="Pesquisar..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {searchTerm ? (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                        aria-label="Limpar busca"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  {tab === 'ativos' && assetRows.length > 0 ? (
                    <button
                      type="button"
                      disabled={printingLabels}
                      onClick={() => openLabelPicker()}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      title="Baixar etiquetas PDF"
                      aria-label="Baixar etiquetas PDF"
                    >
                      <Printer className="h-4 w-4" />
                    </button>
                  ) : null}
                  {canCreate && (
                  <button
                    type="button"
                    onClick={openNew}
                    className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    {novoLabel}
                  </button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isError ? (
                <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                  <AlertCircle className="h-10 w-10 text-red-500" />
                  <p className="max-w-md text-sm text-gray-700 dark:text-gray-300">{loadError}</p>
                </div>
              ) : isLoading ? (
                <CadastroListLoading message="Carregando..." />
              ) : menuRows.length === 0 ? (
                <CadastroListEmpty
                  icon={TabIcon}
                  title={
                    tab === 'predios'
                      ? 'Nenhum prédio encontrado'
                      : tab === 'setores'
                        ? 'Nenhum andar encontrado'
                        : tab === 'locais'
                          ? 'Nenhum local encontrado'
                          : 'Nenhum ativo encontrado'
                  }
                  hint={
                    searchTerm.trim()
                      ? 'Tente ajustar a busca'
                      : `Use “${novoLabel}” para cadastrar`
                  }
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={1}
                    endItem={menuRows.length}
                    total={menuRows.length}
                    itemLabel="registro"
                    itemLabelPlural="registros"
                  />
                  <div className="table-scroll">
                    <table className={cadastroListClasses.table}>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th className={`${cadastroListClasses.th} w-14 whitespace-nowrap !px-2 sm:!px-3`}>
                            ID
                          </th>
                          {tab === 'predios' ? (
                            <>
                              <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Nome</th>
                              <th className={`${cadastroListClasses.thCenter} w-28`}>Código</th>
                              {estruturaPerm.canView ? (
                                <th className={cadastroListClasses.thCenter}>Unidade</th>
                              ) : null}
                              {showActions ? (
                                <th className={cadastroListClasses.thRight}>Ação</th>
                              ) : null}
                            </>
                          ) : null}
                          {tab === 'setores' ? (
                            <>
                              <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Nome</th>
                              <th className={`${cadastroListClasses.thCenter} w-28`}>Código</th>
                              <th className={cadastroListClasses.thCenter}>Prédio</th>
                              {showActions ? (
                                <th className={cadastroListClasses.thRight}>Ação</th>
                              ) : null}
                            </>
                          ) : null}
                          {tab === 'locais' ? (
                            <>
                              <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Nome</th>
                              <th className={`${cadastroListClasses.thCenter} w-28`}>Código</th>
                              <th className={cadastroListClasses.thCenter}>Andar</th>
                              <th className={cadastroListClasses.thCenter}>Prédio</th>
                              {showActions ? (
                                <th className={cadastroListClasses.thRight}>Ação</th>
                              ) : null}
                            </>
                          ) : null}
                          {tab === 'ativos' ? (
                            <>
                              <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Ativo</th>
                              <th className={`${cadastroListClasses.thCenter} w-28`}>Código</th>
                              <th className={`${cadastroListClasses.thCenter} w-36`}>Categoria</th>
                              <th className={cadastroListClasses.th}>Local</th>
                              {showActions ? (
                                <th className={cadastroListClasses.thRight}>Ação</th>
                              ) : null}
                            </>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {tab === 'predios'
                          ? buildingRows.map((r, index) => (
                              <tr
                                key={r.id}
                                role="button"
                                tabIndex={0}
                                className={listTableRowClasses.trNavigable}
                                onClick={() => openViewBuilding(r)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openViewBuilding(r);
                                  }
                                }}
                              >
                                <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                                  {formatCadastroListId(null, r.displayNumber ?? undefined)}
                                </td>
                                <td className={`${cadastroListClasses.tdTruncate} !pl-2 sm:!pl-3`}>
                                  <div className="flex items-center gap-3">
                                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ICONE_FUNDO.PREDIO}`}>
                                      <Building2 className="h-4 w-4" />
                                    </span>
                                    <ListRowNavigableLabel className="block truncate">
                                      {r.name}
                                    </ListRowNavigableLabel>
                                  </div>
                                </td>
                                <td className={cadastroListClasses.tdCenter}>{r.code || '—'}</td>
                                {estruturaPerm.canView ? (
                                  <td className={cadastroListClasses.tdCenter}>
                                    {unidadeDoPredio.get(r.id) ?? (
                                      <span className="text-gray-400">Sem unidade</span>
                                    )}
                                  </td>
                                ) : null}
                                {showActions ? (
                                  <RowActionMenuCell
                                    isOpen={isRowMenuOpen(r.id)}
                                    onToggle={(e) =>
                                      toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)
                                    }
                                  />
                                ) : null}
                              </tr>
                            ))
                          : null}
                        {tab === 'setores'
                          ? sectorRows.map((r, index) => (
                              <tr
                                key={r.id}
                                role="button"
                                tabIndex={0}
                                className={listTableRowClasses.trNavigable}
                                onClick={() => openViewSector(r)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openViewSector(r);
                                  }
                                }}
                              >
                                <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                                  {formatCadastroListId(null, r.displayNumber ?? undefined)}
                                </td>
                                <td className={`${cadastroListClasses.tdTruncate} !pl-2 sm:!pl-3`}>
                                  <div className="flex items-center gap-3">
                                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ICONE_FUNDO.ANDAR}`}>
                                      <LayoutGrid className="h-4 w-4" />
                                    </span>
                                    <ListRowNavigableLabel className="block truncate">
                                      {r.name}
                                    </ListRowNavigableLabel>
                                  </div>
                                </td>
                                <td className={cadastroListClasses.tdCenter}>{r.code || '—'}</td>
                                <td className={cadastroListClasses.tdCenter}>
                                  <span className="block truncate">{r.buildingName}</span>
                                </td>
                                {showActions ? (
                                  <RowActionMenuCell
                                    isOpen={isRowMenuOpen(r.id)}
                                    onToggle={(e) =>
                                      toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)
                                    }
                                  />
                                ) : null}
                              </tr>
                            ))
                          : null}
                        {tab === 'locais'
                          ? placeRows.map((r, index) => (
                              <tr
                                key={r.id}
                                role="button"
                                tabIndex={0}
                                className={listTableRowClasses.trNavigable}
                                onClick={() => openViewPlace(r)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openViewPlace(r);
                                  }
                                }}
                              >
                                <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                                  {formatCadastroListId(null, r.displayNumber ?? undefined)}
                                </td>
                                <td className={`${cadastroListClasses.tdTruncate} !pl-2 sm:!pl-3`}>
                                  <div className="flex items-center gap-3">
                                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ICONE_FUNDO.LOCAL}`}>
                                      <MapPin className="h-4 w-4" />
                                    </span>
                                    <ListRowNavigableLabel className="block truncate">
                                      {r.name}
                                    </ListRowNavigableLabel>
                                  </div>
                                </td>
                                <td className={cadastroListClasses.tdCenter}>{r.code || '—'}</td>
                                <td className={cadastroListClasses.tdCenter}>
                                  <span className="block truncate">{r.sectorName}</span>
                                </td>
                                <td className={cadastroListClasses.tdCenter}>
                                  <span className="block truncate">{r.buildingName}</span>
                                </td>
                                {showActions ? (
                                  <RowActionMenuCell
                                    isOpen={isRowMenuOpen(r.id)}
                                    onToggle={(e) =>
                                      toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)
                                    }
                                  />
                                ) : null}
                              </tr>
                            ))
                          : null}
                        {tab === 'ativos'
                          ? assetRows.map((r, index) => (
                              <tr
                                key={r.id}
                                role="button"
                                tabIndex={0}
                                className={listTableRowClasses.trNavigable}
                                onClick={() => openViewAsset(r)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openViewAsset(r);
                                  }
                                }}
                              >
                                <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                                  {formatCadastroListId(null, r.displayNumber ?? undefined)}
                                </td>
                                <td className={`${cadastroListClasses.tdTruncate} !pl-2 sm:!pl-3`}>
                                  <div className="flex items-center gap-3">
                                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ICONE_FUNDO.ATIVO}`}>
                                      <Wrench className="h-4 w-4" />
                                    </span>
                                    <ListRowNavigableLabel className="block truncate">
                                      {r.name}
                                    </ListRowNavigableLabel>
                                  </div>
                                </td>
                                <td className={cadastroListClasses.tdCenter}>{r.code || '—'}</td>
                                <td className={cadastroListClasses.tdCenter}>{r.category || '—'}</td>
                                <td className={cadastroListClasses.tdTruncate}>
                                  <span className="block truncate text-sm text-gray-600 dark:text-gray-400">
                                    {r.buildingName} › {r.sectorName} › {r.placeName}
                                  </span>
                                </td>
                                {showActions ? (
                                  <RowActionMenuCell
                                    isOpen={isRowMenuOpen(r.id)}
                                    onToggle={(e) =>
                                      toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)
                                    }
                                  />
                                ) : null}
                              </tr>
                            ))
                          : null}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {rowActionMenu && rowForActionMenu ? (
                <RowActionMenuPortal
                  menu={rowActionMenu}
                  onClose={closeRowActionMenu}
                  onEdit={canEdit ? () => {
                    if (tab === 'predios') {
                      const row = buildingRows.find((x) => x.id === rowForActionMenu.id);
                      if (row) openEditBuilding(row);
                    } else if (tab === 'setores') {
                      const row = sectorRows.find((x) => x.id === rowForActionMenu.id);
                      if (row) openEditSector(row);
                    } else if (tab === 'locais') {
                      const row = placeRows.find((x) => x.id === rowForActionMenu.id);
                      if (row) openEditPlace(row);
                    } else {
                      const row = assetRows.find((x) => x.id === rowForActionMenu.id);
                      if (row) openEditAsset(row);
                    }
                  } : undefined}
                  onDelete={canDelete ? () =>
                    openDeleteForRow(
                      rowForActionMenu.id,
                      'name' in rowForActionMenu
                        ? String((rowForActionMenu as { name?: string }).name ?? '')
                        : ''
                    )
                   : undefined}
                  extraItems={
                    tab === 'ativos'
                      ? [
                          {
                            label: 'Ver QR / etiqueta',
                            icon: <QrCode className="h-4 w-4" />,
                            onClick: () => {
                              void openQr(rowForActionMenu.id);
                              closeRowActionMenu();
                            }
                          },
                          {
                            label: 'Baixar etiqueta PDF',
                            icon: <Printer className="h-4 w-4" />,
                            onClick: () => {
                              openLabelPicker([rowForActionMenu.id]);
                              closeRowActionMenu();
                            }
                          }
                        ]
                      : tab === 'predios'
                        ? [
                            {
                              label: 'Ficha do imóvel',
                              icon: <FileText className="h-4 w-4" />,
                              onClick: () => {
                                setFichaBuildingId(rowForActionMenu.id);
                                closeRowActionMenu();
                              }
                            },
                            {
                              label: 'QR para encerrar OS',
                              icon: <QrCode className="h-4 w-4" />,
                              onClick: () => {
                                void openBuildingCloseQr(rowForActionMenu.id);
                                closeRowActionMenu();
                              }
                            },
                            ...(estruturaPerm.canEdit
                              ? [
                                  {
                                    label: 'Ligar à unidade',
                                    icon: <Link2 className="h-4 w-4" />,
                                    onClick: () => {
                                      setLigarPredio({
                                        id: rowForActionMenu.id,
                                        name: String((rowForActionMenu as { name?: string }).name ?? '')
                                      });
                                      closeRowActionMenu();
                                    }
                                  }
                                ]
                              : [])
                          ]
                        : []
                  }
                />
              ) : null}
            </CardContent>
          </Card>
          ) : null}
        </PageStack>

        <LigarPredioUnidadeModal predio={ligarPredio} onClose={() => setLigarPredio(null)} />

        {showForm ? (
          <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" onClick={requestCloseForm} />
            <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-gray-800">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  {formTitle}
                </h2>
                <button
                  type="button"
                  onClick={requestCloseForm}
                  className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSubmit} className="space-y-4 p-6">
                {tab === 'predios' ? (
                  <>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Nome *
                      </label>
                      <input
                        value={buildingForm.name}
                        onChange={(e) =>
                          setBuildingForm((s) => ({ ...s, name: e.target.value }))
                        }
                        placeholder="Ex.: Sede Administrativa"
                        className={FORM_FIELD_INPUT_CLS}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Código
                      </label>
                      <input
                        value={buildingForm.code}
                        onChange={(e) =>
                          setBuildingForm((s) => ({ ...s, code: e.target.value }))
                        }
                        placeholder="Ex.: SEDE"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Tipo do imóvel
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.propertyType}
                          onChange={(v) => setBuildingForm((s) => ({ ...s, propertyType: v }))}
                          options={[
                            { value: 'OWNED', label: 'Próprio' },
                            { value: 'RENTED', label: 'Alugado' },
                            { value: 'LOANED', label: 'Cedido' },
                            { value: 'OTHER', label: 'Outro' }
                          ]}
                          placeholder="Selecione o tipo"
                          emptyOptionLabel="Não informado"
                          allowEmpty
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Área construída (m²)
                        </label>
                        <input
                          inputMode="decimal"
                          value={buildingForm.areaM2}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, areaM2: e.target.value }))}
                          placeholder="Ex.: 1250,50"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">CEP</label>
                        <input
                          value={buildingForm.postalCode}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, postalCode: e.target.value }))}
                          placeholder="00000-000"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Logradouro
                        </label>
                        <input
                          value={buildingForm.street}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, street: e.target.value }))}
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Número</label>
                        <input
                          value={buildingForm.streetNumber}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, streetNumber: e.target.value }))}
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Complemento
                        </label>
                        <input
                          value={buildingForm.complement}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, complement: e.target.value }))}
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Bairro</label>
                        <input
                          value={buildingForm.district}
                          onChange={(e) => setBuildingForm((s) => ({ ...s, district: e.target.value }))}
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="col-span-2">
                          <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                            Cidade
                          </label>
                          <input
                            value={buildingForm.city}
                            onChange={(e) => setBuildingForm((s) => ({ ...s, city: e.target.value }))}
                            className={FORM_FIELD_INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">UF</label>
                          <input
                            maxLength={2}
                            value={buildingForm.state}
                            onChange={(e) => setBuildingForm((s) => ({ ...s, state: e.target.value.toUpperCase() }))}
                            placeholder="RN"
                            className={FORM_FIELD_INPUT_CLS}
                          />
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Endereço (texto livre)
                      </label>
                      <input
                        value={buildingForm.address}
                        onChange={(e) =>
                          setBuildingForm((s) => ({ ...s, address: e.target.value }))
                        }
                        placeholder="Rua, número, cidade"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Latitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          inputMode="decimal"
                          value={buildingForm.latitude}
                          onChange={(e) =>
                            setBuildingForm((s) => ({ ...s, latitude: e.target.value }))
                          }
                          placeholder="-23.55"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Longitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          inputMode="decimal"
                          value={buildingForm.longitude}
                          onChange={(e) =>
                            setBuildingForm((s) => ({ ...s, longitude: e.target.value }))
                          }
                          placeholder="-46.63"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Responsável (nome de contato)
                        </label>
                        <input
                          value={buildingForm.responsibleName}
                          onChange={(e) =>
                            setBuildingForm((s) => ({ ...s, responsibleName: e.target.value }))
                          }
                          placeholder="Nome de quem responde pela localidade"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Telefone
                        </label>
                        <input
                          type="tel"
                          value={buildingForm.phone}
                          onChange={(e) =>
                            setBuildingForm((s) => ({ ...s, phone: formatPhoneBR(e.target.value) }))
                          }
                          placeholder="(00) 00000-0000"
                          maxLength={15}
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          E-mail
                        </label>
                        <input
                          type="email"
                          value={buildingForm.email}
                          onChange={(e) =>
                            setBuildingForm((s) => ({ ...s, email: e.target.value }))
                          }
                          placeholder="contato@localidade.gov.br"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Preposto da localidade
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.prepostoUserId}
                          onChange={(v) =>
                            setBuildingForm((s) => ({ ...s, prepostoUserId: v }))
                          }
                          options={personOptions}
                          placeholder="Selecione o preposto"
                          emptyOptionLabel="Nenhum"
                          allowEmpty
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Gestor de facilities
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.managerUserId}
                          onChange={(v) =>
                            setBuildingForm((s) => ({ ...s, managerUserId: v }))
                          }
                          options={personOptions}
                          placeholder="Selecione o gestor"
                          emptyOptionLabel="Nenhum"
                          allowEmpty
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Responsável da localidade
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.responsibleUserId}
                          onChange={(v) =>
                            setBuildingForm((s) => ({ ...s, responsibleUserId: v }))
                          }
                          options={personOptions}
                          placeholder="Selecione o responsável"
                          emptyOptionLabel="Nenhum"
                          allowEmpty
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Fiscal da localidade
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.fiscalUserId}
                          onChange={(v) =>
                            setBuildingForm((s) => ({ ...s, fiscalUserId: v }))
                          }
                          options={personOptions}
                          placeholder="Selecione o fiscal"
                          emptyOptionLabel="Nenhum"
                          allowEmpty
                        />
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          Só este fiscal (ou um administrador) atesta o faturamento no encerramento.
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Unidade organizacional (centro de custo)
                        </label>
                        <StringSingleSelectDropdown
                          value={buildingForm.costCenterId}
                          onChange={(v) =>
                            setBuildingForm((s) => ({ ...s, costCenterId: v }))
                          }
                          options={costCenterOptions}
                          placeholder="Selecione o centro de custo"
                          emptyOptionLabel="Nenhum"
                          allowEmpty
                        />
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          Os chamados deste prédio aparecem no filtro por este centro de custo.
                        </p>
                      </div>
                    </div>
                  </>
                ) : null}

                {tab === 'setores' ? (
                  <>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Prédio *
                      </label>
                      <StringSingleSelectDropdown
                        value={sectorForm.buildingId}
                        onChange={(v) => setSectorForm((s) => ({ ...s, buildingId: v }))}
                        options={buildingSelectOptions}
                        placeholder="Selecione o prédio"
                        emptyOptionLabel="Selecione o prédio"
                        allowEmpty
                        disabled={Boolean(editingId)}
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Nome *
                      </label>
                      <input
                        value={sectorForm.name}
                        onChange={(e) => setSectorForm((s) => ({ ...s, name: e.target.value }))}
                        placeholder="Ex.: Manutenção"
                        className={FORM_FIELD_INPUT_CLS}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Código
                      </label>
                      <input
                        value={sectorForm.code}
                        onChange={(e) => setSectorForm((s) => ({ ...s, code: e.target.value }))}
                        placeholder="Ex.: MAN"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                  </>
                ) : null}

                {tab === 'locais' ? (
                  <>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Andar *
                      </label>
                      <StringSingleSelectDropdown
                        value={placeForm.sectorId}
                        onChange={(v) => setPlaceForm((s) => ({ ...s, sectorId: v }))}
                        options={sectorSelectOptions}
                        placeholder="Selecione o andar"
                        emptyOptionLabel="Selecione o andar"
                        allowEmpty
                        disabled={Boolean(editingId)}
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Nome *
                      </label>
                      <input
                        value={placeForm.name}
                        onChange={(e) => setPlaceForm((s) => ({ ...s, name: e.target.value }))}
                        placeholder="Ex.: Casa de bombas"
                        className={FORM_FIELD_INPUT_CLS}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Código
                      </label>
                      <input
                        value={placeForm.code}
                        onChange={(e) => setPlaceForm((s) => ({ ...s, code: e.target.value }))}
                        placeholder="Ex.: CB-01"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                  </>
                ) : null}

                {tab === 'ativos' ? (
                  <>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Local *
                      </label>
                      <StringSingleSelectDropdown
                        value={assetForm.placeId}
                        onChange={(v) => setAssetForm((s) => ({ ...s, placeId: v }))}
                        options={placeSelectOptions}
                        placeholder="Selecione o local"
                        emptyOptionLabel="Selecione o local"
                        allowEmpty
                        disabled={Boolean(editingId)}
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Nome *
                      </label>
                      <input
                        value={assetForm.name}
                        onChange={(e) => setAssetForm((s) => ({ ...s, name: e.target.value }))}
                        placeholder="Ex.: Ar-condicionado receptivo"
                        className={FORM_FIELD_INPUT_CLS}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Código / patrimônio
                      </label>
                      <input
                        value={assetForm.code}
                        onChange={(e) => setAssetForm((s) => ({ ...s, code: e.target.value }))}
                        placeholder="Ex.: PAT-00123"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Categoria
                      </label>
                      <input
                        value={assetForm.category}
                        onChange={(e) =>
                          setAssetForm((s) => ({ ...s, category: e.target.value }))
                        }
                        placeholder="Ex.: Climatização"
                        className={FORM_FIELD_INPUT_CLS}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Número de série
                        </label>
                        <input
                          value={assetForm.serialNumber}
                          onChange={(e) =>
                            setAssetForm((s) => ({ ...s, serialNumber: e.target.value }))
                          }
                          placeholder="Ex.: SN-000123"
                          className={FORM_FIELD_INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Fim da garantia
                        </label>
                        <DatePickerField
                          value={assetForm.warrantyEndsAt}
                          onChange={(v) =>
                            setAssetForm((s) => ({ ...s, warrantyEndsAt: v }))
                          }
                          noFocusRing
                          aria-label="Fim da garantia"
                        />
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          O sino avisa 30 dias antes e quando vencer.
                        </p>
                      </div>
                    </div>
                  </>
                ) : null}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={requestCloseForm}
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    Salvar
                  </button>
                </div>
              </form>
            </div>
          </AppModalOverlay>
        ) : null}

        {viewing ? (
          <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" onClick={() => setViewing(null)} />
            <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-gray-800">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  {viewing.kind === 'predios'
                    ? 'Detalhes do Prédio'
                    : viewing.kind === 'setores'
                      ? 'Detalhes do Andar'
                      : viewing.kind === 'locais'
                        ? 'Detalhes do Local'
                        : 'Detalhes do Ativo'}
                </h2>
                <button
                  type="button"
                  onClick={() => setViewing(null)}
                  className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="space-y-4 p-6">
                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Nome
                  </p>
                  <p className="text-sm text-gray-900 dark:text-gray-100">{viewing.row.name}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Código
                  </p>
                  <p className="text-sm text-gray-900 dark:text-gray-100">
                    {viewing.row.code || '—'}
                  </p>
                </div>
                {viewing.kind === 'predios' ? (
                  <>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Endereço
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.address || '—'}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Coordenadas
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.latitude != null && viewing.row.longitude != null
                          ? `${viewing.row.latitude}, ${viewing.row.longitude}`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Responsável
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.responsibleName || '—'}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          Telefone
                        </p>
                        <p className="text-sm text-gray-900 dark:text-gray-100">
                          {displayPhoneBR(viewing.row.phone) || '—'}
                        </p>
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          E-mail
                        </p>
                        <p className="break-all text-sm text-gray-900 dark:text-gray-100">
                          {viewing.row.email || '—'}
                        </p>
                      </div>
                    </div>
                  </>
                ) : null}
                {viewing.kind === 'setores' ? (
                  <div>
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Prédio
                    </p>
                    <p className="text-sm text-gray-900 dark:text-gray-100">
                      {viewing.row.buildingName}
                    </p>
                  </div>
                ) : null}
                {viewing.kind === 'locais' ? (
                  <>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Andar
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.sectorName}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Prédio
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.buildingName}
                      </p>
                    </div>
                  </>
                ) : null}
                {viewing.kind === 'ativos' ? (
                  <>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Categoria
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.category || '—'}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Número de série
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.serialNumber || '—'}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Garantia
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.warrantyEndsAt
                          ? new Date(viewing.row.warrantyEndsAt).toLocaleDateString('pt-BR')
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Local
                      </p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        {viewing.row.buildingName} › {viewing.row.sectorName} ›{' '}
                        {viewing.row.placeName}
                      </p>
                    </div>
                  </>
                ) : null}
                <div className="flex justify-end gap-2 pt-2">
                  {viewing.kind === 'ativos' ? (
                    <button
                      type="button"
                      onClick={() => {
                        const id = viewing.row.id;
                        setViewing(null);
                        void openQr(id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                    >
                      <QrCode className="h-4 w-4" />
                      QR / etiqueta
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setViewing(null)}
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          </AppModalOverlay>
        ) : null}

        {deleteTarget ? (
          <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" onClick={() => setDeleteTarget(null)} />
            <div className="relative mx-4 w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/30">
                <AlertCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
              </div>
              <h3 className="mb-2 text-center text-lg font-semibold text-gray-900 dark:text-gray-100">
                Excluir {deleteTarget.name}?
              </h3>
              <p className="mb-6 text-center text-sm text-gray-600 dark:text-gray-400">
                {deleteTarget.kind === 'predios'
                  ? 'Andares, locais e ativos vinculados também serão removidos.'
                  : deleteTarget.kind === 'setores'
                    ? 'Locais e ativos vinculados também serão removidos.'
                    : deleteTarget.kind === 'locais'
                      ? 'Ativos vinculados também serão removidos.'
                      : 'Esta ação não pode ser desfeita.'}
              </p>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 dark:bg-gray-700 dark:text-gray-200"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(deleteTarget)}
                  className="rounded-lg bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deleteMutation.isPending ? 'Excluindo...' : 'Excluir'}
                </button>
              </div>
            </div>
          </AppModalOverlay>
        ) : null}

        {formConfirmUi}

        <GestaoOsAssetQrLabelsPickerModal
          isOpen={labelPickerOpen}
          onClose={() => setLabelPickerOpen(false)}
          assets={assetRows}
          initialSelectedIds={labelPickerInitialIds}
          downloading={printingLabels}
          onConfirm={(picks) => void downloadLabelsPdf(picks)}
        />

        <Modal
          isOpen={Boolean(qrPreview)}
          onClose={() => setQrPreview(null)}
          title={qrPreview ? `Etiqueta — ${qrPreview.name}` : 'Etiqueta QR'}
        >
          {qrPreview ? (
            <div className="space-y-4">
              <p className="text-center text-sm text-gray-600 dark:text-gray-300">
                Modelo para imprimir e colar no ativo. O QR abre o chamado em Meus Chamados.
              </p>
              <GestaoOsAssetQrLabel
                label={qrPreview}
                companyName={logoAlt}
                logoSrc={printLogoSrc}
              />
              <div className="flex flex-wrap justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300">
                  Qtd
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={qrPreviewQty}
                    onChange={(e) =>
                      setQrPreviewQty(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className={`${FORM_FIELD_INPUT_CLS} h-10 w-16 px-2 text-center tabular-nums`}
                  />
                </label>
                <button
                  type="button"
                  disabled={printingLabels}
                  onClick={() => void downloadSingleLabelPdf(qrPreview, qrPreviewQty)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  {printingLabels ? 'Gerando PDF…' : 'Baixar PDF'}
                </button>
                <a
                  href={qrPreview.dataUrl}
                  download={`qr-${qrPreview.name.replace(/\s+/g, '-').toLowerCase()}.png`}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium dark:border-gray-600"
                >
                  Baixar PNG
                </a>
                <button
                  type="button"
                  onClick={() => void regenerateQr(qrPreview.assetId)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium dark:border-gray-600"
                >
                  Regenerar QR
                </button>
              </div>
            </div>
          ) : null}
        </Modal>

        <Modal
          isOpen={Boolean(buildingCloseQr)}
          onClose={() => setBuildingCloseQr(null)}
          title={buildingCloseQr ? `QR de encerrar — ${buildingCloseQr.name}` : 'QR de encerrar'}
        >
          {buildingCloseQr ? (
            <div className="space-y-4 text-center">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                O técnico lê este QR no app para concluir a OS na localidade.
              </p>
              <img
                src={buildingCloseQr.dataUrl}
                alt="QR de encerramento"
                className="mx-auto h-56 w-56 rounded-lg border border-gray-200 bg-white p-2 dark:border-gray-700"
              />
              <p className="break-all font-mono text-xs text-gray-500">{buildingCloseQr.payload}</p>
              <a
                href={buildingCloseQr.dataUrl}
                download={`qr-encerrar-${buildingCloseQr.name.replace(/\s+/g, '-').toLowerCase()}.png`}
                className="inline-flex rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Baixar PNG
              </a>
            </div>
          ) : null}
        </Modal>
        {fichaBuildingId ? (
          <GestaoOsBuildingFichaModal
            buildingId={fichaBuildingId}
            canEdit={canEdit}
            onClose={() => setFichaBuildingId(null)}
          />
        ) : null}
      </MainLayout>
    </ProtectedRoute>
  );
}
