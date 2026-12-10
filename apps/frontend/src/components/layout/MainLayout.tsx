'use client';

import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  readSidebarCollapsed,
  shouldForceSidebarCollapsed,
  SIDEBAR_TRANSITION_CLASS,
} from '@/lib/sidebarStorage';
import { SHOW_CHAT_FLOAT_BUTTON } from '@/lib/chatFloatButton';
import { Sidebar } from './Sidebar';
import { MiniChats } from '@/components/conversas/MiniChats';
import { TopNavbar } from './TopNavbar';
import { ChangePasswordModal } from '@/components/ui/ChangePasswordModal';
import { usePermissions } from '@/hooks/usePermissions';
import { useLogout } from '@/hooks/useLogout';
import { useNativeWebRTCCall } from '@/hooks/useNativeWebRTCCall';
import { useChatSounds } from '@/hooks/useChatSounds';
import { NativeCallOverlay } from '@/components/conversas/NativeCallOverlay';
import { NativeCallProvider } from '@/contexts/NativeCallContext';
import { useModalOverlayObserver } from '@/hooks/useModalOverlayObserver';
import { usePageActivityTracker } from '@/hooks/usePageActivityTracker';
import { syncModalOpenClass } from '@/lib/modalBodyLock';
import { MainLayoutShellContext } from './MainLayoutShellContext';
import { isSociosBlockedCollaborationPath } from '@/lib/sociosCollaborationAccess';
import { PageEnter } from './PageEnter';
import { bootAuthenticatedPageReveal } from '@/lib/pageReveal';
import { ImpersonationBanner } from './ImpersonationBanner';
import { CompanyIdentification } from '@/components/ui/CompanyIdentification';
import { ProfileSetupGate } from './ProfileSetupGate';
import { ScheduledNewsGate } from './ScheduledNewsGate';
import { GennecyFeedback } from './GennecyFeedback';
import { EMPREITEIROS_PATH, isEmpreiteiroAllowedPath } from '@/lib/postLoginPath';

export { useIsInsideMainLayoutShell } from './MainLayoutShellContext';

const ChatWidgetLazy = dynamic(
  () => import('../chat/ChatWidget').then((m) => ({ default: m.ChatWidget })),
  { ssr: false },
);

interface MainLayoutProps {
  children: React.ReactNode;
  userRole: 'EMPLOYEE';
  userName: string;
  /** Opcional: se omitido, usa logout padrão (limpa sessão e vai para /auth/login). */
  onLogout?: () => void;
}

/** Só regras de rota — sem localStorage (SSR e 1º paint precisam coincidir). */
function resolveSsrSidebarCollapsed(pathname: string | null): boolean {
  return shouldForceSidebarCollapsed(pathname);
}

function resolveClientSidebarCollapsed(pathname: string | null): boolean {
  if (shouldForceSidebarCollapsed(pathname)) return true;
  return readSidebarCollapsed();
}

/** Adia WebRTC/sons para não competir com first paint pós-login. */
function useDeferredRealtimeReady(delayMs = 2500): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const enable = () => {
      if (!cancelled) setReady(true);
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(enable, { timeout: delayMs });
    } else {
      timeoutId = setTimeout(enable, delayMs);
    }

    return () => {
      cancelled = true;
      if (idleId != null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId != null) clearTimeout(timeoutId);
    };
  }, [delayMs]);

  return ready;
}

export function MainLayout({ children, userRole, userName, onLogout }: MainLayoutProps) {
  const insideShell = useContext(MainLayoutShellContext);
  // Páginas legadas ainda envolvem MainLayout; sob o layout de /ponto só repassam o conteúdo.
  if (insideShell) {
    return <>{children}</>;
  }

  return (
    <MainLayoutShell
      userRole={userRole}
      userName={userName}
      onLogout={onLogout}
    >
      {children}
    </MainLayoutShell>
  );
}

