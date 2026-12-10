import { redirect } from 'next/navigation';

/** Endereço antigo da Central de Atendimentos (mantido para links e favoritos). */
export default function ConversasWhatsAppRedirectPage() {
  redirect('/ponto/central-de-atendimentos');
}
