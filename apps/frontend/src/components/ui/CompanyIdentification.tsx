'use client';

import { useBrandingLogo } from '@/hooks/useBrandingLogo';
import { resolveOcPdfCompanyHeader } from '@/lib/unbBranding';

/** Nome e CNPJ da empresa, acompanhando a marca exibida (Gennesis ou consórcio UnB). */
export function CompanyIdentification({ className = '' }: { className?: string }) {
  const { useUnbBranding } = useBrandingLogo();
  const company = resolveOcPdfCompanyHeader(useUnbBranding);

  return (
    <p className={`text-center text-xs text-gray-500 dark:text-gray-400 ${className}`}>
      Gennesis Conecta · {company.name} · CNPJ {company.cnpj}
    </p>
  );
}