function MainLayoutShell({ children, userRole, userName, onLogout }: MainLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const defaultLogout = useLogout();
  const handleLogout = onLogout ?? defaultLogout;
  // SSR + hidratação: mesmo valor (só pathname). localStorage entra no useLayoutEffect.
  const [isCollapsed, setIsCollapsed] = useState(() => resolveSsrSidebarCollapsed(pathname));
  const [layoutSynced, setLayoutSynced] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [pageRevealReady, setPageRevealReady] = useState(false);
  const [pageFromReload, setPageFromReload] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const { user, canAccessCollaborationTools, isLoading: permissionsLoading, isLinkedEmpreiteiro } = usePermissions();
  const displayName = userName || user?.name || '';
  const displayRole = (userRole || user?.role || 'EMPLOYEE') as MainLayoutProps['userRole'];
  const realtimeReady = useDeferredRealtimeReady();
  const realtimeUserId =
    realtimeReady && canAccessCollaborationTools ? user?.id : undefined;
  const nativeCall = useNativeWebRTCCall({ userId: realtimeUserId });
  useChatSounds({ userId: realtimeUserId, callPhase: nativeCall.phase });

  useEffect(() => {
    let cancelled = false;
    const safety = window.setTimeout(() => {
      if (!cancelled) setPageRevealReady(true);
    }, 1000);

    void bootAuthenticatedPageReveal().then((result) => {
      if (cancelled) return;
      setPageFromReload(result.fromReload);
      setPageRevealReady(true);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(safety);
    };
  }, []);
  useModalOverlayObserver();
  usePageActivityTracker();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('app-shell-locked');
    return () => {
      root.classList.remove('app-shell-locked');
    };
  }, []);

  useEffect(() => {
    if (permissionsLoading || !isLinkedEmpreiteiro) return;
    if (isEmpreiteiroAllowedPath(pathname)) return;
    router.replace(EMPREITEIROS_PATH);
  }, [permissionsLoading, isLinkedEmpreiteiro, pathname, router]);

  useEffect(() => {
    if (permissionsLoading || canAccessCollaborationTools) return;
    if (!isSociosBlockedCollaborationPath(pathname)) return;
    router.replace(isLinkedEmpreiteiro ? EMPREITEIROS_PATH : '/ponto/home');
  }, [permissionsLoading, canAccessCollaborationTools, isLinkedEmpreiteiro, pathname, router]);

  const resetShellScroll = useCallback(() => {
    const shell = shellRef.current;
    if (!shell) return;
    if (shell.scrollTop !== 0) shell.scrollTop = 0;
    if (shell.scrollLeft !== 0) shell.scrollLeft = 0;
  }, []);

  useLayoutEffect(() => {
    setIsCollapsed(resolveClientSidebarCollapsed(pathname));
    setLayoutSynced(true);
    // Garante que a sidebar não fique bloqueada se um overlay ficou preso no DOM.
    syncModalOpenClass();
    // Troca de rota (ex.: abrir/trocar revisão) pode fazer o browser rolar o shell
    // horizontalmente se a coluna principal estourar a largura — corrige no mesmo frame.
    resetShellScroll();
  }, [pathname, resetShellScroll]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const onFocusIn = () => {
      resetShellScroll();
      requestAnimationFrame(resetShellScroll);
    };

    shell.addEventListener('focusin', onFocusIn, true);
    return () => shell.removeEventListener('focusin', onFocusIn, true);
  }, [resetShellScroll]);

  const handleMenuToggle = useCallback((collapsed: boolean) => {
    setIsCollapsed((prev) => (prev === collapsed ? prev : collapsed));
  }, []);

  const handleOpenChangePassword = useCallback(() => {
    setIsChangePasswordOpen(true);
  }, []);

  const isFormularioEditorRoute =
    pathname != null &&
    /^\/ponto\/formularios\/[^/]+$/.test(pathname);

  const isFullBleedRoute = pathname != null && (
    pathname === '/ponto/conversas' ||
    pathname.startsWith('/ponto/conversas/') ||
    pathname === '/ponto/flow' ||
    pathname === '/ponto/central-de-atendimentos' ||
    pathname.startsWith('/ponto/flow') ||
    isFormularioEditorRoute
  );

  // Telas que ocupam a altura exata da janela e rolam por dentro (planilha do orçamento, quadro do
  // Tasks, agenda, drive). O rodapé com o CNPJ embaixo delas fazia a página de fora rolar também.
  const isTelaDoOrcamento =
    pathname != null && (pathname === '/ponto/orcamento' || /^\/ponto\/orcamentos\/[^/]+\/[^/]+/.test(pathname));
  const isTelaDaAlturaDaJanela = pathname != null && (
    isTelaDoOrcamento ||
    pathname === '/ponto/kanban' ||
    pathname.startsWith('/ponto/kanban/') ||
    pathname === '/ponto/agenda' ||
    pathname === '/ponto/drive'
  );

  return (
    <MainLayoutShellContext.Provider value={true}>
      <NativeCallProvider value={nativeCall}>
        <div
          ref={shellRef}
          className="app-theme-bg h-[100dvh] max-h-[100dvh] max-w-[100vw] overflow-x-clip overflow-y-hidden"
          // Foco em elemento fora da área visível pode rolar este container mesmo com
          // overflow hidden, escondendo a topbar e cortando a página.
          onScroll={(event) => {
            const el = event.currentTarget;
            if (el.scrollTop !== 0) el.scrollTop = 0;
            if (el.scrollLeft !== 0) el.scrollLeft = 0;
          }}
        >
          <Sidebar
            userRole={displayRole}
            userName={displayName}
            onLogout={handleLogout}
            onMenuToggle={handleMenuToggle}
            onOpenChangePassword={handleOpenChangePassword}
          />

          {/* Main Content — width calc evita (100% + margin-left) estourar o shell e
              “puxar” a sidebar/navbar para a esquerda ao abrir orçamento/trocar revisão. */}
          <div
            className={`flex h-full min-h-0 min-w-0 flex-col ${
              layoutSynced
                ? `transition-[margin-left,width] ${SIDEBAR_TRANSITION_CLASS}`
                : ''
            } ${
              isCollapsed
                ? 'lg:ml-20 lg:w-[calc(100%-5rem)]'
                : 'lg:ml-[23rem] lg:w-[calc(100%-23rem)]'
            }`}
          >
            <TopNavbar
              userName={displayName}
              onLogout={handleLogout}
              onOpenChangePassword={handleOpenChangePassword}
            />
            <ImpersonationBanner />
            <main
              className={
                isFullBleedRoute
                  ? 'app-page-scroll app-thin-scroll min-h-0 min-w-0 flex-1 overflow-hidden p-0'
                  : 'app-page-scroll app-thin-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-3 sm:px-4 sm:py-4 lg:p-8'
              }
            >
              <PageEnter
                ready={pageRevealReady}
                fromReload={pageFromReload}
                className={isFullBleedRoute ? 'h-full min-h-0' : ''}
              >
                {children}
              </PageEnter>
              {isFullBleedRoute || isTelaDaAlturaDaJanela ? null : <CompanyIdentification className="rodape-empresa mt-8" />}
            </main>
          </div>

          {SHOW_CHAT_FLOAT_BUTTON && canAccessCollaborationTools ? <ChatWidgetLazy /> : null}

          {canAccessCollaborationTools ? <MiniChats /> : null}

          <NativeCallOverlay
            call={nativeCall}
            localAvatarUrl={user?.profilePhotoUrl ?? null}
            localDisplayName={user?.name ?? null}
          />

          <ChangePasswordModal
            isOpen={isChangePasswordOpen}
            onClose={() => setIsChangePasswordOpen(false)}
            onSuccess={() => {
              setIsChangePasswordOpen(false);
              queryClient.invalidateQueries({ queryKey: ['user'] });
            }}
          />
          <ScheduledNewsGate userId={user?.id} />
          <ProfileSetupGate />
          <GennecyFeedback userId={user?.id} />
        </div>
      </NativeCallProvider>
    </MainLayoutShellContext.Provider>
  );
}
