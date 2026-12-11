'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

/** Perfil de acesso do usuário (req 05), mostrado acima das permissões dele. */
export function UserAccessProfileBanner({ userId }: { userId: string }) {
  const { data } = useQuery({
    queryKey: ['user-access-profile', userId],
    queryFn: async () =>
      (await api.get(`/permissions/users/${userId}/profile`)).data?.data as {
        profileId: string;
        profileName: string;
        customized: boolean;
      } | null,
    enabled: !!userId,
    staleTime: 0
  });
  if (!data) return null;
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-100">
      <span className="font-semibold">Perfil: {data.profileName}</span>
      {data.customized ? (
        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
          personalizado
        </span>
      ) : null}
      <p className="mt-1 text-xs text-blue-800 dark:text-blue-200">
        {data.customized
          ? 'Esta pessoa teve ajuste individual: mudanças no perfil não sobrescrevem as permissões dela, a não ser que você aplique o perfil de novo incluindo os personalizados.'
          : 'As permissões vêm do perfil. Se mudar algo só aqui, a pessoa passa a ser "personalizada" e as próximas mudanças do perfil não a alteram.'}{' '}
        <Link href={`/ponto/perfis-acesso?perfil=${data.profileId}`} className="underline">
          Abrir o perfil
        </Link>
      </p>
    </div>
  );
}
