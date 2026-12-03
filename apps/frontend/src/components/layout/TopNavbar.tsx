'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import {
  Activity,
  ArrowLeft,
  Camera,
  ChevronRight,
  Database,
  Headphones,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Settings,
  Star,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import api from '@/lib/api';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { resolveBreadcrumbs, appendBreadcrumbEntity } from '@/lib/pageTitle';
import { isDriveItemDrag, readDriveItemDrag } from '@/components/drive/driveItemDrag';
import { usePermissions } from '@/hooks/usePermissions';
import { useTheme } from '@/context/ThemeContext';
import { usePageTitleOverride } from '@/context/PageTitleContext';
import { CircularPhotoCropModal } from '@/components/conversas/CircularPhotoCropModal';
import { NotificationsDropdown } from '@/components/layout/NotificationsDropdown';
import { NotificationCountBadge } from '@/components/ui/NotificationCountBadge';
import { NavSearch } from '@/components/layout/NavSearch';
import { NavTooltip } from '@/components/layout/NavTooltip';
import { dispatchOpenMobileSidebar, dispatchCloseMobileSidebar, LAYOUT_CHROME } from '@/lib/layoutChrome';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { OrcamentoRevisaoBadge } from '@/components/orcamento/OrcamentoRevisaoBadge';

interface TopNavbarProps {
  userName: string;
  onLogout: () => void;
  onOpenChangePassword?: () => void;
}

function getInitials(name: string | undefined | null) {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.substring(0, 2).toUpperCase();
}

