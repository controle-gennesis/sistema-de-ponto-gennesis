'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loading } from '@/components/ui/Loading';

/** A Estrutura organizacional agora é uma aba de Estrutura e Ativos; este endereço antigo só redireciona. */
export default function EstruturaPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/ponto/sistema-gestao-os/locais?aba=estrutura');
  }, [router]);
  return <Loading message="Abrindo Estrutura e Ativos..." fullScreen size="lg" />;
}
