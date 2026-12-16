import { prisma } from '../src/lib/prisma';
import { processWhatsAppSupportFlow } from '../src/services/WhatsAppSupportFlowHandler';

async function main() {
  let status = 'MENU';
  let payload: Record<string, unknown> = {};
  const menu = { type: 'text' as const, text: 'menu' };
  const passo = async (texto: string) => {
    const r = await processWhatsAppSupportFlow({
      phone: '5584999990000', textRaw: texto, content: texto.toLowerCase(), flowStatus: status, payload,
      conversationId: 'teste', isMenuRequest: () => false, isEndRequest: () => false,
      resetToMenu: () => menu, endConversation: () => menu,
    });
    if (!r) throw new Error('sem retorno em ' + status);
    status = r.newStatus; payload = r.newPayload;
    console.log(`[${texto}] -> ${status}`);
    return r;
  };
  let falhou = false;
  const ok = (c: boolean, m: string) => { console.log(c ? 'OK  ' : 'ERRO', m); if (!c) falhou = true; };
  await passo('suporte_sistema'); ok(status === 'SUPPORT_ASK_SYSTEM', 'pergunta o sistema');
  await passo('xyz'); ok(status === 'SUPPORT_ASK_SYSTEM', 'repete se não entender');
  await passo('3'); ok(payload.supportSystem === 'FLUIG', 'sistema Fluig');
  await passo('Erro'); ok(payload.supportType === 'ERRO' && status === 'SUPPORT_ASK_DESCRIPTION', 'tipo Erro');
  await passo('Não abre a tela de aprovação, dá erro 500'); ok(status === 'SUPPORT_ASK_CPF', 'pede o CPF');
  await passo('11111111111'); ok(status === 'SUPPORT_ASK_CPF', 'recusa CPF inválido');
  // Usa o CPF de um funcionário do banco local (passe em CPF_TESTE).
  const cpfTeste = process.env.CPF_TESTE || '';
  const r = await passo(cpfTeste); ok(status === 'SUPPORT_CONFIRM', 'achou o cadastro e mostra o resumo');
  console.log((r.sendAction as any).body);
  const fim = await passo('sim');
  console.log((fim.sendAction as any).text); ok(status === 'SUPPORT_COMPLETE', 'abriu');
  const t = await prisma.supportTicket.findUnique({ where: { id: String(payload.supportTicketId) } });
  ok(t?.systemArea === 'FLUIG' && t?.requestType === 'ERRO' && t?.channel === 'WHATSAPP', 'gravou sistema/tipo/canal');
  if (t) await prisma.supportTicket.delete({ where: { id: t.id } });
  await prisma.$disconnect();
  console.log(falhou ? 'FALHOU' : 'Tudo certo');
  process.exit(falhou ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
