/* eslint-disable react/no-array-index-key */
'use client';

import React from 'react';
import { Download, Eye, X } from 'lucide-react';
import { formatDateTimeBr } from '@/lib/dateTimeBr';
import { absoluteUploadUrl } from '@/lib/apiOrigin';
import { ASO_TIPO_LABELS } from '@/app/ponto/solicitacoes-dp/dpSolicitacaoRepeatableFields';

function formatYmdToBr(ymd: unknown): string {
  if (typeof ymd !== 'string') return '—';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '—';
  const [, year, month, day] = m;
  return `${day}/${month}/${year}`;
}

function formatDateTimeLocalToBr(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '—';
  return formatDateTimeBr(value, '—');
}

function toTrimmedString(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.trim();
}

function renderValueOrDash(value: string | null | undefined) {
  return value && value.trim() ? value : '—';
}

export type DpPreviewAttachment = {
  fileName: string;
  mimeType: string;
  previewUrl: string;
};

export function parseDpAttachment(raw: unknown): DpPreviewAttachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const fileName = String(o.fileName || 'anexo').trim() || 'anexo';
  const mimeType = String(o.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
  const fileUrl = String(o.fileUrl || '').trim();
  if (fileUrl) return { fileName, mimeType, previewUrl: fileUrl };
  const dataBase64 = String(o.dataBase64 || '').trim();
  if (!dataBase64) return null;
  return { fileName, mimeType, previewUrl: `data:${mimeType};base64,${dataBase64}` };
}

function downloadDpAttachment(att: DpPreviewAttachment) {
  const a = document.createElement('a');
  a.href = att.previewUrl;
  a.download = att.fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function DpAttachmentRow({
  attachment,
  onPreview,
}: {
  attachment: DpPreviewAttachment;
  onPreview: (att: DpPreviewAttachment) => void;
}) {
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-gray-200 px-2.5 py-2 dark:border-gray-600">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-gray-800 dark:text-gray-200">
          {attachment.fileName}
        </p>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">{attachment.mimeType}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPreview(attachment)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          title="Ver anexo"
          aria-label="Ver anexo"
        >
          <Eye className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => downloadDpAttachment(attachment)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          title="Baixar anexo"
          aria-label="Baixar anexo"
        >
          <Download className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function DpAttachmentLightbox({
  attachment,
  onClose,
}: {
  attachment: DpPreviewAttachment;
  onClose: () => void;
}) {
  const isPdf = attachment.mimeType.toLowerCase().includes('pdf');
  return (
    <div
      className="fixed inset-0 z-[2200] flex items-center justify-center bg-black/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Visualizar anexo"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded-full bg-black/50 p-2 text-white hover:bg-black/70"
        aria-label="Fechar"
      >
        <X className="h-5 w-5" />
      </button>
      <div
        className="flex max-h-[88vh] max-w-[92vw] items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {isPdf ? (
          <iframe
            title={attachment.fileName}
            src={attachment.previewUrl}
            className="h-[88vh] w-[92vw] rounded-md bg-white"
          />
        ) : (
          <img
            src={attachment.previewUrl}
            alt={attachment.fileName}
            className="max-h-[88vh] max-w-[92vw] rounded-md object-contain"
          />
        )}
      </div>
    </div>
  );
}

function parseRangeRaw(raw: string): [string, string] {
  const parts = raw.split(' - ').map((s) => s.trim());
  if (parts.length >= 2) return [parts[0] ?? '', parts[1] ?? ''];
  return [parts[0] ?? '', ''];
}

function extractEmployeeIds(d: Record<string, unknown>): string[] {
  if (Array.isArray(d.employeeIds)) {
    return d.employeeIds.filter((id): id is string => typeof id === 'string' && !!id.trim());
  }
  if (typeof d.employeeId === 'string' && d.employeeId.trim()) {
    return [d.employeeId.trim()];
  }
  return [];
}

function parseObjectArray(d: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const raw = d[key];
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
}

