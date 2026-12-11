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

/** Rodapé das telas do sistema: uma linha discreta, com a empresa à esquerda e o sistema à direita. */
export function AppFooter({ className = '' }: { className?: string }) {
  const { useUnbBranding } = useBrandingLogo();
  const company = resolveOcPdfCompanyHeader(useUnbBranding);
  const ano = new Date().getFullYear();

  return (
    <footer
      className={`border-t border-gray-200/80 pt-4 text-[11px] leading-5 text-gray-400 dark:border-gray-800 dark:text-gray-500 ${className}`}
    >
      <div className="flex flex-col items-center justify-between gap-1 sm:flex-row">
        <span>
          © {ano} {company.name}
          <span className="mx-1.5 text-gray-300 dark:text-gray-700">·</span>
          CNPJ {company.cnpj}
        </span>
        <span className="font-medium tracking-wide text-gray-400 dark:text-gray-500">Gennesis Conecta</span>
      </div>
    </footer>
  );
}
