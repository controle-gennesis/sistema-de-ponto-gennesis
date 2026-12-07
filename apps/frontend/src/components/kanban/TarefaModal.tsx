'use client';

import React, { useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { TimePickerField } from '@/components/ui/TimePickerField';
import { KanbanMemberPickerModal } from './KanbanMemberPickerModal';
import { getKanbanInitials, resolveKanbanAvatarBg } from './kanbanAvatar';
import { usePermissions } from '@/hooks/usePermissions';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import {
  LISTA_ATRIBUIDAS,
  toDateInputValue,
  toTimeInputValue,
  type PlannerPessoa,
  type PlannerTask,
  type PlannerTaskInput,
  type PlannerTaskList,
} from '@/lib/plannerTasks';

export function FotoDaPessoa({ pessoa, className = 'h-6 w-6 text-[10px]' }: { pessoa: PlannerPessoa; className?: string }) {
  const foto = resolveApiMediaUrl(pessoa.profilePhotoUrl ?? null);
  return (
    <span
      title={pessoa.name}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white ${
        foto ? '' : resolveKanbanAvatarBg(null, pessoa.id)
      } ${className}`}
    >
      {foto ? (
        <img src={foto} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        getKanbanInitials(pessoa.name)
      )}
    </span>
  );
}

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-red-400 disabled:opacity-70 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100';
const rotulo = 'mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300';

/** Datas de atalho do prazo. */
function atalhos() {
  const hoje = new Date();
  const emDias = (n: number) => toDateInputValue(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + n));
  return [
    { label: 'Hoje', valor: emDias(0) },
    { label: 'Amanhã', valor: emDias(1) },
    { label: 'Próx. semana', valor: emDias(((8 - hoje.getDay()) % 7) || 7) },
    { label: 'Sem data', valor: '' },
  ];
}

/**
 * Criar ou editar uma tarefa: detalhes, prazo (opcional), lista e quem vai fazer.
 * Tarefa que outra pessoa atribuiu a você abre só para leitura.
 */
export function TarefaModal({
  task,
  listId,
  tituloInicial = '',
  notasIniciais = '',
  lists,
  busy,
  onClose,
  onSave,
  onToggle,
  onDelete,
}: {
  /** `null` = tarefa nova. */
  task: PlannerTask | null;
  listId: string;
  tituloInicial?: string;
  notasIniciais?: string;
  lists: PlannerTaskList[];
  busy: boolean;
  onClose: () => void;
  onSave: (data: PlannerTaskInput) => void;
  onToggle: (task: PlannerTask) => void;
  onDelete: (task: PlannerTask) => void;
}) {
  const { user: eu } = usePermissions();
  const somenteLeitura = task?.isOwner === false;
  const horaSalva = toTimeInputValue(task?.dueDate);

  const [titulo, setTitulo] = useState(task?.title ?? tituloInicial);
  const [notas, setNotas] = useState(task?.notes ?? notasIniciais);
  const [data, setData] = useState(toDateInputValue(task?.dueDate));
  // Meia-noite é o jeito de guardar "só a data" (como no app).
  const [hora, setHora] = useState(horaSalva === '00:00' ? '' : horaSalva);
  const [lista, setLista] = useState(task?.listId ?? listId);
  const [pessoas, setPessoas] = useState<PlannerPessoa[]>(task?.assignees ?? []);
  const [escolhendo, setEscolhendo] = useState(false);

  const minhasListas = lists.filter((l) => l.id !== LISTA_ATRIBUIDAS);

  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim() || somenteLeitura) return;
    onSave({
      title: titulo.trim(),
      notes: notas.trim(),
      listId: lista,
      dueDate: data ? new Date(`${data}T${hora || '00:00'}`).toISOString() : null,
      assigneeIds: pessoas.map((p) => p.id),
    });
  };

  return (
    <>
      <Modal isOpen onClose={onClose} title={task ? (somenteLeitura ? 'Tarefa' : 'Editar tarefa') : 'Nova tarefa'} size="md">
        <form onSubmit={salvar} className="space-y-4">
          {somenteLeitura && task?.owner ? (
            <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <FotoDaPessoa pessoa={task.owner} />
              Atribuída por {task.owner.name}
            </p>
          ) : null}

          <label className="block">
            <span className={rotulo}>Tarefa</span>
            <input
              autoFocus={!task}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              disabled={somenteLeitura}
              placeholder="O que precisa ser feito?"
              className={campo}
            />
          </label>

          <label className="block">
            <span className={rotulo}>Detalhes</span>
            <textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              disabled={somenteLeitura}
              rows={3}
              placeholder={somenteLeitura ? '' : 'Opcional'}
              className={`${campo} resize-y`}
            />
          </label>

          <div>
            <span className={rotulo}>Prazo (opcional)</span>
            {!somenteLeitura && (
              <div className="mb-2 flex flex-wrap gap-2">
                {atalhos().map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => {
                      setData(a.valor);
                      if (!a.valor) setHora('');
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      data === a.valor
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-gray-300 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-[1fr_9rem] gap-2">
              <DatePickerField value={data} onChange={setData} disabled={somenteLeitura} aria-label="Data" />
              <TimePickerField value={hora} onChange={setHora} disabled={somenteLeitura || !data} allowEmpty />
            </div>
          </div>

          {!somenteLeitura && minhasListas.length > 1 && (
            <label className="block">
              <span className={rotulo}>Lista</span>
              <select value={lista} onChange={(e) => setLista(e.target.value)} className={campo}>
                {minhasListas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div>
            <span className={rotulo}>Atribuída a</span>
            <div className="flex flex-wrap items-center gap-2">
              {pessoas.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-2 rounded-full bg-gray-100 py-1 pl-1 pr-2.5 text-sm text-gray-800 dark:bg-gray-700 dark:text-gray-100"
                >
                  <FotoDaPessoa pessoa={p} />
                  {p.name}
                  {!somenteLeitura && (
                    <button
                      type="button"
                      onClick={() => setPessoas((atuais) => atuais.filter((x) => x.id !== p.id))}
                      aria-label={`Remover ${p.name}`}
                      className="text-gray-400 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              ))}
              {!somenteLeitura && (
                <button
                  type="button"
                  onClick={() => setEscolhendo(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                >
                  <Plus className="h-4 w-4" />
                  Pessoa
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {task && !somenteLeitura ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onDelete(task)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-4 w-4" />
                Excluir
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              {task && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onToggle(task)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  {task.completed ? <Circle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                  {task.completed ? 'Reabrir' : 'Concluir'}
                </button>
              )}
              {!somenteLeitura && (
                <button
                  type="submit"
                  disabled={busy || !titulo.trim()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {task ? 'Salvar' : 'Adicionar'}
                </button>
              )}
            </div>
          </div>
        </form>
      </Modal>

      <KanbanMemberPickerModal
        isOpen={escolhendo}
        onClose={() => setEscolhendo(false)}
        currentUserId={eu?.id}
        excludeUserIds={[...pessoas.map((p) => p.id), ...(eu?.id ? [eu.id] : [])]}
        onSelect={(u) => {
          setPessoas((atuais) => (atuais.some((p) => p.id === u.id) ? atuais : [...atuais, u]));
          setEscolhendo(false);
        }}
      />
    </>
  );
}
