'use client';

import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui/Loading';

const RedeCredenciadaPageClient = dynamic(() => import('./RedeCredenciadaPageClient'), {
  ssr: false,
  loading: () => <Loading message="Carregando rede credenciada..." fullScreen size="lg" />
});

export default function RedeCredenciadaPage() {
  return <RedeCredenciadaPageClient />;
}
