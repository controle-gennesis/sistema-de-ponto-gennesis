import type { Metadata } from 'next';
import PortalCredenciadaClient from './PortalCredenciadaClient';

export const metadata: Metadata = {
  title: 'Portal da Credenciada',
  robots: { index: false, follow: false },
};

export default function PortalCredenciadaPage() {
  return <PortalCredenciadaClient />;
}
