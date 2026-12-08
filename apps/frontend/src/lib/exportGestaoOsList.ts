import {
  ORIGIN_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  type GestaoOsWorkOrder,
} from '@/app/ponto/sistema-gestao-os/gestaoOsTypes';

export type GestaoOsExportContext = {
  /** Filtros aplicados, na ordem em que aparecem no arquivo. */
  criteria: Array<[string, string]>;
  generatedBy: string;
  buildingNames: Map<string, string>;
  /** Centro de custo (texto) de cada prédio. */
  costCenterByBuilding: Map<string, string>;
};

const DONE: Array<GestaoOsWorkOrder['status']> = ['COMPLETED', 'CLOSED', 'CANCELLED'];

function dateTime(value: string | null | undefined) {
  if (!value) return '';
  return new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function partsValue(row: GestaoOsWorkOrder) {
  return (row.parts ?? []).reduce((sum, p) => sum + (p.quantity || 0) * (p.unitCost || 0), 0);
}

function deadlineLabel(row: GestaoOsWorkOrder) {
  if (!row.dueAt) return 'Sem prazo';
  if (DONE.includes(row.status)) return '';
  return new Date(row.dueAt).getTime() < Date.now() ? 'Atrasada' : 'No prazo';
}

/** Baixa a lista de chamados em Excel: dados, consolidado e filtros usados. */
export async function exportGestaoOsList(rows: GestaoOsWorkOrder[], context: GestaoOsExportContext) {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();

  const addSheet = (name: string, headers: string[], widths: number[]) => {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow(headers).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
    });
    widths.forEach((width, index) => (sheet.getColumn(index + 1).width = width));
    return sheet;
  };

  const costCenterOf = (row: GestaoOsWorkOrder) =>
    (row.buildingId && context.costCenterByBuilding.get(row.buildingId)) || '';

  const buildingOf = (row: GestaoOsWorkOrder) =>
    (row.buildingId && context.buildingNames.get(row.buildingId)) || '';

  const detail = addSheet(
    'Chamados',
    [
      'Chamado', 'OS', 'Situação', 'Prioridade', 'Categoria', 'Descrição', 'Prédio', 'Local',
      'Centro de custo', 'Solicitante', 'Técnico responsável', 'Equipe', 'Empresa executora',
      'Origem', 'Abertura', 'Prazo', 'Situação do prazo', 'Conclusão', 'Encerramento',
      'Valor de peças (R$)',
    ],
    [10, 8, 24, 12, 24, 50, 28, 36, 28, 28, 28, 20, 24, 18, 17, 17, 17, 17, 17, 18],
  );
  for (const row of rows) {
    detail.addRow([
      row.displayNumber,
      row.osNumber ?? '',
      STATUS_LABELS[row.status],
      PRIORITY_LABELS[row.priority],
      row.category,
      row.description,
      buildingOf(row),
      row.locationLabel ?? '',
      costCenterOf(row),
      row.requester?.name ?? '',
      row.assignee?.name ?? '',
      row.team?.name ?? '',
      row.providerName ?? '',
      row.origin ? ORIGIN_LABELS[row.origin] : '',
      dateTime(row.openedAt),
      dateTime(row.dueAt),
      deadlineLabel(row),
      dateTime(row.completedAt),
      dateTime(row.closedAt),
      partsValue(row),
    ]);
  }
  detail.getColumn(20).numFmt = '#,##0.00';
  detail.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 20 } };

  const summary = addSheet('Consolidado', ['Agrupamento', 'Item', 'Chamados', 'Valor de peças (R$)'], [20, 44, 12, 20]);
  const groups: Array<[string, (row: GestaoOsWorkOrder) => string]> = [
    ['Situação', (row) => STATUS_LABELS[row.status]],
    ['Prédio', (row) => buildingOf(row) || 'Sem prédio'],
    ['Centro de custo', (row) => costCenterOf(row) || 'Sem centro de custo'],
    ['Prazo', (row) => deadlineLabel(row) || 'Concluída ou cancelada'],
  ];
  for (const [title, keyOf] of groups) {
    const totals = new Map<string, { count: number; value: number }>();
    for (const row of rows) {
      const key = keyOf(row);
      const entry = totals.get(key) ?? { count: 0, value: 0 };
      entry.count += 1;
      entry.value += partsValue(row);
      totals.set(key, entry);
    }
    [...totals.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
      .forEach(([key, entry]) => summary.addRow([title, key, entry.count, entry.value]));
  }
  summary.getColumn(4).numFmt = '#,##0.00';

  const criteria = addSheet('Filtros usados', ['Critério', 'Valor'], [24, 60]);
  criteria.addRow(['Gerado em', dateTime(new Date().toISOString())]);
  criteria.addRow(['Gerado por', context.generatedBy]);
  criteria.addRow(['Total de chamados', rows.length]);
  context.criteria.forEach((item) => criteria.addRow(item));

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `chamados-${new Date().toISOString().slice(0, 10)}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