function employeeName(
  row: Record<string, unknown>,
  employeeNameById?: Map<string, string>
): string {
  const ids = Array.isArray(row.employeeIds)
    ? row.employeeIds.filter((id): id is string => typeof id === 'string' && !!id.trim())
    : null;
  if (ids?.length) {
    return ids.map((id) => employeeNameById?.get(id) ?? id).join(', ');
  }
  const id = toTrimmedString(row.employeeId);
  if (!id) return '—';
  return employeeNameById?.get(id) ?? id;
}

function punicaoLabel(punicao: string) {
  return punicao === 'ADVERTENCIA' ? 'Advertência' : punicao === 'SUSPENSAO' ? 'Suspensão' : punicao || '—';
}

type PreviewListProps = {
  items: Record<string, unknown>[];
  employeeNameById?: Map<string, string>;
  personItemCls: string;
  formatSubtitle: (row: Record<string, unknown>) => string;
  getAttachment?: (row: Record<string, unknown>) => unknown;
};

function PreviewItemList({
  items,
  employeeNameById,
  personItemCls,
  formatSubtitle,
  getAttachment,
}: PreviewListProps) {
  const [preview, setPreview] = React.useState<DpPreviewAttachment | null>(null);
  if (!items.length) return <div className="text-sm text-gray-700 dark:text-gray-300">—</div>;
  return (
    <>
      <ul className="space-y-3">
        {items.map((row, index) => {
          const attachment = getAttachment ? parseDpAttachment(getAttachment(row)) : null;
          return (
            <li key={index} className={personItemCls}>
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                {employeeName(row, employeeNameById)}
              </div>
              <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">{formatSubtitle(row)}</div>
              {attachment ? (
                <DpAttachmentRow attachment={attachment} onPreview={setPreview} />
              ) : null}
            </li>
          );
        })}
      </ul>
      {preview ? <DpAttachmentLightbox attachment={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

function AdmissaoCandidatosList({
  shown,
  personItemCls,
  motivoLabels,
}: {
  shown: Record<string, unknown>[];
  personItemCls: string;
  motivoLabels: Record<string, string>;
}) {
  const [preview, setPreview] = React.useState<DpPreviewAttachment | null>(null);
  return (
    <>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {shown.map((c, idx) => {
          const attachment = parseDpAttachment(c.anexoDocumento);
          return (
            <li key={idx} className={personItemCls}>
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                {renderValueOrDash(toTrimmedString(c.nome))}
              </div>
              <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                {renderValueOrDash(toTrimmedString(c.funcao))}
                {toTrimmedString(c.contato) ? ` (${toTrimmedString(c.contato)})` : ''}
              </div>
              <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Motivo:{' '}
                {toTrimmedString(c.motivoContratacao)
                  ? motivoLabels[toTrimmedString(c.motivoContratacao)] ??
                    toTrimmedString(c.motivoContratacao)
                  : '—'}
              </div>
              <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Setor: {renderValueOrDash(toTrimmedString(c.setor))}
              </div>
              {toTrimmedString(c.observacao) ? (
                <div className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-500 dark:text-gray-400">
                  Obs.: {toTrimmedString(c.observacao)}
                </div>
              ) : null}
              {attachment ? <DpAttachmentRow attachment={attachment} onPreview={setPreview} /> : null}
            </li>
          );
        })}
      </ul>
      {preview ? <DpAttachmentLightbox attachment={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

type Props = {
  requestType: string;
  details?: Record<string, unknown> | null;
  employeeNameById?: Map<string, string>;
};

/** "Outros" (ADM): assunto, colaborador, descrição e anexos gravados no S3 (`url`) ou, nos antigos, em Base64. */
function AdmOutrosPreview({
  details,
  employeeNameById,
  sectionBaseCls,
  titleCls,
}: {
  details: Record<string, unknown>;
  employeeNameById?: Map<string, string>;
  sectionBaseCls: string;
  titleCls: string;
}) {
  const colaboradorId = toTrimmedString(details.colaboradorEmployeeId);
  const colaborador = colaboradorId ? (employeeNameById?.get(colaboradorId) ?? colaboradorId) : '';
  const labelCls = 'text-xs font-medium text-gray-500 dark:text-gray-400';
  const valueCls = 'whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100';
  return (
    <div className={sectionBaseCls}>
      <h3 className={titleCls}>Detalhes da solicitação (ADM/TST)</h3>
      <div className="space-y-0.5">
        <p className={labelCls}>Assunto</p>
        <p className={valueCls}>{renderValueOrDash(toTrimmedString(details.assunto))}</p>
      </div>
      {colaborador ? (
        <div className="space-y-0.5">
          <p className={labelCls}>Colaborador relacionado</p>
          <p className={valueCls}>{colaborador}</p>
        </div>
      ) : null}
      <div className="space-y-0.5">
        <p className={labelCls}>Descrição</p>
        <p className={valueCls}>{renderValueOrDash(toTrimmedString(details.descricao))}</p>
      </div>
      <AdmAnexosPreview details={details} />
    </div>
  );
}

/** Anexos da Administração: gravados no S3 (`url`) ou, nos antigos, em Base64. */
function admAnexosDe(details: Record<string, unknown> | null | undefined): DpPreviewAttachment[] {
  return (Array.isArray(details?.anexos) ? details.anexos : [])
    .map((raw) => {
      const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      if (!o) return null;
      const url = toTrimmedString(o.url);
      return parseDpAttachment(url ? { ...o, fileUrl: absoluteUploadUrl(url) } : o);
    })
    .filter((a): a is DpPreviewAttachment => !!a);
}

function AdmAnexosPreview({ details }: { details: Record<string, unknown> }) {
  const [preview, setPreview] = React.useState<DpPreviewAttachment | null>(null);
  const anexos = admAnexosDe(details);
  if (anexos.length === 0) return null;
  return (
    <div className="space-y-0.5">
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Anexos ({anexos.length})</p>
      {anexos.map((a, i) => (
        <DpAttachmentRow key={`${a.fileName}-${i}`} attachment={a} onPreview={setPreview} />
      ))}
      {preview ? <DpAttachmentLightbox attachment={preview} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}

export function DpRequestDetailsPreview(props: Props) {
  const { requestType, details } = props;
  // "Outros" já mostra os anexos dentro do próprio quadro.
  const temAnexos =
    requestType.startsWith('ADM_') && requestType !== 'ADM_OUTROS' && admAnexosDe(details).length > 0;
  if (!temAnexos || !details) return <DpRequestDetailsContent {...props} />;
  return (
    <div className="space-y-3">
      <DpRequestDetailsContent {...props} />
      <div className="rounded-lg border border-gray-200 px-4 py-3 text-sm dark:border-gray-700">
        <AdmAnexosPreview details={details} />
      </div>
    </div>
  );
}

function DpRequestDetailsContent({ requestType, details, employeeNameById }: Props) {
  const d = details ?? null;
  if (!d) return null;

  const sectionBaseCls =
    'rounded-lg border border-gray-200 dark:border-gray-700 px-4 py-3 space-y-4 text-sm';
  const titleCls = 'text-sm font-semibold text-gray-900 dark:text-gray-100';
  const keyValueCls = 'text-sm text-gray-700 dark:text-gray-300';
  const keyCls = 'font-semibold text-gray-900 dark:text-gray-100';
  const metaItemCls = 'space-y-0.5';
  const metaLabelCls = 'text-xs font-medium text-gray-500 dark:text-gray-400';
  const metaValueCls = 'text-sm text-gray-900 dark:text-gray-100';
  const personItemCls = 'border-l-2 border-gray-200 pl-3 py-1 dark:border-gray-600';

  const MOTIVO_CONTRATACAO_LABELS: Record<string, string> = {
    AUMENTO_QUADRO: 'Aumento de quadro',
    SUBSTITUICAO: 'Substituição',
    DEMANDA_TEMPORARIA: 'Demanda temporária / obra',
    OUTRO: 'Outro',
  };

  const legacyEmployeeRows = (shared: Record<string, unknown>) =>
    extractEmployeeIds(d).map((employeeId) => ({ employeeId, ...shared }));

  if (requestType === 'ADMISSAO') {
    const legacyMotivo = toTrimmedString(d.motivoContratacao);
    const legacySetor = toTrimmedString(d.setor);
    const legacyObservacao = toTrimmedString(d.observacao);
    const candidatos = parseObjectArray(d, 'candidatos').map((row) => ({
      nome: toTrimmedString(row.nome),
      funcao: toTrimmedString(row.funcao),
      contato: toTrimmedString(row.contato),
      motivoContratacao: toTrimmedString(row.motivoContratacao) || legacyMotivo,
      setor: toTrimmedString(row.setor) || legacySetor,
      observacao: toTrimmedString(row.observacao) || legacyObservacao,
      anexoDocumento: row.anexoDocumento,
    }));
    const shown = candidatos.slice(0, 6);
    const remaining = candidatos.length - shown.length;

    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da admissão</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className={metaItemCls}>
            <div className={metaLabelCls}>Quantidade</div>
            <div className={metaValueCls}>{candidatos.length || '—'}</div>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">Pessoas</div>
            {remaining > 0 ? (
              <div className="text-xs text-gray-500 dark:text-gray-400">+ {remaining} outros</div>
            ) : null}
          </div>
          {candidatos.length ? (
            <AdmissaoCandidatosList
              shown={shown}
              personItemCls={personItemCls}
              motivoLabels={MOTIVO_CONTRATACAO_LABELS}
            />
          ) : (
            <div className={keyValueCls}>—</div>
          )}
        </div>
      </div>
    );
  }

  if (requestType === 'FERIAS') {
    const ferias =
      parseObjectArray(d, 'ferias').length > 0
        ? parseObjectArray(d, 'ferias')
        : legacyEmployeeRows({
            dataInicial: d.dataInicial,
            dataFinal: d.dataFinal,
            observacao: d.observacao,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes das férias</h3>
        <PreviewItemList
          items={ferias}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const periodo = `${formatYmdToBr(row.dataInicial)} à ${formatYmdToBr(row.dataFinal)}`;
            const obs = toTrimmedString(row.observacao);
            return obs ? `${periodo} — ${obs}` : periodo;
          }}
        />
      </div>
    );
  }

  if (requestType === 'RESCISAO') {
    const rescisoes =
      parseObjectArray(d, 'rescisoes').length > 0
        ? parseObjectArray(d, 'rescisoes')
        : legacyEmployeeRows({
            tipoAviso: d.tipoAviso,
            tipoRescisao: d.tipoRescisao,
            motivo: d.motivo,
            observacoes: d.observacoes,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da rescisão</h3>
        <PreviewItemList
          items={rescisoes}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const parts = [
              toTrimmedString(row.tipoAviso),
              toTrimmedString(row.tipoRescisao),
              toTrimmedString(row.motivo),
            ].filter(Boolean);
            const obs = toTrimmedString(row.observacoes);
            return obs ? `${parts.join(' — ')} — ${obs}` : parts.join(' — ') || '—';
          }}
          getAttachment={(row) => row.anexoDocumento}
        />
      </div>
    );
  }

  if (requestType === 'ALTERACAO_FUNCAO_SALARIO') {
    const alteracoes =
      parseObjectArray(d, 'alteracoes').length > 0
        ? parseObjectArray(d, 'alteracoes')
        : legacyEmployeeRows({
            funcaoSalarioAntigo: d.funcaoSalarioAntigo,
            funcaoSalarioNovo: d.funcaoSalarioNovo,
            justificativa: d.justificativa,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da alteração de função/salário</h3>
        <PreviewItemList
          items={alteracoes}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const tipoRaw = toTrimmedString(
              row.tipoAlteracao ?? row.tipoAlteracaoFuncaoOuSalario
            );
            const tipoLabel =
              tipoRaw === 'SALARIO' ? 'Salário' : tipoRaw === 'FUNCAO' ? 'Função' : '';
            const oldV = toTrimmedString(row.funcaoSalarioAntigo);
            const newV = toTrimmedString(row.funcaoSalarioNovo);
            const just = toTrimmedString(row.justificativa);
            const parts = [
              tipoLabel,
              `${oldV || '—'} → ${newV || '—'}`,
              just ? `Justificativa: ${just}` : '',
            ].filter(Boolean);
            return parts.join(' — ') || '—';
          }}
        />
      </div>
    );
  }

  if (requestType === 'ADVERTENCIA_SUSPENSAO') {
    const medidas =
      parseObjectArray(d, 'medidas').length > 0
        ? parseObjectArray(d, 'medidas')
        : legacyEmployeeRows({ punicao: d.punicao, motivo: d.motivo });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da medida disciplinar</h3>
        <PreviewItemList
          items={medidas}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const motivo = toTrimmedString(row.motivo);
            return `${punicaoLabel(toTrimmedString(row.punicao))}${motivo ? ` — ${motivo}` : ''}`;
          }}
        />
      </div>
    );
  }

  if (requestType === 'ATESTADO_MEDICO') {
    const atestados =
      parseObjectArray(d, 'atestados').length > 0
        ? parseObjectArray(d, 'atestados')
        : legacyEmployeeRows({
            dataInicial: d.dataInicial,
            dataFinal: d.dataFinal,
            numeroDias: d.numeroDias,
            codigoAtestado: d.codigoAtestado,
            observacao: d.observacao,
            anexoAtestado: d.anexoAtestado,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes do atestado</h3>
        <PreviewItemList
          items={atestados}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const base = `${formatYmdToBr(row.dataInicial)} à ${formatYmdToBr(row.dataFinal)} — ${renderValueOrDash(toTrimmedString(row.numeroDias))} dia(s)`;
            const codigo = toTrimmedString(row.codigoAtestado);
            const obs = toTrimmedString(row.observacao);
            return [base, codigo ? `Código: ${codigo}` : '', obs ? `Obs.: ${obs}` : '']
              .filter(Boolean)
              .join(' — ');
          }}
          getAttachment={(row) => row.anexoAtestado ?? d.anexoAtestado}
        />
      </div>
    );
  }

  if (requestType === 'RETIFICACAO_ALOCACAO') {
    const retificacoes =
      parseObjectArray(d, 'retificacoes').length > 0
        ? parseObjectArray(d, 'retificacoes')
        : legacyEmployeeRows({ data: d.data, justificativa: d.justificativa });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da retificação</h3>
        <PreviewItemList
          items={retificacoes}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) =>
            `${formatYmdToBr(row.data)} — ${renderValueOrDash(toTrimmedString(row.justificativa))}`
          }
        />
      </div>
    );
  }

  if (requestType === 'HORA_EXTRA') {
    const horasExtras =
      parseObjectArray(d, 'horasExtras').length > 0
        ? parseObjectArray(d, 'horasExtras')
        : legacyEmployeeRows({
            datas: d.datas,
            tipoHoraExtra: d.tipoHoraExtra,
            justificativa: d.justificativa,
            anexoAutorizacao: d.anexoAutorizacao,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes de hora extra</h3>
        <PreviewItemList
          items={horasExtras}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          getAttachment={(row) => row.anexoAutorizacao ?? d.anexoAutorizacao}
          formatSubtitle={(row) => {
            const rawDatas = toTrimmedString(row.datas);
            const [inicioRaw, fimRaw] = rawDatas ? parseRangeRaw(rawDatas) : ['', ''];
            const periodo =
              inicioRaw && fimRaw
                ? `${formatDateTimeLocalToBr(inicioRaw)} à ${formatDateTimeLocalToBr(fimRaw)}`
                : rawDatas
                  ? formatDateTimeLocalToBr(rawDatas)
                  : '—';
            const just = toTrimmedString(row.justificativa);
            const tipoRaw = toTrimmedString(row.tipoHoraExtra);
            const tipo =
              tipoRaw === 'PAGAMENTO'
                ? 'Pagamento'
                : tipoRaw === 'BANCO_HORAS'
                  ? 'Banco de horas'
                  : '';
            return [tipo, periodo, just].filter(Boolean).join(' — ');
          }}
        />
      </div>
    );
  }

  if (requestType === 'BENEFICIOS_VIAGEM') {
    const viagens =
      parseObjectArray(d, 'viagensBeneficio').length > 0
        ? parseObjectArray(d, 'viagensBeneficio')
        : legacyEmployeeRows({
            dataInicial: d.dataInicial,
            dataFinal: d.dataFinal,
            numeroDias: d.numeroDias,
            diasHotel: d.diasHotel,
            motivoViagem: d.motivoViagem,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da viagem</h3>
        <PreviewItemList
          items={viagens}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const hotel = toTrimmedString(row.diasHotel);
            const base = `${formatYmdToBr(row.dataInicial)} à ${formatYmdToBr(row.dataFinal)} — ${renderValueOrDash(toTrimmedString(row.numeroDias))} dia(s)`;
            const motivo = toTrimmedString(row.motivoViagem);
            const parts = [base, hotel ? `Hotel: ${hotel}` : '', motivo].filter(Boolean);
            return parts.join(' — ');
          }}
        />
      </div>
    );
  }

  if (requestType === 'OUTRAS_SOLICITACOES') {
    const itens =
      parseObjectArray(d, 'itens').length > 0
        ? parseObjectArray(d, 'itens')
        : legacyEmployeeRows({
            tipoSolicitacao: d.tipoSolicitacao,
            situacao: d.situacao,
            justificativa: d.justificativa,
            datas: d.datas,
            valores: d.valores,
            observacoes: d.observacoes,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da solicitação</h3>
        <PreviewItemList
          items={itens}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const rawDatas = toTrimmedString(row.datas);
            const inicio = toTrimmedString(row.dataInicial);
            const fim = toTrimmedString(row.dataFinal);
            let periodo = '';
            if (inicio || fim) {
              periodo = `${formatYmdToBr(inicio || null)} à ${formatYmdToBr(fim || null)}`;
            } else if (rawDatas) {
              const [inicioRaw, fimRaw] = parseRangeRaw(rawDatas);
              periodo =
                inicioRaw && fimRaw
                  ? `${formatYmdToBr(inicioRaw)} à ${formatYmdToBr(fimRaw)}`
                  : rawDatas;
            }
            const valores = toTrimmedString(row.valores);
            const observacoes = toTrimmedString(row.observacoes);
            const parts = [
              toTrimmedString(row.tipoSolicitacao),
              toTrimmedString(row.situacao),
              toTrimmedString(row.justificativa),
              periodo ? `Período: ${periodo}` : '',
              valores ? `Valores: ${valores}` : '',
              observacoes ? `Obs.: ${observacoes}` : '',
            ].filter(Boolean);
            return parts.join(' — ') || '—';
          }}
        />
      </div>
    );
  }

  if (requestType === 'ADM_OUTROS') {
    return (
      <AdmOutrosPreview
        details={d}
        employeeNameById={employeeNameById}
        sectionBaseCls={sectionBaseCls}
        titleCls={titleCls}
      />
    );
  }

  if (requestType === 'ADM_ASOS') {
    const asos =
      parseObjectArray(d, 'asos').length > 0
        ? parseObjectArray(d, 'asos')
        : d.asoTipo || d.employeeId
          ? [d]
          : [];
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes do ASO (ADM/TST)</h3>
        <PreviewItemList
          items={asos}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const asoTipoLabel =
              ASO_TIPO_LABELS[String(row.asoTipo ?? '')] ?? toTrimmedString(row.asoTipo);
            const seguirPcmso =
              row.seguirPcmso === 'SIM' ? 'PCMSO: Sim' : row.seguirPcmso === 'NAO' ? 'PCMSO: Não' : '';
            const parts = [
              renderValueOrDash(asoTipoLabel),
              toTrimmedString(row.cpf) ? `CPF ${toTrimmedString(row.cpf)}` : '',
              toTrimmedString(row.setor),
              toTrimmedString(row.cargo),
              row.asoTipo === 'ALTERACAO_FUNCAO' && toTrimmedString(row.novoCargo)
                ? `Novo cargo: ${toTrimmedString(row.novoCargo)}`
                : '',
              toTrimmedString(row.centroCusto),
              toTrimmedString(row.localTrabalho),
              toTrimmedString(row.empresa),
              seguirPcmso,
            ].filter(Boolean);
            return parts.join(' — ') || '—';
          }}
        />
      </div>
    );
  }

  if (requestType === 'ADM_VIAGENS') {
    const viagens =
      parseObjectArray(d, 'viagens').length > 0
        ? parseObjectArray(d, 'viagens')
        : legacyEmployeeRows({
            dataIda: d.dataIda,
            dataVolta: d.dataVolta,
            cidade: d.cidade,
            motivoViagem: d.motivoViagem,
            numeroDias: d.numeroDias,
            pedagio: d.pedagio,
            observacoes: d.observacoes,
          });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da viagem (ADM/TST)</h3>
        <PreviewItemList
          items={viagens}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => {
            const pedagio =
              row.pedagio === 'SIM' ? 'Pedágio: Sim' : row.pedagio === 'NAO' ? 'Pedágio: Não' : '';
            const parts = [
              toTrimmedString(row.cpf) ? `CPF ${toTrimmedString(row.cpf)}` : '',
              `${formatYmdToBr(row.dataIda)} à ${formatYmdToBr(row.dataVolta)}`,
              toTrimmedString(row.cidade),
              toTrimmedString(row.motivoViagem),
              toTrimmedString(row.numeroDias) ? `${toTrimmedString(row.numeroDias)} dia(s)` : '',
              pedagio,
              toTrimmedString(row.observacoes),
            ].filter(Boolean);
            return parts.join(' — ') || '—';
          }}
        />
      </div>
    );
  }

  if (requestType === 'ADM_MATERIAL_LIMPEZA') {
    const itens = parseObjectArray(d, 'itens');
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Materiais solicitados</h3>
        {itens.length === 0 ? (
          <div className={keyValueCls}>—</div>
        ) : (
          <ul className="space-y-3">
            {itens.map((row, index) => (
              <li key={index} className={personItemCls}>
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {renderValueOrDash(toTrimmedString(row.material))}
                </div>
                <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                  Quantidade: {renderValueOrDash(toTrimmedString(row.quantidade))}
                  {toTrimmedString(row.detalhes) ? ` — ${toTrimmedString(row.detalhes)}` : ''}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (
    requestType.startsWith('ADM_') &&
    requestType !== 'ADM_ASOS' &&
    ('detalhes' in d || parseObjectArray(d, 'itens').length > 0)
  ) {
    const itens =
      parseObjectArray(d, 'itens').length > 0
        ? parseObjectArray(d, 'itens')
        : legacyEmployeeRows({ detalhes: d.detalhes });
    return (
      <div className={sectionBaseCls}>
        <h3 className={titleCls}>Detalhes da solicitação (ADM/TST)</h3>
        <PreviewItemList
          items={itens}
          employeeNameById={employeeNameById}
          personItemCls={personItemCls}
          formatSubtitle={(row) => renderValueOrDash(toTrimmedString(row.detalhes))}
        />
      </div>
    );
  }

  return (
    <div className={sectionBaseCls}>
      <h3 className={titleCls}>Detalhes da solicitação</h3>
      <div className={keyValueCls}>—</div>
    </div>
  );
}
