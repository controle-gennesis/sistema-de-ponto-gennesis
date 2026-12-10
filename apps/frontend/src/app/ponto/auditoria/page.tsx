'use client';

import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui/Loading';

const AuditoriaPageClient = dynamic(() => import('./AuditoriaPageClient'), {
  ssr: false,
  loading: () => <Loading message="Carregando auditoria..." fullScreen size="lg" />
});

export default function AuditoriaPage() {
  return <AuditoriaPageClient />;
}
