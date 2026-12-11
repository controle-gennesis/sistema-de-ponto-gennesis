'use client';

import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui/Loading';

const PerfisAcessoPageClient = dynamic(() => import('./PerfisAcessoPageClient'), {
  ssr: false,
  loading: () => <Loading message="Carregando perfis..." fullScreen size="lg" />
});

export default function PerfisAcessoPage() {
  return <PerfisAcessoPageClient />;
}
