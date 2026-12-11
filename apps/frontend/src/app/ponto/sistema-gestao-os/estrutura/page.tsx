'use client';

import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui/Loading';

const EstruturaPageClient = dynamic(() => import('./EstruturaPageClient'), {
  ssr: false,
  loading: () => <Loading message="Carregando estrutura..." fullScreen size="lg" />
});

export default function EstruturaPage() {
  return <EstruturaPageClient />;
}