function ThemeToggle({ isDark, onToggle }: { isDark: boolean; onToggle: () => void }) {
  return (
    <>
      {/* Mobile: botão compacto */}
      <button
        type="button"
        onClick={onToggle}
        aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
        title={isDark ? 'Modo claro' : 'Modo escuro'}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 transition-colors hover:bg-gray-200/80 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 sm:hidden"
      >
        {isDark ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5" />}
      </button>

      {/* Desktop: pill animado */}
      <button
        type="button"
        onClick={onToggle}
        aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
        title={isDark ? 'Modo claro' : 'Modo escuro'}
        className={`theme-toggle relative hidden h-10 w-[4.5rem] shrink-0 items-center rounded-full p-1 transition-[background-color,box-shadow] duration-500 ease-out sm:flex ${
          isDark
            ? 'bg-slate-800 shadow-[inset_0_2px_6px_rgba(0,0,0,0.65),inset_0_-1px_2px_rgba(255,255,255,0.06)]'
            : 'bg-sky-100 shadow-[inset_0_2px_6px_rgba(15,23,42,0.22),inset_0_-1px_2px_rgba(255,255,255,0.7)]'
        }`}
      >
      {/* Brilho do céu / noite — clipado pra não vazar do pill */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
      >
        <span
          className={`absolute inset-0 transition-opacity duration-500 ${
            isDark
              ? 'opacity-100 bg-[radial-gradient(circle_at_75%_30%,rgba(99,102,241,0.35),transparent_55%)]'
              : 'opacity-100 bg-[radial-gradient(circle_at_25%_20%,rgba(253,224,71,0.45),transparent_50%)]'
          }`}
        />
        <span
          className={`theme-toggle-stars absolute inset-0 transition-opacity duration-500 ${
            isDark ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <span className="absolute right-2.5 top-2 size-0.5 rounded-full bg-white/90" />
          <span className="absolute right-4 top-3.5 size-[3px] rounded-full bg-white/70" />
          <span className="absolute bottom-2 right-3 size-0.5 rounded-full bg-white/80" />
        </span>
      </span>

      {/* Knob — acima da sombra inset da borda, com sombra normal */}
      <span
        aria-hidden
        className={`theme-toggle-knob pointer-events-none absolute left-1 top-1 z-20 size-8 rounded-full transition-transform duration-500 ease-[cubic-bezier(0.34,1.45,0.64,1)] ${
          isDark
            ? 'translate-x-0 bg-slate-200 shadow-[0_2px_6px_rgba(0,0,0,0.45),0_1px_2px_rgba(0,0,0,0.25)]'
            : 'translate-x-8 bg-white shadow-[0_2px_6px_rgba(15,23,42,0.22),0_1px_2px_rgba(15,23,42,0.12)]'
        }`}
      />

      <span className="relative z-30 grid w-full grid-cols-2 items-center">
        <span className="flex items-center justify-center">
          <Moon
            className={`h-4 w-4 transition-all duration-500 ease-out ${
              isDark
                ? 'theme-toggle-moon-active scale-110 text-slate-800'
                : 'scale-90 rotate-[-25deg] text-slate-400/70'
            }`}
          />
        </span>
        <span className="flex items-center justify-center">
          <Sun
            className={`h-4 w-4 transition-all duration-500 ease-out ${
              !isDark
                ? 'scale-110 text-amber-400'
                : 'scale-90 rotate-90 text-slate-500/60'
            }`}
          />
        </span>
      </span>
    </button>
    </>
  );
}

/** Páginas que são um desdobramento de outra: seta de voltar antes do breadcrumb. */
const BACK_LINKS: Record<string, { href: string; label: string }> = {
  '/ponto/controle-boletos/dashboard': { href: '/ponto/controle-boletos', label: 'Voltar para Controle de Boletos' },
};

export function TopNavbar({
  userName,
  onLogout,
  onOpenChangePassword,
}: TopNavbarProps) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const {
    user,
    userDepartment,
    userPosition,
    canAccessCollaborationTools,
    isLinkedEmpreiteiro,
    isAdministrator,
    isDepartmentProjetos,
  } = usePermissions();
  /** Central de Atendimentos: só o setor de Projetos (e administradores). */
  const canSeeCentralAtendimentos = !isLinkedEmpreiteiro && (isAdministrator || !!isDepartmentProjetos);
  const { isDark, toggleTheme } = useTheme();
  const { breadcrumbEntities } = usePageTitleOverride();
  /** Crumb que está recebendo um item arrastado por cima (Drive). */
  const [crumbDropOver, setCrumbDropOver] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileAvatarInputRef = useRef<HTMLInputElement>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileMenuPos, setProfileMenuPos] = useState<{ top: number; right: number } | null>(
    null,
  );
  const [profileCropSrc, setProfileCropSrc] = useState<string | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  // Evita mismatch de hidratação: no SSR não há localStorage/API user → "Usuário"/"US"
  const [profileReady, setProfileReady] = useState(false);

  useEffect(() => {
    setProfileReady(true);
  }, []);

  const backLink = pathname ? BACK_LINKS[pathname.replace(/\/+$/, '')] : undefined;
  const breadcrumbs = appendBreadcrumbEntity(
    resolveBreadcrumbs(pathname ?? '/'),
    breadcrumbEntities,
  );
  const displayName = user?.name || userName || 'Usuário';
  const cargoLabel = userPosition || userDepartment || 'Conta';
  const profilePhotoHref = resolveApiMediaUrl(user?.profilePhotoUrl ?? null);

  const { data: chatUnreadCount = 0 } = useQuery({
    queryKey: ['chat-unread-count', user?.id],
    queryFn: async () => {
      const res = await api.get('/chats/direct/unread/count');
      const n = Number(res.data?.data?.count ?? res.data?.count);
      return Number.isFinite(n) && n > 0 ? n : 0;
    },
    enabled: canAccessCollaborationTools && !!user?.id,
    staleTime: 15_000,
    refetchInterval: () => {
      if (typeof document === 'undefined') return 30_000;
      return document.hidden ? false : 30_000;
    },
  });

  const { data: centralPendingCount = 0 } = useQuery({
    queryKey: ['central-atendimentos-pending-count'],
    queryFn: async () => {
      const res = await api.get('/whatsapp/central-pending-count');
      const n = Number(res.data?.data?.count ?? res.data?.count);
      return Number.isFinite(n) && n > 0 ? n : 0;
    },
    enabled: canSeeCentralAtendimentos && !!user?.id,
    staleTime: 0,
    // Quase ao vivo: a contagem é leve e só roda com a aba visível.
    refetchInterval: () => {
      if (typeof document === 'undefined') return 3_000;
      return document.hidden ? false : 3_000;
    },
    refetchOnWindowFocus: true,
  });

  const uploadProfilePhotoMutation = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append('profileAvatar', file);
      await api.patch('/auth/me/photo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user'] });
      toast.success('Foto de perfil atualizada');
      setProfileMenuOpen(false);
      setProfileCropSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    },
    onError: () => toast.error('Não foi possível atualizar a foto'),
  });

  const updateProfileMenuPos = useCallback(() => {
    const el = profileTriggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setProfileMenuPos({
      top: Math.round(rect.bottom + 8),
      right: Math.round(window.innerWidth - rect.right),
    });
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) {
      setProfileMenuPos(null);
      return;
    }
    updateProfileMenuPos();
    const handleClickOutside = (event: MouseEvent) => {
      const t = event.target as Node;
      if (profileTriggerRef.current?.contains(t)) return;
      if (profileMenuRef.current?.contains(t)) return;
      setProfileMenuOpen(false);
    };
    const handleReposition = () => updateProfileMenuPos();
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [profileMenuOpen, updateProfileMenuPos]);

  useEffect(() => {
    const onCloseProfile = () => setProfileMenuOpen(false);
    window.addEventListener(LAYOUT_CHROME.CLOSE_PROFILE_MENU, onCloseProfile);
    return () => window.removeEventListener(LAYOUT_CHROME.CLOSE_PROFILE_MENU, onCloseProfile);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.matchMedia('(max-width: 639px)').matches) {
          window.dispatchEvent(new CustomEvent('app:open-mobile-search'));
        } else {
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <header
        data-app-topnav
        className="relative z-40 flex h-14 shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-3 pr-2.5 dark:border-gray-800 dark:bg-gray-900 sm:h-16 sm:gap-3 sm:pl-4 sm:pr-3 lg:gap-4 lg:pl-6"
      >
        {/* Mobile menu */}
        <button
          type="button"
          onClick={() => {
            setProfileMenuOpen(false);
            dispatchOpenMobileSidebar();
          }}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 transition-colors hover:bg-gray-200/80 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 lg:hidden"
          aria-label="Abrir menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Breadcrumb — no mobile só o último item */}
        {/* Com algo no espaço extra (ex.: seletor de quadro do Tasks), o nome da página fica cinza. */}
        <div className="flex min-w-0 flex-1 items-center gap-2 [&:has(#app-breadcrumb-slot:not(:empty))_[aria-current=page]>span]:font-normal [&:has(#app-breadcrumb-slot:not(:empty))_[aria-current=page]>span]:text-gray-400">
          {backLink ? (
            <Link
              href={backLink.href}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
              aria-label={backLink.label}
              title={backLink.label}
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          ) : null}
          <nav aria-label="Breadcrumb" className="min-w-0 max-w-full flex-1 [&:has(+#app-breadcrumb-slot:not(:empty))]:flex-none">
            {/* px/py + margens negativas: folga para o crumb "crescer" ao receber um item arrastado sem ser cortado */}
            <ol className="-mx-2 -my-1.5 flex min-w-0 items-center gap-1 overflow-hidden px-2 py-1.5 text-sm">
              {breadcrumbs.length === 0 ? (
                <li className="truncate font-semibold text-gray-900 dark:text-gray-100">Gennesis</li>
              ) : (
                breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <li
                      key={`${crumb.label}-${index}`}
                      className={`items-center gap-1 ${isLast ? 'flex min-w-0' : 'hidden shrink-0 sm:flex'}`}
                    >
                      {index > 0 ? (
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500"
                          aria-hidden
                        />
                      ) : null}
                      {isLast ? (
                        <span
                          className="flex min-w-0 max-w-full items-center gap-2"
                          title={crumb.label}
                          aria-current="page"
                        >
                          <span className="min-w-0 truncate font-semibold text-gray-900 dark:text-gray-100">
                            {crumb.label}
                          </span>
                          {crumb.badge ? (
                            <span className="shrink-0">
                              <OrcamentoRevisaoBadge
                                label={crumb.badge}
                                options={crumb.badgeMenu}
                                size="sm"
                              />
                            </span>
                          ) : null}
                          {crumb.action ? (
                            <button
                              type="button"
                              onClick={crumb.action.onClick}
                              title={crumb.action.label}
                              aria-label={crumb.action.label}
                              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <UserPlus className="h-4 w-4" />
                            </button>
                          ) : null}
                        </span>
                      ) : crumb.href ? (
                        <Link
                          href={crumb.href}
                          className="whitespace-nowrap text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                          title={crumb.label}
                        >
                          {crumb.label}
                        </Link>
                      ) : crumb.onClick ? (
                        <button
                          type="button"
                          onClick={crumb.onClick}
                          className="whitespace-nowrap text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                          title={crumb.label}
                          {...(crumb.onDropItems
                            ? {
                                'data-drop-crumb': '',
                                ...(crumbDropOver === index ? { 'data-drop-over': '' } : {}),
                                onDragOver: (e: React.DragEvent) => {
                                  if (!isDriveItemDrag(e)) return;
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                  setCrumbDropOver(index);
                                },
                                onDragLeave: () => setCrumbDropOver((v) => (v === index ? null : v)),
                                onDrop: (e: React.DragEvent) => {
                                  if (!isDriveItemDrag(e)) return;
                                  e.preventDefault();
                                  setCrumbDropOver(null);
                                  const items = readDriveItemDrag(e);
                                  if (items.length) crumb.onDropItems?.(items);
                                },
                              }
                            : {})}
                        >
                          {crumb.label}
                        </button>
                      ) : (
                        <span
                          className="whitespace-nowrap text-gray-400 dark:text-gray-500"
                          title={crumb.label}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </li>
                  );
                })
              )}
            </ol>
          </nav>
          {/* Preenchido pela própria página (portal). */}
          <div id="app-breadcrumb-slot" className="flex min-w-0 flex-1 items-center gap-1 empty:hidden" />
        </div>

        {/* Busca + ações + perfil */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          {/* Espaço para a página colocar um item no topo (ex.: "Tudo salvo" do orçamento); some quando vazio. */}
          <div id="app-topnav-extra" className="flex items-center empty:hidden" />
          {isLinkedEmpreiteiro ? null : <NavSearch inputRef={searchInputRef} />}

          {canSeeCentralAtendimentos ? (
            <NavTooltip label="Central de Atendimentos">
              <Link
                href="/ponto/central-de-atendimentos"
                aria-label={`Central de Atendimentos${centralPendingCount > 0 ? `, ${centralPendingCount} pendentes` : ''}`}
                className="notif-bell-btn central-headset-btn relative flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200/80 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                <Headphones className="central-headset-btn__icon h-5 w-5" />
                <NotificationCountBadge count={centralPendingCount} rail />
              </Link>
            </NavTooltip>
          ) : null}

          {canAccessCollaborationTools ? (
            <NavTooltip label="Chat">
              <Link
                href="/ponto/conversas"
                aria-label={`Chat${chatUnreadCount > 0 ? `, ${chatUnreadCount} não lidas` : ''}`}
                className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 transition-colors hover:bg-gray-200/80 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                <MessageCircle className="h-5 w-5" />
                <NotificationCountBadge count={chatUnreadCount} rail />
              </Link>
            </NavTooltip>
          ) : null}

          <NotificationsDropdown chatUnreadCount={chatUnreadCount} />

          <ThemeToggle isDark={isDark} onToggle={toggleTheme} />

          <button
            ref={profileTriggerRef}
            type="button"
            aria-haspopup="true"
            aria-expanded={profileMenuOpen}
            aria-label="Conta e configurações"
            onClick={() => {
              setProfileMenuOpen((v) => {
                if (!v) dispatchCloseMobileSidebar();
                return !v;
              });
            }}
            className={`profile-avatar-btn group relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-0 outline-none ring-0 focus:outline-none focus-visible:outline-none focus-visible:ring-0 sm:size-10 ${
              profileReady && profilePhotoHref
                ? 'bg-transparent'
                : 'bg-red-600'
            }`}
          >
            {profileReady && profilePhotoHref ? (
              <img
                src={profilePhotoHref}
                alt=""
                className="profile-avatar-btn__media h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="profile-avatar-btn__media text-sm font-semibold text-white">
                {profileReady ? getInitials(displayName) : '\u00A0'}
              </span>
            )}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/65 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <Settings size={18} className="text-white" />
            </span>
            {uploadProfilePhotoMutation.isPending && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                <Loader2 size={18} className="animate-spin text-white" />
              </span>
            )}
          </button>
        </div>
      </header>

      <input
        ref={profileAvatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setProfileCropSrc(URL.createObjectURL(file));
          setProfileMenuOpen(false);
          e.target.value = '';
        }}
      />

      {profileMenuOpen &&
        profileMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998]"
              aria-hidden="true"
              onClick={() => setProfileMenuOpen(false)}
            />
            <div
              ref={profileMenuRef}
              role="menu"
              data-app-topnav
              style={{
                position: 'fixed',
                top: profileMenuPos.top,
                right: profileMenuPos.right,
                zIndex: 9999,
              }}
              className="app-popover-panel w-[min(20rem,calc(100vw-1.5rem))]"
            >
              {/* Setinha saindo do botão do perfil (centro do botão = 20px da borda direita) */}
              <span
                aria-hidden="true"
                className="absolute -top-1.5 right-[14px] z-10 h-3 w-3 rotate-45 rounded-tl-sm border-l border-t border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
              />
              <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800">
              <div className="flex items-center gap-3 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => {
                    profileAvatarInputRef.current?.click();
                  }}
                  className={`group relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 ${
                    profilePhotoHref ? 'bg-gray-200 dark:bg-gray-700' : 'bg-red-600'
                  }`}
                  aria-label="Carregar foto"
                  title="Carregar foto"
                >
                  {profilePhotoHref ? (
                    <img
                      src={profilePhotoHref}
                      alt=""
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-sm font-semibold text-white">
                      {getInitials(displayName)}
                    </span>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera size={16} className="text-white" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {displayName}
                  </p>
                  <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                    {cargoLabel}
                  </p>
                </div>
              </div>

              <div className="mx-3 border-t border-gray-100 dark:border-gray-700" />

              {isAdministrator ? (
                <>
                  <div className="py-1.5">
                    {[
                      { href: '/ponto/acessos-por-pagina', label: 'Acessos por página', Icon: Users },
                      { href: '/ponto/fluig-chamadas', label: 'Chamadas ao Fluig', Icon: Activity },
                      { href: '/ponto/totvs-chamadas', label: 'Chamadas ao TOTVS', Icon: Database },
                      { href: '/ponto/avaliacoes-sistema', label: 'Avaliações do Sistema', Icon: Star },
                    ].map(({ href, label, Icon }) => (
                      <Link
                        key={href}
                        href={href}
                        role="menuitem"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/70"
                      >
                        <Icon size={16} className="shrink-0 text-gray-500 dark:text-gray-400" />
                        <span className="font-medium">{label}</span>
                      </Link>
                    ))}
                  </div>

                  <div className="mx-3 border-t border-gray-100 dark:border-gray-700" />
                </>
              ) : null}

              <div className="py-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onOpenChangePassword?.();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/70"
                >
                  <Lock size={16} className="shrink-0 text-gray-500 dark:text-gray-400" />
                  <span className="font-medium">Alterar senha</span>
                </button>
              </div>

              <div className="mx-3 border-t border-gray-100 dark:border-gray-700" />

              <div className="py-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setShowLogoutConfirm(true);
                  }}
                  className="group flex w-full items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-red-50 dark:text-gray-200 dark:hover:bg-red-900/20"
                >
                  <LogOut
                    size={16}
                    className="shrink-0 text-gray-500 group-hover:text-red-600 dark:text-gray-400 dark:group-hover:text-red-400"
                  />
                  <span className="font-medium group-hover:text-red-600 dark:group-hover:text-red-400">
                    Sair
                  </span>
                </button>
              </div>
              </div>
            </div>
          </>,
          document.body,
        )}

      {showLogoutConfirm && (
        <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowLogoutConfirm(false)} />
          <div className="app-modal-panel relative mx-4 w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
            <h3 className="mb-2 text-center text-lg font-semibold text-gray-900 dark:text-gray-100">
              Deseja sair?
            </h3>
            <p className="mb-6 text-center text-sm text-gray-600 dark:text-gray-400">
              Tem certeza que deseja sair do sistema? Você precisará fazer login novamente para
              acessar.
            </p>
            <div className="flex items-center justify-center space-x-3">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutConfirm(false);
                  onLogout();
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-red-700 dark:hover:bg-red-800"
              >
                Sair
              </button>
            </div>
          </div>
        </AppModalOverlay>
      )}

      <CircularPhotoCropModal
        open={!!profileCropSrc}
        imageSrc={profileCropSrc ?? ''}
        onClose={() => {
          if (profileCropSrc) URL.revokeObjectURL(profileCropSrc);
          setProfileCropSrc(null);
        }}
        onConfirm={async (file: File) => {
          await uploadProfilePhotoMutation.mutateAsync(file);
        }}
        onPickReplacement={(file) => {
          if (profileCropSrc) URL.revokeObjectURL(profileCropSrc);
          setProfileCropSrc(URL.createObjectURL(file));
        }}
      />
    </>
  );
}
