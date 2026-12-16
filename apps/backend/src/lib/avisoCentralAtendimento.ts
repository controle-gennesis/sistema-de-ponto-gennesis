import { prisma } from './prisma';

/** «5567999990000» → «(67) 99999-0000». Se não reconhecer, devolve só os dígitos. */
export function formatarTelefoneWhatsApp(phone: string): string {
  const d = String(phone || '').replace(/\D/g, '');
  const nacional = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  if (nacional.length === 11) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 7)}-${nacional.slice(7)}`;
  if (nacional.length === 10) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 6)}-${nacional.slice(6)}`;
  return d;
}

/**
 * Texto do aviso «Atendimento pendente» da Central. Cada parte, separada por « · », vira uma linha
 * no celular. Sem CPF: nome, setor e cargo, centro de custo, posição na fila e telefone.
 */
export async function montarAvisoCentral(params: {
  nome: string;
  phone: string;
  requesterUserId?: string | null;
  /** Chamado aberto na conversa: entra logo abaixo do nome. */
  chamado?: { numero: number | string; sistema?: string | null; tipo?: string | null; descricao?: string | null };
}): Promise<string> {
  const partes: string[] = [params.nome.trim() || formatarTelefoneWhatsApp(params.phone)];

  if (params.chamado) {
    const { numero, sistema, tipo, descricao } = params.chamado;
    const assunto = [sistema, tipo].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    partes.push(assunto || `Chamado #${numero}`);
    const resumo = String(descricao || '').replace(/\s+/g, ' ').trim();
    // Texto completo, sem cortar. Troca « · » (que o aviso usa para separar linhas) para não quebrar a descrição.
    if (resumo) partes.push(resumo.replace(/\s+[·—–]\s+/g, ', '));
  }

  // Com chamado, o aviso fala do problema (o que a pessoa escreveu antes de pedir o atendente).
  // Setor, centro de custo e telefone só aparecem no pedido direto de atendente, sem chamado.
  try {
    if (params.requesterUserId && !params.chamado) {
      const emp = await prisma.employee.findUnique({
        where: { userId: params.requesterUserId },
        select: { department: true, position: true, costCenter: true, polo: true },
      });
      if (emp) {
        const setorCargo = [emp.department, emp.position].map((x) => String(x || '').trim()).filter(Boolean);
        if (setorCargo.length) partes.push(setorCargo.join(', '));
        const local = [emp.costCenter, emp.polo].map((x) => String(x || '').trim()).filter(Boolean);
        if (local.length) partes.push(local.join(', '));
      }
    }
  } catch (err) {
    console.error('[Central] Não foi possível buscar os dados da pessoa para o aviso:', err);
  }

  // Com chamado o aviso tem nome, chamado e o texto da pessoa.
  if (params.chamado) return partes.join(' · ');

  try {
    const desde = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const abertas = await prisma.whatsAppConversation.findMany({
      where: { status: 'PENDING', updatedAt: { gte: desde }, payload: { path: ['attendantRequested'], equals: true } },
      select: { payload: true },
    });
    const naFila = abertas.filter((c) => (c.payload as any)?.attendantInProgress !== true).length;
    const hora = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });
    partes.push(`Pediu às ${hora}, ${naFila + 1}º da fila`);
  } catch (err) {
    console.error('[Central] Não foi possível contar a fila para o aviso:', err);
  }

  if (!params.chamado) {
    const tel = formatarTelefoneWhatsApp(params.phone);
    if (tel) partes.push(`WhatsApp ${tel}`);
  }
  return partes.join(' · ');
}
