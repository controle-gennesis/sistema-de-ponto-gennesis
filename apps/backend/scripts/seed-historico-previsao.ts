/**
 * Só para o BANCO LOCAL ou de homologação: ~30 meses de OS fictícias (com orçamento aprovado) para a
 * Previsão (req 45). Todas começam com "[Histórico demo]". Rodar de novo apaga e recria.
 * Rodar em apps/backend: npx tsx scripts/seed-historico-previsao.ts
 */
import { prisma } from '../src/lib/prisma';

const url = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1|homolog/i.test(url)) {
  console.error('Recusado: este script só roda em banco local ou de homologação.');
  process.exit(1);
}

const TAG = '[Histórico demo]';
// Cada tipo: base mensal, tendência por mês, sazonalidade (mês 0=jan) e custo médio.
const MATERIAIS: Record<string, [string, string, number][]> = {
  'Ar-condicionado': [['Gás refrigerante R410A', 'kg', 180], ['Capacitor de partida', 'un', 65], ['Tubo de cobre 1/4', 'm', 38]],
  'Elétrica': [['Cabo flexível 2,5mm', 'm', 4.2], ['Disjuntor 20A', 'un', 28], ['Tomada 2P+T', 'un', 18]],
  'Hidráulica': [['Tubo PVC 50mm', 'm', 22], ['Registro de esfera', 'un', 46], ['Fita veda-rosca', 'un', 7]],
  'Pintura': [['Tinta acrílica 18L', 'un', 310], ['Massa corrida', 'un', 85], ['Rolo de lã', 'un', 24]],
};
const TIPOS = [
  { cat: 'Ar-condicionado', base: 5, trend: 0.08, cost: 1800, season: [0.6, 0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.4, 1.6, 1.7, 1.6, 1.0] },
  { cat: 'Elétrica', base: 6, trend: 0.03, cost: 700, season: [1.1, 1.3, 1.2, 1.0, 0.9, 0.8, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0] },
  { cat: 'Hidráulica', base: 3, trend: 0.0, cost: 950, season: [1.3, 1.3, 1.2, 1.0, 0.8, 0.7, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2] },
  { cat: 'Pintura', base: 2, trend: 0.02, cost: 2600, season: [0.7, 0.8, 1.0, 1.2, 1.3, 1.3, 1.2, 1.1, 1.0, 0.9, 0.8, 0.7] },
];
const MESES = 30;

// Gerador pseudoaleatório fixo (mesmos números a cada execução).
let seed = 20260101;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

(async () => {
  const admin = await prisma.user.findFirst({ where: { employee: { position: { equals: 'Administrador', mode: 'insensitive' } } } });
  if (!admin) throw new Error('Nenhum usuário administrador encontrado.');
  const buildings = await prisma.gestaoOsBuilding.findMany({ take: 3, orderBy: { createdAt: 'asc' } });

  const old = await prisma.gestaoOsWorkOrder.findMany({ where: { description: { startsWith: TAG } }, select: { id: true } });
  if (old.length) {
    await prisma.gestaoOsBudget.deleteMany({ where: { workOrderId: { in: old.map((o) => o.id) } } });
    await prisma.gestaoOsWorkOrder.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    console.log(`Removidas ${old.length} OS de histórico anterior.`);
  }

  let display = ((await prisma.gestaoOsWorkOrder.aggregate({ _max: { displayNumber: true } }))._max.displayNumber ?? 0) + 1;
  let budgetNo = ((await prisma.gestaoOsBudget.aggregate({ _max: { number: true } }))._max.number ?? 0) + 1;
  const now = new Date();
  let total = 0;

  for (let k = MESES; k >= 1; k--) {
    const ref = new Date(now.getFullYear(), now.getMonth() - k, 1);
    const idx = MESES - k;
    for (const t of TIPOS) {
      const expected = (t.base + t.trend * idx) * t.season[ref.getMonth()];
      const qty = Math.max(0, Math.round(expected + (rnd() - 0.5) * 2));
      for (let i = 0; i < qty; i++) {
        const opened = new Date(ref.getFullYear(), ref.getMonth(), 1 + Math.floor(rnd() * 27), 8 + Math.floor(rnd() * 8));
        const days = 3 + Math.floor(rnd() * 12);
        const done = new Date(opened.getTime() + days * 86400000);
        const due = new Date(opened.getTime() + (days + (rnd() < 0.8 ? 2 : -2)) * 86400000);
        const b = buildings.length ? buildings[Math.floor(rnd() * buildings.length)] : null;
        const wo = await prisma.gestaoOsWorkOrder.create({
          data: {
            displayNumber: display++,
            category: t.cat,
            description: `${TAG} ${t.cat} ${ref.getMonth() + 1}/${ref.getFullYear()}`,
            requesterId: admin.id,
            status: 'CLOSED',
            buildingId: b?.id ?? null,
            openedAt: opened,
            dueAt: due,
            completedAt: done,
            closedAt: done,
          } as any,
        });
        const fator = (t.cost * (0.6 + rnd() * 0.8)) / 1000;
        const items = [
          ...MATERIAIS[t.cat].map(([description, unit, price], pos) => {
            const quantity = Math.max(1, Math.round((1 + rnd() * 4) * fator * 10) / 10);
            return { position: pos + 1, kind: 'MATERIAL', description, unit, quantity, unitPrice: price, total: Math.round(quantity * price * 100) / 100 };
          }),
          { position: 4, kind: 'SERVICE', description: `Mão de obra - ${t.cat}`, unit: 'h', quantity: 6, unitPrice: 55, total: 330 },
        ];
        await prisma.gestaoOsBudget.create({
          data: {
            number: budgetNo++,
            workOrderId: wo.id,
            status: 'APPROVED',
            scope: `${TAG} ${t.cat}`,
            total: Math.round(items.reduce((x, i) => x + i.total, 0) * 100) / 100,
            buildingId: b?.id ?? null,
            createdById: admin.id,
            createdByName: admin.name,
            approvedById: admin.id,
            approvedByName: admin.name,
            approvedAt: opened,
            createdAt: opened,
            items: { create: items },
          } as any,
        });
        total++;
      }
    }
  }
  console.log(`OK: ${total} OS com orçamento aprovado em ${MESES} meses.`);
  await prisma.$disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
