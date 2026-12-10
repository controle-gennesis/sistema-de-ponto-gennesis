'use client';

import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui/Loading';

const OrcamentosOsPageClient = dynamic(() => import('./OrcamentosOsPageClient'), {
  ssr: false,
  loading: () => <Loading message="Carregando orçamentos..." fullScreen size="lg" />
});

export default function OrcamentosOsPage() {
  return <OrcamentosOsPageClient />;
}
