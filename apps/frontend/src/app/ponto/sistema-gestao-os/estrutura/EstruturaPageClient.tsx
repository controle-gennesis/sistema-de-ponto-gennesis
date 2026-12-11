'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import api from '@/lib/api';
import {
  fetchEstrutura,
  type EstruturaOrgao,
  type EstruturaPredio,
  type EstruturaUnidade
} from '@/components/gestao-os/estruturaTypes';

/** Estrutura organizacional (req 03): Órgão → Unidade → Prédio → Setor → Local. */

const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnSm = 'rounded-md px-2 py-1 text-xs font-medium';
const btnLink = `${btnSm} text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/30`;
const btnPrimary = 'rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const errMsg = (e: unknown, f: string) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message || f;

function Badge({ children, tone = 'gray' }: { children: React.ReactNode; tone?: 'gray' | 'blue' | 'amber' | 'red' }) {
  const tones = {
    gray: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
    blue: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
    red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200'
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export default function EstruturaPageClient() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };
  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const { data: tree, isLoading, error } = useQuery({ queryKey: ['gestao-os-estrutura'], queryFn: fetchEstrutura, retry: false });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['gestao-os-estrutura'] });
  const [newOrgao, setNewOrgao] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível salvar'));
    } finally {
      setBusy(false);
    }
  };

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;
  const orgaos = tree?.orgaos ?? [];
  const unidadeOptions = orgaos.flatMap((o) => o.unidades.filter((u) => u.isActive).map((u) => ({ id: u.id, label: `${o.name} › ${u.name}` })));
  const ctx = { orgaos, unidadeOptions, run, busy };

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/estrutura">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Estrutura organizacional"
            description="Níveis da organização: Órgão → Unidade → Prédio → Setor → Local. A abrangência de cada usuário (o que ele pode ver) é definida sobre esta árvore, na ficha do funcionário."
          />
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
            <input className={`${inputClass} min-w-[260px] flex-1`} placeholder="Nome do novo órgão (ex.: Superintendência no RN)" value={newOrgao} onChange={(e) => setNewOrgao(e.target.value)} />
            <button
              type="button"
              className={btnPrimary}
              disabled={busy || newOrgao.trim().length < 2}
              onClick={() => run(async () => { await api.post('/gestao-os/estrutura/orgaos', { name: newOrgao }); setNewOrgao(''); }, 'Órgão criado')}
            >
              Novo órgão
            </button>
          </div>
          {isLoading ? (
            <Loading message="Carregando estrutura..." />
          ) : error ? (
            <p className="text-sm text-red-600">{errMsg(error, 'Não foi possível carregar a estrutura.')}</p>
          ) : (
            <div className="space-y-4">
              {orgaos.map((o) => (
                <OrgaoNode key={o.id} orgao={o} ctx={ctx} />
              ))}
              {tree?.prediosSemOrgao?.length ? (
                <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50/50 p-4 dark:border-amber-700 dark:bg-amber-900/10">
                  <div className="mb-2 text-sm font-semibold text-amber-900 dark:text-amber-200">Prédios ainda sem unidade</div>
                  <div className="space-y-2">
                    {tree.prediosSemOrgao.map((p) => (
                      <PredioNode key={p.id} predio={p} ctx={ctx} />
                    ))}
                  </div>
                </div>
              ) : null}
              {!orgaos.length && !tree?.prediosSemOrgao?.length ? <p className="text-sm text-gray-500">Nenhum órgão cadastrado.</p> : null}
            </div>
          )}
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}

type Ctx = {
  orgaos: EstruturaOrgao[];
  unidadeOptions: Array<{ id: string; label: string }>;
  run: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
  busy: boolean;
};

