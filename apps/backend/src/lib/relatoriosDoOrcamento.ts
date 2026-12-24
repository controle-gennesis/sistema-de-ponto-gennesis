/**
 * Ao finalizar o orçamento (junto com o cronograma) nascem os dois relatórios fotográficos: RVI, para o
 * começo da obra, e RVF, para o final.
 * Há um par por orçamento (as revisões R01, R02… usam o mesmo). A O.S. e a unidade entram nos relatórios
 * quando mudam no orçamento, sem passar por cima do que alguém digitou no relatório.
 */
import { prisma } from './prisma';
import { RelatorioFotograficoService, type RelatorioIndexEntry } from '../services/RelatorioFotograficoService';
import { OrcamentoService } from '../services/OrcamentoService';

const relatorios = new RelatorioFotograficoService();
const orcamentos = new OrcamentoService();

const FASES = ['RVI', 'RVF'] as const;
type Fase = (typeof FASES)[number];

/** Um por vez em cada contrato: os dois mexem no mesmo índice de relatórios. */
const fila = new Map<string, Promise<unknown>>();
function naFila<T>(contractId: string, fn: () => Promise<T>): Promise<T> {
  const atual = (fila.get(contractId) ?? Promise.resolve()).catch(() => undefined).then(fn);
  fila.set(contractId, atual);
  return atual;
}

async function contratoDoCentro(centroCustoId: string) {
  return prisma.contract.findFirst({
    where: { costCenterId: centroCustoId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true },
  });
}

/** Cria o par se o orçamento está finalizado; se já existe, só atualiza O.S. e unidade. */
export async function sincronizarRelatoriosDoOrcamento(
  centroCustoId: string,
  orcamentoId: string,
  userId?: string,
  fasesParaCriar: readonly Fase[] = FASES
): Promise<string[]> {
  const criados: string[] = [];
  const contrato = await contratoDoCentro(centroCustoId);
  if (!contrato) return criados;
  const orcamento = (await orcamentos.getIndex(centroCustoId)).orcamentos.find((o) => o.id === orcamentoId);
  if (!orcamento) return criados;
  const familiaId = orcamento.familiaId || orcamento.id;
  // Mesmo texto do seletor de O.S. da tela de relatórios.
  const os = [orcamento.osCodigo, orcamento.numeroPasta].map((s) => (s || '').trim()).filter(Boolean).join(' - ');
  const unidade = (orcamento.unidade || '').trim();
  const local = (orcamento.localObra || '').trim();
  const pasta = (orcamento.numeroPasta || '').trim();
  // Solicitante dos relatórios novos: quem finalizou o orçamento.
  const solicitante = userId
    ? ((await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name || '').trim()
    : '';

  await naFila(contrato.id, async () => {
    const existentes = (await relatorios.getIndex(contrato.id)).relatorios.filter(
      (r) => r.orcamentoFamiliaId === familiaId
    );
    for (const fase of FASES) {
      const titulo = `${fase} - ${os || orcamento.nome}`;
      const atual = existentes.find((r) => r.fase === fase);
      if (!atual) {
        // O status vem do que foi gravado: se o servidor recusou o finalizar, nada é criado.
        if (orcamento.statusAprovacao !== 'finalizado') continue;
        // Quem finalizou pode ter desmarcado esse relatório.
        if (!fasesParaCriar.includes(fase)) continue;
        await relatorios.createRelatorio(
          contrato.id,
          titulo,
          { contrato: contrato.name, os, unidade, local, pasta, solicitante, tipo: 'Relatório Fotográfico' },
          { orcamentoFamiliaId: familiaId, fase, automatico: { titulo, os, unidade, local, pasta } }
        );
        criados.push(titulo);
        continue;
      }
      await atualizar(contrato.id, atual, { titulo, os, unidade, local, pasta });
    }
  });
  return criados;
}

/** Só troca o que ainda está como o sistema deixou. */
async function atualizar(
  contractId: string,
  entry: RelatorioIndexEntry,
  novo: { titulo: string; os: string; unidade: string; local: string; pasta: string }
) {
  const antes = { local: '', pasta: '', ...(entry.automatico ?? { titulo: '', os: '', unidade: '' }) };
  if (
    antes.titulo === novo.titulo &&
    antes.os === novo.os &&
    antes.unidade === novo.unidade &&
    antes.local === novo.local &&
    antes.pasta === novo.pasta
  )
    return;
  const data = await relatorios.getRelatorio(contractId, entry.id);
  if (!data) return;
  if ((data.campos.os ?? '') === antes.os) data.campos.os = novo.os;
  if ((data.campos.unidade ?? '') === antes.unidade) data.campos.unidade = novo.unidade;
  if ((data.campos.local ?? '') === antes.local) data.campos.local = novo.local;
  if ((data.campos.pasta ?? '') === antes.pasta) data.campos.pasta = novo.pasta;
  const titulo = entry.titulo === antes.titulo ? novo.titulo : undefined;
  await relatorios.saveRelatorio(contractId, entry.id, data, titulo, novo);
}

/** Orçamento excluído: apaga o par que ainda não tem nenhuma imagem. O que foi preenchido fica. */
export async function removerRelatoriosVazios(centroCustoId: string, familiaId: string): Promise<void> {
  const contrato = await contratoDoCentro(centroCustoId);
  if (!contrato) return;
  await naFila(contrato.id, async () => {
    const doOrcamento = (await relatorios.getIndex(contrato.id)).relatorios.filter(
      (r) => r.orcamentoFamiliaId === familiaId
    );
    for (const r of doOrcamento) {
      const d = await relatorios.getRelatorio(contrato.id, r.id);
      const temImagem = !!d && (d.fotos.some((f) => f?.src) || !!d.croqui || !!d.localizacao);
      if (!temImagem) await relatorios.deleteRelatorio(contrato.id, r.id);
    }
  });
}

/** Última situação vista de cada orçamento, para não abrir os relatórios a cada salvamento. */
const vistos = new Map<string, string>();

/** Depois de salvar o orçamento (o finalizar passa por aqui). */
export async function relatoriosAoSalvar(
  centroCustoId: string,
  orcamentoId: string,
  sessaoOrcamento: unknown,
  userId?: string
): Promise<string[]> {
  const meta = (sessaoOrcamento as { meta?: Record<string, unknown> } | undefined)?.meta;
  if (!meta) return [];
  // criarRelatorioRvi/Rvf = false: na hora de finalizar, a pessoa escolheu não criar esse relatório.
  const fases = FASES.filter((f) => meta[f === 'RVI' ? 'criarRelatorioRvi' : 'criarRelatorioRvf'] !== false);
  const assinatura = JSON.stringify([meta.osCodigo, meta.numeroPasta, meta.unidade, meta.localObra, meta.statusAprovacao, fases]);
  if (vistos.get(orcamentoId) === assinatura) return [];
  vistos.set(orcamentoId, assinatura);
  const trabalho = sincronizarRelatoriosDoOrcamento(centroCustoId, orcamentoId, userId, fases).catch((e) => {
    vistos.delete(orcamentoId);
    console.error('[Relatórios do orçamento] Falha ao atualizar:', e);
    return [] as string[];
  });
  // Ao finalizar, espera para poder avisar quais relatórios foram criados; nos outros salvamentos segue em segundo plano.
  if (meta.statusAprovacao === 'finalizado') return trabalho;
  void trabalho;
  return [];
}
