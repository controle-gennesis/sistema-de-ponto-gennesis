'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Columns3,
  FileImage,
  MapPin,
  Download,
  Plus,
  Images,
  ImagePlus,
  X,
} from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { SkeletonBone } from '@/components/ui/PageSkeleton';
import { EsqueletoRelatorio } from './EsqueletoRelatorio';
import { Card, CardHeader } from '@/components/ui/Card';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useBreadcrumbEntity } from '@/hooks/useBreadcrumbEntity';

/* ──────────────────────────────────────────── tipos ── */
interface FotoItem {
  id: string;
  src: string | null;
  titulo: string;
  desc: string;
}

interface CamposData {
  contrato: string;
  os: string;
  unidade: string;
  tipo: string;
  solicitante: string;
  os2: string;
  lote: string;
  descricao?: string;
  /** Solicitação Emergencial (SE); vazio sai como N/A. */
  se?: string;
  /** Fotos por linha, na tela e no PDF. */
  colunas?: number;
}

interface RelatorioData {
  campos: CamposData;
  logo: string | null;
  croqui: string | null;
  localizacao: string | null;
  fotos: FotoItem[];
}

interface Contract {
  id: string;
  name: string;
  number: string;
}

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target!.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Cada opção de colunas: fotos por página, altura da imagem no PDF (mm) e a grade na tela. */
const LAYOUTS_DE_FOTOS = {
  1: { porPagina: 2, imgH: 112, grade: 'mx-auto w-full max-w-4xl grid-cols-1' },
  2: { porPagina: 6, imgH: 60, grade: 'grid-cols-1 sm:grid-cols-2' },
  3: { porPagina: 12, imgH: 45, grade: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' },
} as const;
type Colunas = keyof typeof LAYOUTS_DE_FOTOS;
const colunasDe = (n?: number): Colunas => (n === 1 || n === 3 ? n : 2);

/** Como as células do orçamento: sem borda, o texto direto no quadro; o fundo só muda ao passar o mouse. */
const inputFotoClasse =
  'block w-full border-0 bg-transparent px-3 py-3 text-left text-sm text-gray-900 outline-none ring-0 transition-colors ' +
  'placeholder:text-gray-400 hover:bg-gray-50 focus:outline-none focus:ring-0 ' +
  'dark:text-gray-100 dark:placeholder:text-gray-500 dark:hover:bg-gray-700/40';

/** Os três pontos que "correm" enquanto salva. */
function Reticencias() {
  const [pontos, setPontos] = useState(1);
  useEffect(() => {
    const id = window.setInterval(() => setPontos((n) => (n % 3) + 1), 300);
    return () => window.clearInterval(id);
  }, []);
  return <span className="inline-block w-5 text-left">{'.'.repeat(pontos)}</span>;
}

export default function RelatorioFotograficoEditorPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const rawId = params?.contractId;
  const rawRelId = params?.relatorioId;
  const contractId = typeof rawId === 'string' ? rawId : Array.isArray(rawId) ? rawId[0] ?? '' : '';
  const relatorioId = typeof rawRelId === 'string' ? rawRelId : Array.isArray(rawRelId) ? rawRelId[0] ?? '' : '';

  const [campos, setCampos] = useState<CamposData>({
    contrato: 'XXXXXXXX',
    os: 'XXXXXXXXX',
    unidade: 'XXXXXXXXXX',
    tipo: 'XXXXXXXXXX',
    solicitante: 'XXXXXXX',
    os2: 'XXX',
    lote: 'XXX',
  });
  const [logo, setLogo] = useState<string | null>(null);
  const [croqui, setCroqui] = useState<string | null>(null);
  const [localizacao, setLocalizacao] = useState<string | null>(null);
  const [fotos, setFotos] = useState<FotoItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const inputLoteFotosRef = useRef<HTMLInputElement>(null);
  const [barraPronta, setBarraPronta] = useState(false);


  useEffect(() => {
    const style = document.createElement('style');
    style.id = 'relatorio-print-css';
    style.textContent = `
      @media print {
        @page { size: A4 portrait; margin: 0 0 18mm 0; }
        /* Não ocultar todos os filhos do body: isso escondia também o próprio relatório
           por ele estar dentro da árvore principal da página, gerando preview em branco. */
        #relatorio-print-root { display: block !important; }
        .relatorio-page-header { display: none !important; }
        .relatorio-toolbar { display: none !important; }
        .relatorio-add-foto-btn { display: none !important; }
        .relatorio-add-foto-slot { display: none !important; }
        .relatorio-foto-remover { display: none !important; }
        .relatorio-bloco-remover { display: none !important; }
        .relatorio-logo-remover { display: none !important; }
        .relatorio-capa { padding: 6mm 10mm 4mm !important; margin: 0 !important; width: 100% !important;
          print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
        .relatorio-primeira-folha { width: auto !important; margin: 0 10mm !important; padding: 4mm 0 6mm !important;
          border: none !important; border-radius: 0 !important; page-break-after: always !important; }
        .relatorio-primeira-folha--empty { display: none !important; }
        .relatorio-grupo-pagina { page-break-before: always !important; padding: 20mm 10mm 0 !important; }
        .relatorio-grupo-pagina--first { page-break-before: auto !important; }
        .relatorio-grade { gap: 4mm 4mm !important; grid-template-columns: repeat(var(--rel-colunas, 2), 1fr) !important; }
        .relatorio-foto-card { page-break-inside: avoid !important; border: 1px solid #bbb !important; border-radius: 0 !important; }
        .relatorio-foto-area { height: 48mm !important; aspect-ratio: unset !important; }
        .relatorio-bloco-img-area { height: 55mm !important; }
        .relatorio-placeholder { display: none !important; }
        .relatorio-numero-foto { print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
        input[type="file"] { display: none !important; }
        .relatorio-foto-input { display: none !important; }
      }
    `;
    document.head.appendChild(style);
    return () => {
      document.getElementById('relatorio-print-css')?.remove();
    };
  }, []);

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  // A barra de baixo começa onde o menu lateral termina (aberto ou recolhido), como em Orçamentos.
  useEffect(() => {
    setBarraPronta(true);
    const root = document.documentElement;
    let observado: Element | null = null;
    const ro = new ResizeObserver(() => medir());
    function medir() {
      const menu = document.querySelector('[data-app-sidebar]');
      if (menu && menu !== observado) {
        observado = menu;
        ro.observe(menu);
      }
      const w = menu?.getBoundingClientRect().width;
      if (w) root.style.setProperty('--rel-barra-left', `${Math.round(w)}px`);
    }
    medir();
    // O menu só aparece depois que o usuário carrega.
    const tentativa = window.setTimeout(medir, 600);
    window.addEventListener('resize', medir);
    return () => {
      window.clearTimeout(tentativa);
      window.removeEventListener('resize', medir);
      ro.disconnect();
      root.style.removeProperty('--rel-barra-left');
    };
  }, [loadingUser]);

  const { data: contractData, isLoading: loadingContract } = useQuery({
    queryKey: ['contract', contractId],
    queryFn: async () => (await api.get(`/contracts/${contractId}`)).data,
    enabled: !!contractId,
  });
  const contract = contractData?.data as Contract | undefined;

  // Título do relatório (vem do índice do contrato) — usado no cabeçalho e no breadcrumb.
  const { data: indiceData } = useQuery({
    queryKey: ['relatorios-fotograficos', contractId],
    queryFn: async () => (await api.get(`/relatorios-fotograficos/${contractId}`)).data,
    enabled: !!contractId,
  });
  const entradaDoIndice = ((indiceData?.data ?? []) as Array<{ id: string; titulo: string; finalizadoEm?: string }>).find(
    (r) => r.id === relatorioId,
  );
  const tituloRelatorio = entradaDoIndice?.titulo ?? '';
  const finalizado = Boolean(entradaDoIndice?.finalizadoEm);
  const finalizarMutation = useMutation({
    mutationFn: async (marcar: boolean) =>
      api.post(`/relatorios-fotograficos/${contractId}/${relatorioId}/finalizar`, { finalizado: marcar }),
    onSuccess: async (_r, marcar) => {
      await queryClient.invalidateQueries({ queryKey: ['relatorios-fotograficos'] });
      toast.success(marcar ? 'Relatório finalizado.' : 'Relatório reaberto.');
    },
    onError: () => toast.error('Não foi possível atualizar o status do relatório.'),
  });

  useBreadcrumbEntity(
    tituloRelatorio && contractId && relatorioId
      ? { label: tituloRelatorio, href: `/ponto/relatorios-fotograficos/${contractId}/${relatorioId}` }
      : null,
  );

  const { data: relatorioResponse, isLoading: loadingRelatorio } = useQuery({
    queryKey: ['relatorio-fotografico', contractId, relatorioId],
    queryFn: async () => {
      const res = await api.get(`/relatorios-fotograficos/${contractId}/${relatorioId}`);
      return res.data;
    },
    enabled: !!contractId && !!relatorioId,
  } as Parameters<typeof useQuery>[0]);

  useEffect(() => {
    const d = (relatorioResponse as { data?: RelatorioData } | undefined)?.data;
    // Com alteração pendente, a resposta do servidor não passa por cima do que está na tela.
    if (!d || dirtyRef.current) return;
    if (d.campos) setCampos(d.campos);
    setLogo(d.logo ?? null);
    setCroqui(d.croqui ?? null);
    setLocalizacao(d.localizacao ?? null);
    setFotos(Array.isArray(d.fotos) ? d.fotos : []);
    setDirty(false);
  }, [relatorioResponse]);

  // O que está na tela agora e se falta salvar, para o salvamento automático.
  const dadosRef = useRef<RelatorioData>({ campos, logo, croqui, localizacao, fotos });
  dadosRef.current = { campos, logo, croqui, localizacao, fotos };
  dirtyRef.current = dirty;
  const carregado = !!(relatorioResponse as { data?: RelatorioData } | undefined)?.data;
  const carregadoRef = useRef(carregado);
  carregadoRef.current = carregado;
  /** Versão que o servidor recusou: não insiste nela sozinho. */
  const falhouRef = useRef<RelatorioData | null>(null);

  const mesmaVersao = (a: RelatorioData, b: RelatorioData) =>
    a.campos === b.campos && a.logo === b.logo && a.croqui === b.croqui && a.localizacao === b.localizacao && a.fotos === b.fotos;

  const saveMutation = useMutation({
    mutationFn: async (data: RelatorioData) => {
      // Espera mínima para o "Salvando..." dar para ver mesmo quando o servidor responde na hora.
      await Promise.all([
        api.put(`/relatorios-fotograficos/${contractId}/${relatorioId}`, { data }),
        new Promise((resolve) => window.setTimeout(resolve, 900)),
      ]);
    },
    onSuccess: async (_resposta, data) => {
      falhouRef.current = null;
      // Se algo mudou enquanto salvava, continua pendente e é salvo em seguida.
      if (mesmaVersao(data, dadosRef.current)) {
        dirtyRef.current = false;
        setDirty(false);
      }
      queryClient.setQueryData(['relatorio-fotografico', contractId, relatorioId], (antes: unknown) => ({
        ...((antes as object) ?? {}),
        data,
      }));
      await queryClient.invalidateQueries({ queryKey: ['relatorios-fotograficos'] });
    },
    onError: (_erro, data) => {
      falhouRef.current = data;
      toast.error('Erro ao salvar.');
    },
  });

  const handleSave = useCallback(() => {
    if (!saveMutation.isPending) saveMutation.mutate(dadosRef.current);
  }, [saveMutation]);

  // Salva sozinho pouco depois da última alteração, como no orçamento.
  useEffect(() => {
    if (!dirty || !carregado || saveMutation.isPending) return;
    if (falhouRef.current && mesmaVersao(falhouRef.current, dadosRef.current)) return;
    const id = window.setTimeout(() => saveMutation.mutate(dadosRef.current), 1500);
    return () => window.clearTimeout(id);
  }, [dirty, carregado, campos, logo, croqui, localizacao, fotos, saveMutation.isPending]);

  // Ao fechar a aba com algo pendente, o navegador pergunta; ao trocar de tela, salva antes de sair.
  useEffect(() => {
    const antesDeSair = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', antesDeSair);
    return () => {
      window.removeEventListener('beforeunload', antesDeSair);
      if (!dirtyRef.current || !carregadoRef.current) return;
      const data = dadosRef.current;
      queryClient.setQueryData(['relatorio-fotografico', contractId, relatorioId], (antes: unknown) => ({
        ...((antes as object) ?? {}),
        data,
      }));
      api
        .put(`/relatorios-fotograficos/${contractId}/${relatorioId}`, { data })
        .catch(() => toast.error('Não foi possível salvar o relatório.'));
    };
  }, [contractId, relatorioId, queryClient]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSave]);

  const mark = () => {
    dirtyRef.current = true;
    setDirty(true);
  };

  const setCampo = (key: keyof CamposData, val: string) => {
    setCampos((prev) => ({ ...prev, [key]: val }));
    mark();
  };

  const adicionarFoto = () => {
    setFotos((prev) => [...prev, { id: uid(), src: null, titulo: '', desc: '' }]);
    mark();
  };

  const removerFoto = (id: string) => {
    setFotos((prev) => prev.filter((f) => f.id !== id));
    mark();
  };

  const setFotoSrc = async (id: string, file: File) => {
    const src = await fileToBase64(file);
    setFotos((prev) => prev.map((f) => (f.id === id ? { ...f, src } : f)));
    mark();
  };

  const clearFotoSrc = (id: string) => {
    setFotos((prev) => prev.map((f) => (f.id === id ? { ...f, src: null } : f)));
    mark();
  };

  const setFotoTitulo = (id: string, titulo: string) => {
    setFotos((prev) => prev.map((f) => (f.id === id ? { ...f, titulo } : f)));
    mark();
  };

  const handleLoteFotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    const novas: FotoItem[] = await Promise.all(
      arr.map(async (file) => ({
        id: uid(),
        src: await fileToBase64(file),
        titulo: '',
        desc: '',
      }))
    );
    setFotos((prev) => [...prev, ...novas]);
    mark();
  };

  /** Ctrl+V com imagem na área de transferência: ocupa o primeiro espaço de foto vazio ou cria uma foto nova. */
  const colarImagens = async (arquivos: File[]) => {
    const novas = await Promise.all(arquivos.map((f) => fileToBase64(f)));
    setFotos((prev) => {
      const lista = [...prev];
      const restantes = [...novas];
      for (let i = 0; i < lista.length && restantes.length; i++) {
        if (!lista[i].src) lista[i] = { ...lista[i], src: restantes.shift()! };
      }
      for (const src of restantes) lista.push({ id: uid(), src, titulo: '', desc: '' });
      return lista;
    });
    mark();
    toast.success(arquivos.length === 1 ? 'Foto colada.' : `${arquivos.length} fotos coladas.`);
  };
  const colarImagensRef = useRef(colarImagens);
  colarImagensRef.current = colarImagens;

  useEffect(() => {
    const aoColar = (e: ClipboardEvent) => {
      const imagens = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (imagens.length === 0) return;
      // Se também há texto e o cursor está num campo, é um texto sendo colado: deixa seguir normal.
      const alvo = e.target as HTMLElement | null;
      const emCampo = !!alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable);
      if (emCampo && e.clipboardData?.getData('text/plain')) return;
      e.preventDefault();
      void colarImagensRef.current(imagens);
    };
    document.addEventListener('paste', aoColar);
    return () => document.removeEventListener('paste', aoColar);
  }, []);

  const handleImgChange = async (file: File | undefined, setter: (v: string | null) => void) => {
    if (!file) return;
    const src = await fileToBase64(file);
    setter(src);
    mark();
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const exportarPdfDireto = useCallback(async () => {
    const hasCover = !!croqui || !!localizacao;
    const fotosValidas = fotos.filter((f) => !!f.src);
    if (!hasCover && fotosValidas.length === 0) {
      toast.error('Não há conteúdo para exportar.');
      return;
    }

    setIsExportingPdf(true);
    try {
      const { default: jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const contentW = pageW - margin * 2;
      const drawImageContained = (src: string, x: number, y: number, w: number, h: number) => {
        const img = new Image();
        img.src = src;
        const iw = img.width || 1;
        const ih = img.height || 1;
        const ratio = Math.min(w / iw, h / ih);
        const rw = iw * ratio;
        const rh = ih * ratio;
        const rx = x + (w - rw) / 2;
        const ry = y + (h - rh) / 2;
        const format = src.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        pdf.addImage(src, format, rx, ry, rw, rh);
      };

      const generatedAt = new Date();
      const generatedAtLabel = generatedAt.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const headerTitleH = 8;
      // Um só espaçamento entre os blocos: faixa, dados, croqui, localização e fotos (mm).
      const espaco = 4;

      const drawHeader = () => {
        // Barra principal do título
        pdf.setFillColor(185, 28, 28);
        pdf.rect(margin, margin, contentW, headerTitleH, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        pdf.text('RELATÓRIO FOTOGRÁFICO', margin + contentW / 2, margin + 5.3, { align: 'center' });
        pdf.setTextColor(30, 30, 30);
      };

      const drawCoverBlock = (title: string, src: string | null, y: number, h: number) => {
        pdf.setDrawColor(200, 200, 200);
        pdf.setFillColor(245, 245, 245);
        pdf.rect(margin, y, contentW, 7, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.text(title, margin + contentW / 2, y + 4.5, { align: 'center' });
        pdf.setDrawColor(220, 220, 220);
        pdf.rect(margin, y + 7, contentW, h - 7, 'S');
        if (src) {
          drawImageContained(src, margin + 3, y + 10, contentW - 6, h - 13);
        }
      };

      // Marca no topo dos dados: o "G" da Gennesis seguido do resto do nome em texto.
      // O logo.png tem muita margem em volta; só a área do "G" é recortada. Se não carregar, sai sem a marca.
      const G = { x: 279, y: 245, w: 525, h: 593 };
      const logoEmpresa = new Image();
      logoEmpresa.src = '/logo.png';
      const marcaG = await logoEmpresa.decode().then(
        () => {
          const tela = document.createElement('canvas');
          tela.width = G.w;
          tela.height = G.h;
          const ctx = tela.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, G.w, G.h);
          ctx.drawImage(logoEmpresa, G.x, G.y, G.w, G.h, 0, 0, G.w, G.h);
          return tela.toDataURL('image/png');
        },
        () => null,
      );

      const drawDadosRelatorioPage = () => {
        drawHeader();
        let sectionTop = margin + headerTitleH + espaco;
        const sectionHeaderH = 7;
        if (marcaG) {
          const faixaH = 20;
          const gH = 15;
          const gW = (G.w / G.h) * gH;
          const nome = 'ENNESIS ENGENHARIA E CONSULTORIA';
          const vao = 0.8;
          pdf.setFont('times', 'bold');
          pdf.setFontSize(16);
          pdf.setTextColor(0, 0, 0);
          const inicio = margin + 3;
          pdf.setDrawColor(200, 200, 200);
          pdf.rect(margin, sectionTop, contentW, faixaH, 'S');
          pdf.addImage(marcaG, 'PNG', inicio, sectionTop + (faixaH - gH) / 2, gW, gH);
          pdf.text(nome, inicio + gW + vao, sectionTop + faixaH / 2 + 2.2);
          sectionTop += faixaH;
        }
        // Contrato: "número - nome". O.S.: "OS código", sem o número da pasta que vem depois do " - ".
        const contratoNome = campos.contrato?.trim() || contract?.name || '';
        const contratoNumero = contract?.number?.trim() || '';
        const osCodigo = (campos.os?.trim() || '').split(' - ')[0].replace(/^O\.?S\.?\s*/i, '');
        const rows: Array<{ label: string; value: string }> = [
          { label: 'CONTRATO Nº', value: [contratoNumero, contratoNome].filter(Boolean).join(' - ') },
          { label: 'ORDEM DE SERVIÇO Nº', value: osCodigo ? `OS ${osCodigo}` : '' },
          { label: 'SOLICITAÇÃO EMERGENCIAL (SE)', value: campos.se?.trim() || 'N/A' },
          { label: 'UNIDADE', value: campos.unidade?.trim() || '' },
          { label: 'DESCRIÇÃO', value: campos.descricao?.trim() || '' },
          { label: 'SOLICITANTE', value: campos.solicitante?.trim() || '' },
        ].filter((row) => row.value.length > 0);

        let y = sectionTop;
        const rowH = 9;
        // O título fica acima da descrição (ou do solicitante, quando não há descrição).
        const primeiraDaExecucao = rows.findIndex((r) => r.label === 'DESCRIÇÃO' || r.label === 'SOLICITANTE');
        // Dois quadros sem linhas por dentro: o do contrato (com O.S. e unidade) e o da execução (título e textos).
        let inicioDoQuadro = y;
        rows.forEach((r, i) => {
          if (i === primeiraDaExecucao) {
            inicioDoQuadro = y;
            const tituloExecucao = 'RELATÓRIO FOTOGRÁFICO DE EXECUÇÃO';
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8);
            pdf.setTextColor(65, 65, 65);
            pdf.text(tituloExecucao, margin + contentW / 2, y + 5, { align: 'center' });
            const tituloW = pdf.getTextWidth(tituloExecucao);
            pdf.setDrawColor(65, 65, 65);
            pdf.line(margin + (contentW - tituloW) / 2, y + 6, margin + (contentW + tituloW) / 2, y + 6);
            y += sectionHeaderH;
          }
          // "CAMPO: valor" numa célula só. A descrição continua nas linhas de baixo; os demais ficam em uma.
          const rotulo = `${r.label}: `;
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          const rotuloW = pdf.getTextWidth(rotulo);
          pdf.setFont('helvetica', 'normal');
          const primeira: string = pdf.splitTextToSize(r.value, contentW - 4 - rotuloW)[0] ?? '';
          const resto = r.value.slice(primeira.length).trim();
          const seguintes: string[] =
            r.label === 'DESCRIÇÃO' && resto ? pdf.splitTextToSize(resto, contentW - 4).slice(0, 7) : [];
          const altura = rowH + seguintes.length * 3.6;
          pdf.setFillColor(255, 255, 255);
          pdf.rect(margin, y, contentW, altura, 'F');
          // A unidade fica separada por uma linha em cima e outra embaixo (a de baixo é a borda do quadro).
          if (r.label === 'UNIDADE') {
            pdf.setDrawColor(220, 220, 220);
            pdf.line(margin, y, margin + contentW, y);
            pdf.line(margin, y + altura, margin + contentW, y + altura);
          }

          pdf.setFont('helvetica', 'bold');
          pdf.setTextColor(90, 90, 90);
          pdf.text(rotulo, margin + 2, y + 5.7);

          pdf.setFont('helvetica', 'normal');
          pdf.setTextColor(35, 35, 35);
          pdf.text(primeira, margin + 2 + rotuloW, y + 5.7);
          if (seguintes.length) pdf.text(seguintes, margin + 2, y + 5.7 + 3.6);
          y += altura;
          // No último campo de cada quadro, a borda em volta dele.
          if (i === primeiraDaExecucao - 1 || i === rows.length - 1) {
            pdf.setDrawColor(220, 220, 220);
            pdf.rect(margin, inicioDoQuadro, contentW, y - inicioDoQuadro, 'S');
          }
        });

        // Croqui + localização também na primeira página (abaixo dos dados).
        if (hasCover) {
          const coverStartY = y + espaco;
          const available = pageH - margin - coverStartY;
          const blockH = Math.max(36, Math.min(72, (available - espaco) / 2));
          // Só entra o bloco que tem imagem; sem croqui, a localização sobe para o lugar dele.
          [
            { titulo: 'CROQUI DA UNIDADE', src: croqui },
            { titulo: 'LOCALIZAÇÃO', src: localizacao },
          ]
            .filter((bloco) => !!bloco.src)
            .forEach((bloco, n) => drawCoverBlock(bloco.titulo, bloco.src, coverStartY + n * (blockH + espaco), blockH));
        }
      };

      // Página 1: sempre com os dados do relatório
      drawDadosRelatorioPage();

      if (fotosValidas.length > 0) {
        const colunas = colunasDe(campos.colunas);
        const { porPagina, imgH } = LAYOUTS_DE_FOTOS[colunas];
        const colW = (contentW - espaco * (colunas - 1)) / colunas;
        const startY = margin + headerTitleH + espaco;
        const headerH = 6;
        const titleBoxH = 7.2;
        const cardH = headerH + imgH + titleBoxH;

        for (let i = 0; i < fotosValidas.length; i += porPagina) {
          pdf.addPage();
          drawHeader();
          const pagina = fotosValidas.slice(i, i + porPagina);
          pagina.forEach((foto, idx) => {
            const row = Math.floor(idx / colunas);
            const col = idx % colunas;
            const x = margin + col * (colW + espaco);
            const y = startY + row * (cardH + espaco);
            const blockBottom = y + cardH;

            // Bloco único com bordas retas
            pdf.setDrawColor(210, 210, 210);
            pdf.rect(x, y, colW, cardH, 'S');

            // Faixa do título da foto no mesmo estilo do "CROQUI DA UNIDADE"
            // (cinza claro + texto escuro), mantendo bordas retas.
            pdf.setDrawColor(210, 210, 210);
            pdf.setFillColor(245, 245, 245);
            pdf.rect(x, y, colW, headerH, 'FD');
            pdf.setTextColor(55, 55, 55);
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7);
            pdf.text(`FOTO ${String(i + idx + 1).padStart(2, '0')}`, x + colW / 2, y + 3.95, { align: 'center' });
            pdf.setTextColor(30, 30, 30);

            // Separadores internos (sem gaps entre seções)
            const imgTop = y + headerH;
            const titleTop = imgTop + imgH;
            pdf.setDrawColor(210, 210, 210);
            pdf.line(x, imgTop, x + colW, imgTop);
            pdf.line(x, titleTop, x + colW, titleTop);

            drawImageContained(foto.src!, x + 1.5, imgTop + 1.5, colW - 3, imgH - 3);

            const txtY = titleTop;
            const titulo = (foto.titulo || '').trim();
            const boxPadX = 2;
            const boxW = colW;
            const titleLabelX = x + boxPadX;
            const labelGap = 1.2;

            // Título (dentro do bloco único)
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7);
            pdf.setTextColor(120, 120, 120);
            const titleLabel = 'Título:';
            const titleValueX = titleLabelX + pdf.getTextWidth(titleLabel) + labelGap;
            pdf.text(titleLabel, titleLabelX, txtY + 4.6);
            pdf.setTextColor(30, 30, 30);
            pdf.setFont('helvetica', 'normal');
            if (titulo) {
              const tituloOneLine = pdf
                .splitTextToSize(titulo, boxW - (titleValueX - x) - boxPadX)
                .slice(0, 1);
              pdf.text(tituloOneLine, titleValueX, txtY + 4.6);
            }
          });
        }
      }

      // Rodapé institucional com paginação em todas as páginas
      const totalPages = pdf.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        pdf.setPage(p);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.2);
        pdf.setTextColor(120, 120, 120);
        pdf.text('Relatório Fotográfico', margin, pageH - 5.3);
        pdf.text(`Página ${p} de ${totalPages}`, margin + contentW, pageH - 5.3, { align: 'right' });
      }

      const safeContract = (contract?.name || 'Relatorio').replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `Relatorio_Fotografico_${safeContract}_${new Date().toISOString().slice(0, 10)}.pdf`;
      pdf.save(fileName);
      toast.success('PDF exportado com sucesso!');
    } catch (error) {
      console.error('Falha ao exportar PDF do relatório:', error);
      toast.error('Não foi possível exportar o PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  }, [contract?.name, contract?.number, campos, croqui, localizacao, fotos]);

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  // Enquanto o usuário carrega, o menu já aparece com o esqueleto da tela.
  if (!contractId || !relatorioId || loadingUser) {
    return (
      <MainLayout userRole="EMPLOYEE" userName="" onLogout={handleLogout}>
        <PageStack className="w-full min-w-0 max-w-[100%]">
          <div className="flex flex-col items-center gap-3" aria-hidden>
            <SkeletonBone className="h-8 w-56" />
            <SkeletonBone className="h-4 w-40" />
          </div>
          <EsqueletoRelatorio />
        </PageStack>
      </MainLayout>
    );
  }

  const colunas = colunasDe(campos.colunas);
  const { porPagina: fotosPorPagina, grade } = LAYOUTS_DE_FOTOS[colunas];
  const gruposPagina: FotoItem[][] = [];
  if (!loadingRelatorio) {
    for (let i = 0; i < fotos.length; i += fotosPorPagina) {
      gruposPagina.push(fotos.slice(i, i + fotosPorPagina));
    }
  }
  const gruposRender: { fotos: FotoItem[]; showAddSlot: boolean }[] = gruposPagina.map((grupo) => ({
    fotos: grupo,
    showAddSlot: false,
  }));
  const hasCoverContent = !!croqui || !!localizacao;
  if (gruposRender.length === 0) {
    gruposRender.push({ fotos: [], showAddSlot: true });
  } else if (fotos.length % fotosPorPagina === 0) {
    gruposRender.push({ fotos: [], showAddSlot: true });
  } else {
    gruposRender[gruposRender.length - 1].showAddSlot = true;
  }

  return (
    <ProtectedRoute route="/ponto/relatorios-fotograficos" contractId={contractId}>
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <PageStack className="relatorio-com-barra w-full min-w-0 max-w-[100%]">
            <ListPageHeader
              title={tituloRelatorio || 'Relatório fotográfico'}
              description={
                loadingContract
                  ? 'Carregando contrato…'
                  : [contract?.name, campos.os && campos.os !== 'XXXXXXXXX' ? `O.S. ${campos.os}` : '']
                      .filter(Boolean)
                      .join(' · ') || 'Relatório Fotográfico'
              }
            />

            {loadingRelatorio ? (
              <EsqueletoRelatorio />
            ) : (
              <>
            {/* Barra fixa embaixo, no mesmo formato da de Orçamentos: informações à esquerda, ações à direita. */}
            {barraPronta &&
              createPortal(
                <div
                  data-barra-inferior
                  className="relatorio-toolbar fixed bottom-0 left-0 right-0 z-40 border-t border-gray-200 bg-white/95 backdrop-blur-sm dark:border-gray-700 dark:bg-gray-900/95 lg:left-[var(--rel-barra-left,5rem)]"
                  role="toolbar"
                  aria-label="Ações do relatório"
                >
                  <div className="flex items-center gap-3 overflow-x-auto p-2 sm:gap-4">
                    <div className="flex shrink-0 items-end gap-x-5 px-2 sm:gap-x-8">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Fotos</p>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100 sm:text-base">
                          {fotos.filter((f) => f.src).length}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Situação</p>
                        <p
                          role="status"
                          className={`mt-0.5 whitespace-nowrap text-sm font-bold sm:text-base ${
                            saveMutation.isError && !saveMutation.isPending && dirty
                              ? 'text-red-600 dark:text-red-400'
                              : saveMutation.isPending || dirty
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-green-600 dark:text-green-400'
                          }`}
                        >
                          {saveMutation.isPending ? (
                            <>
                              Salvando
                              <Reticencias />
                            </>
                          ) : saveMutation.isError && dirty ? (
                            <button type="button" onClick={handleSave} className="font-bold underline">
                              Erro ao salvar. Tentar de novo
                            </button>
                          ) : dirty ? (
                            'Alterações não salvas'
                          ) : (
                            'Salvo'
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-2">
                      <div className="flex items-center gap-1 rounded-lg border border-gray-300 p-0.5 dark:border-gray-600" role="group" aria-label="Colunas de fotos">
                        <Columns3 className="mx-1.5 hidden h-4 w-4 text-gray-500 dark:text-gray-400 sm:block" aria-hidden />
                        {([1, 2, 3] as const).map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              if (n === colunas) return;
                              setCampos((prev) => ({ ...prev, colunas: n }));
                              mark();
                            }}
                            aria-pressed={n === colunas}
                            title={n === 1 ? '1 coluna' : `${n} colunas`}
                            className={`h-8 w-8 rounded-md text-sm font-semibold tabular-nums transition-colors ${
                              n === colunas
                                ? 'bg-red-600 text-white'
                                : 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <label className="relatorio-add-foto-btn inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white whitespace-nowrap px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 cursor-pointer">
                        <Images className="h-4 w-4 shrink-0" />
                        Fotos em lote
                        <input ref={inputLoteFotosRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => handleLoteFotos(e.target.files)} />
                      </label>
                      <button
                        type="button"
                        onClick={() => finalizarMutation.mutate(!finalizado)}
                        disabled={finalizarMutation.isPending}
                        className={`inline-flex h-[38px] items-center gap-2 whitespace-nowrap rounded-lg border px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${
                          finalizado
                            ? 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                            : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {finalizado ? 'Reabrir' : 'Finalizar'}
                      </button>
                      <button type="button" onClick={() => void exportarPdfDireto()} disabled={isExportingPdf} title={isExportingPdf ? 'Exportando...' : 'Exportar PDF'} aria-label="Exportar PDF" className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700">
                        <Download className="h-4 w-4 shrink-0" />
                      </button>
                    </div>
                  </div>
                </div>,
                document.body,
              )}

            {/* Documento (preview + impressão) — capa em card próprio, separada da barra e do bloco de croqui */}
            <div
              id="relatorio-print-root"
              className="space-y-4 sm:space-y-5 print:space-y-0"
            >
              {/* Croqui + Localização */}
              <div
                className={`relatorio-primeira-folha w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800 print:shadow-none print:max-w-none print:rounded-none ${
                  hasCoverContent ? '' : 'relatorio-primeira-folha--empty'
                }`}
              >
                <div className="flex items-center gap-3 px-6 pt-6 sm:px-12 sm:pt-12">
                  <div className="rounded-lg bg-red-100 p-3 dark:bg-red-900/30">
                    <MapPin className="h-6 w-6 text-red-600 dark:text-red-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      Croqui e Localização
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Imagens de apoio que abrem o relatório
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 p-6 sm:px-12 sm:pb-12 lg:grid-cols-2 print:block print:p-4">
                  {(
                    [
                      {
                        titulo: 'CROQUI DA UNIDADE',
                        src: croqui,
                        setter: setCroqui,
                        placeholder: 'Clique para adicionar o croqui da unidade',
                      },
                      {
                        titulo: 'LOCALIZAÇÃO',
                        src: localizacao,
                        setter: setLocalizacao,
                        placeholder: 'Clique para adicionar a imagem de localização',
                      },
                    ] as const
                  ).map(({ titulo, src, setter, placeholder }, idx) => (
                    <div
                      key={titulo}
                      className={`relatorio-bloco-wrapper ${idx > 0 ? 'print:pt-2' : ''}`}
                      data-empty={src ? 'false' : 'true'}
                    >
                      <div
                        className="relative rounded-t-md border border-b-0 border-gray-200 dark:border-gray-600
                          bg-gray-100 dark:bg-gray-700/80 py-1.5 px-2 text-center text-[11px] font-bold uppercase
                          tracking-wide text-gray-800 dark:text-gray-100"
                      >
                        {titulo}
                        {src && (
                          <button
                            type="button"
                            onClick={() => {
                              setter(null);
                              mark();
                            }}
                            className="relatorio-bloco-remover absolute right-1.5 top-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                            title="Remover"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div
                        className={`relatorio-bloco-img-area relative border border-gray-200 dark:border-gray-600
                          rounded-b-md min-h-[200px] sm:min-h-[220px] lg:h-[270px] flex items-center justify-center
                          overflow-hidden ${
                            src
                              ? 'bg-white dark:bg-gray-900'
                              : 'bg-gray-50 dark:bg-gray-900/40 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800/60'
                          } transition-colors`}
                      >
                        {src ? (
                          <img
                            src={src}
                            alt={titulo}
                            className="max-w-full max-h-full object-contain"
                          />
                        ) : (
                          <label className="relatorio-placeholder flex flex-col items-center justify-center gap-2 w-full h-full min-h-[200px] cursor-pointer p-4 text-center">
                            <ImagePlus
                              className="w-10 h-10 text-gray-400 dark:text-gray-500"
                              strokeWidth={1.2}
                            />
                            <span className="text-xs text-gray-500 dark:text-gray-400">{placeholder}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden relatorio-foto-input"
                              onChange={(e) => handleImgChange(e.target.files?.[0], setter)}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Grade de fotos */}
              {gruposRender.map((grupoRender, gi) => (
                <div
                  key={gi}
                  className={`relatorio-grupo-pagina w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800 print:shadow-none print:rounded-none ${
                    gi === 0 ? 'relatorio-grupo-pagina--first' : ''
                  }`}
                >
                  {/* Faixa título — edge-to-edge, sem padding extra, igual CROQUI DA UNIDADE */}
                  <div className="flex items-center gap-3 px-6 pt-6 sm:px-12 sm:pt-12">
                    <div className="rounded-lg bg-red-100 p-3 dark:bg-red-900/30">
                      <Camera className="h-6 w-6 text-red-600 dark:text-red-400" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                        Registro Fotográfico
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        Página {gi + 1} de {gruposRender.length}
                      </p>
                    </div>
                  </div>
                  <div className="p-6 sm:px-12 sm:pb-12 print:p-4">
                    <div
                      className={`relatorio-grade grid gap-3 sm:gap-4 ${grade}`}
                      style={{ '--rel-colunas': colunas } as React.CSSProperties}
                    >
                      {grupoRender.fotos.map((foto, fi) => {
                        const numGlobal = gi * fotosPorPagina + fi + 1;
                        return (
                          <div
                            key={foto.id}
                            className="relatorio-foto-card flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-800"
                          >
                            {/* Cabeçalho do card: número da foto centralizado + X para remover */}
                            <div className="relatorio-numero-foto flex items-center border-b border-gray-200 dark:border-gray-600 bg-gray-100 dark:bg-gray-700/80 px-2 py-1.5
                              [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
                              <div className="flex-1" />
                              <span className="text-[11px] font-bold tracking-widest uppercase text-gray-800 dark:text-gray-100">
                                Foto {String(numGlobal).padStart(2, '0')}
                              </span>
                              <div className="flex flex-1 justify-end">
                                <button
                                  type="button"
                                  onClick={() => removerFoto(foto.id)}
                                  className="relatorio-foto-remover flex h-5 w-5 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                                  title="Remover foto do relatório"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Área da imagem */}
                            <div
                              className={`relatorio-foto-area relative w-full aspect-video flex items-center justify-center overflow-hidden ${
                                foto.src
                                  ? 'bg-white dark:bg-gray-900'
                                  : 'bg-gray-50 dark:bg-gray-900/40 cursor-pointer'
                              }`}
                            >
                              {foto.src ? (
                                <>
                                  <img
                                    src={foto.src}
                                    alt={`Foto ${numGlobal}`}
                                    className="w-full h-full object-cover"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => clearFotoSrc(foto.id)}
                                    className="relatorio-foto-remover absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover:opacity-100"
                                    title="Trocar imagem"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                  <label className="absolute inset-0 cursor-pointer opacity-0 hover:opacity-100 flex items-center justify-center bg-black/10 transition-opacity" title="Clique para trocar a imagem">
                                    <input type="file" accept="image/*" className="hidden relatorio-foto-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFotoSrc(foto.id, f); }} />
                                  </label>
                                </>
                              ) : (
                                <label
                                  className="relatorio-placeholder flex flex-col items-center justify-center gap-2 w-full h-full min-h-[140px] cursor-pointer text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-400 transition-colors"
                                >
                                  <ImagePlus className="w-9 h-9" strokeWidth={1.3} />
                                  <span className="text-xs">Clique para adicionar</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden relatorio-foto-input"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) setFotoSrc(foto.id, f);
                                    }}
                                  />
                                </label>
                              )}
                            </div>

                            {/* Título da foto */}
                            <div className="border-t border-gray-200 dark:border-gray-700">
                              <input
                                type="text"
                                placeholder="Título da foto..."
                                value={foto.titulo}
                                onChange={(e) => setFotoTitulo(foto.id, e.target.value)}
                                className={inputFotoClasse}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {grupoRender.showAddSlot && (
                        <button
                          type="button"
                          onClick={adicionarFoto}
                          className={
                            'relatorio-add-foto-slot flex w-full flex-col items-center justify-center self-stretch rounded-lg border-2 border-dashed border-gray-300 ' +
                            'bg-gray-50 dark:bg-gray-900/40 text-sm font-medium text-gray-500 transition-colors ' +
                            'hover:border-red-400/80 hover:bg-gray-100 dark:hover:bg-gray-800/60 hover:text-red-700 ' +
                            'focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30 ' +
                            'dark:border-gray-500 dark:text-gray-400 dark:hover:border-red-400/55 dark:hover:bg-red-900/15 dark:hover:text-red-400 ' +
                            (grupoRender.fotos.length === 0 ? 'col-span-full min-h-[22rem] ' : '')
                          }
                        >
                          {/* Mesmas medidas do cartão de foto (faixa, imagem 16:9 e título), com ou sem cartão ao lado. */}
                          {grupoRender.fotos.length ? <span className="h-[32px]" aria-hidden /> : null}
                          <span
                            className={`flex w-full flex-col items-center justify-center gap-2 ${
                              grupoRender.fotos.length ? 'aspect-video' : ''
                            }`}
                          >
                            <Plus className="h-8 w-8 shrink-0" />
                            Adicionar foto
                          </span>
                          {grupoRender.fotos.length ? <span className="h-[43px]" aria-hidden /> : null}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
              </>
            )}
          </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