function InlineRename({ value, onSave, onCancel }: { value: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  return (
    <span className="inline-flex items-center gap-1">
      <input className={inputClass} value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      <button type="button" className={btnLink} onClick={() => onSave(v)}>
        Salvar
      </button>
      <button type="button" className={btnSm} onClick={onCancel}>
        Cancelar
      </button>
    </span>
  );
}

function OrgaoNode({ orgao, ctx }: { orgao: EstruturaOrgao; ctx: Ctx }) {
  const [renaming, setRenaming] = useState(false);
  const [newUnidade, setNewUnidade] = useState('');
  return (
    <div className={`rounded-lg border bg-white p-4 dark:bg-gray-900 ${orgao.isActive ? 'border-gray-200 dark:border-gray-700' : 'border-gray-200 opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="blue">Órgão</Badge>
        {renaming ? (
          <InlineRename
            value={orgao.name}
            onCancel={() => setRenaming(false)}
            onSave={(name) => ctx.run(async () => { await api.patch(`/gestao-os/estrutura/orgaos/${orgao.id}`, { name }); setRenaming(false); }, 'Órgão renomeado')}
          />
        ) : (
          <span className="text-base font-semibold text-gray-900 dark:text-gray-100">{orgao.name}</span>
        )}
        {!orgao.isActive ? <Badge tone="red">inativo</Badge> : null}
        {orgao.users ? <Badge>{orgao.users} usuário(s) com abrangência aqui</Badge> : null}
        <span className="ml-auto flex gap-1">
          <button type="button" className={btnLink} onClick={() => setRenaming(true)}>
            Renomear
          </button>
          <button
            type="button"
            className={btnLink}
            onClick={() => ctx.run(() => api.patch(`/gestao-os/estrutura/orgaos/${orgao.id}`, { isActive: !orgao.isActive }), orgao.isActive ? 'Órgão inativado' : 'Órgão reativado')}
          >
            {orgao.isActive ? 'Inativar' : 'Reativar'}
          </button>
        </span>
      </div>
      <div className="mt-3 space-y-3 border-l-2 border-gray-100 pl-4 dark:border-gray-800">
        {orgao.unidades.map((u) => (
          <UnidadeNode key={u.id} unidade={u} orgaoId={orgao.id} ctx={ctx} />
        ))}
        {orgao.prediosSemUnidade.map((p) => (
          <PredioNode key={p.id} predio={p} ctx={ctx} />
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <input className={inputClass} placeholder="Nova unidade (ex.: Unidade Natal)" value={newUnidade} onChange={(e) => setNewUnidade(e.target.value)} />
          <button
            type="button"
            className={btnLink}
            disabled={ctx.busy || newUnidade.trim().length < 2}
            onClick={() => ctx.run(async () => { await api.post('/gestao-os/estrutura/unidades', { orgaoId: orgao.id, name: newUnidade }); setNewUnidade(''); }, 'Unidade criada')}
          >
            + Adicionar unidade
          </button>
        </div>
      </div>
    </div>
  );
}

function UnidadeNode({ unidade, orgaoId, ctx }: { unidade: EstruturaUnidade; orgaoId: string; ctx: Ctx }) {
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  return (
    <div className={unidade.isActive ? '' : 'opacity-60'}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="amber">Unidade</Badge>
        {renaming ? (
          <InlineRename
            value={unidade.name}
            onCancel={() => setRenaming(false)}
            onSave={(name) => ctx.run(async () => { await api.patch(`/gestao-os/estrutura/unidades/${unidade.id}`, { name }); setRenaming(false); }, 'Unidade renomeada')}
          />
        ) : (
          <span className="font-medium text-gray-900 dark:text-gray-100">{unidade.name}</span>
        )}
        {!unidade.isActive ? <Badge tone="red">inativa</Badge> : null}
        {unidade.users ? <Badge>{unidade.users} usuário(s) com abrangência aqui</Badge> : null}
        <span className="ml-auto flex flex-wrap gap-1">
          {moving ? (
            <select
              className={inputClass}
              defaultValue=""
              onChange={(e) => e.target.value && ctx.run(async () => { await api.patch(`/gestao-os/estrutura/unidades/${unidade.id}`, { orgaoId: e.target.value }); setMoving(false); }, 'Unidade movida (os prédios foram junto)')}
            >
              <option value="">Mover para o órgão…</option>
              {ctx.orgaos.filter((o) => o.id !== orgaoId && o.isActive).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" className={btnLink} onClick={() => setMoving(true)}>
              Mover
            </button>
          )}
          <button type="button" className={btnLink} onClick={() => setRenaming(true)}>
            Renomear
          </button>
          <button
            type="button"
            className={btnLink}
            onClick={() => ctx.run(() => api.patch(`/gestao-os/estrutura/unidades/${unidade.id}`, { isActive: !unidade.isActive }), unidade.isActive ? 'Unidade inativada' : 'Unidade reativada')}
          >
            {unidade.isActive ? 'Inativar' : 'Reativar'}
          </button>
        </span>
      </div>
      <div className="mt-2 space-y-2 border-l-2 border-gray-100 pl-4 dark:border-gray-800">
        {unidade.predios.map((p) => (
          <PredioNode key={p.id} predio={p} ctx={ctx} currentUnidadeId={unidade.id} />
        ))}
        {!unidade.predios.length ? <p className="text-xs text-gray-500">Nenhum prédio nesta unidade. Ligue um prédio pelo botão “Mover” dele.</p> : null}
      </div>
    </div>
  );
}

function PredioNode({ predio, ctx, currentUnidadeId }: { predio: EstruturaPredio; ctx: Ctx; currentUnidadeId?: string }) {
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  return (
    <div className={predio.isActive ? '' : 'opacity-60'}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge>Prédio</Badge>
        <button type="button" className="font-medium text-gray-900 hover:underline dark:text-gray-100" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} {predio.name}
        </button>
        <span className="text-xs text-gray-500">
          {predio.sectors.length} setor(es) · {predio.workOrders} OS
        </span>
        {predio.users ? <Badge>{predio.users} usuário(s) com abrangência aqui</Badge> : null}
        <span className="ml-auto">
          {moving ? (
            <select
              className={inputClass}
              defaultValue=""
              onChange={(e) =>
                e.target.value &&
                ctx.run(async () => {
                  await api.patch(`/gestao-os/estrutura/predios/${predio.id}`, { unidadeId: e.target.value === '-' ? null : e.target.value });
                  setMoving(false);
                }, 'Prédio movido')
              }
            >
              <option value="">Ligar à unidade…</option>
              {ctx.unidadeOptions.filter((u) => u.id !== currentUnidadeId).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
              {currentUnidadeId ? <option value="-">(tirar da unidade)</option> : null}
            </select>
          ) : (
            <button type="button" className={btnLink} onClick={() => setMoving(true)}>
              Mover
            </button>
          )}
        </span>
      </div>
      {open ? (
        <div className="ml-6 mt-1 space-y-1 border-l-2 border-gray-100 pl-4 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
          {predio.sectors.map((s) => (
            <div key={s.id}>
              <span className="font-medium">Setor:</span> {s.name}
              {s.places.length ? <span> — Locais: {s.places.map((pl) => pl.name).join(', ')}</span> : null}
            </div>
          ))}
          {!predio.sectors.length ? <div>Sem setores.</div> : null}
          <div className="text-gray-400">Setores, locais e ativos são cadastrados em Locais e Ativos.</div>
        </div>
      ) : null}
    </div>
  );
}
