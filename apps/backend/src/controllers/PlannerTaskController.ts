import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { createError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { sendPushToUsers } from '../services/PushNotificationService';

/** Lista que não existe no banco: junta o que outras pessoas atribuíram a quem está pedindo. */
const LISTA_ATRIBUIDAS = 'assigned';

const PESSOA = { select: { id: true, name: true, profilePhotoUrl: true } } as const;
const COM_PESSOAS = {
  user: PESSOA,
  assignees: { orderBy: { createdAt: 'asc' }, include: { user: PESSOA } },
} satisfies Prisma.PlannerTaskInclude;

const ORDEM: Prisma.PlannerTaskOrderByWithRelationInput[] = [
  { completed: 'asc' },
  { starred: 'desc' },
  { dueDate: 'asc' },
  { position: 'asc' },
  { createdAt: 'desc' },
];

type TarefaComPessoas = Prisma.PlannerTaskGetPayload<{ include: typeof COM_PESSOAS }>;

/** Formato que o app recebe. Quem só recebeu a tarefa não vê a lista nem a estrela do dono. */
function paraResposta(task: TarefaComPessoas, userId: string) {
  const { user, assignees, ...campos } = task;
  const isOwner = task.userId === userId;
  return {
    ...campos,
    listId: isOwner ? task.listId : LISTA_ATRIBUIDAS,
    starred: isOwner ? task.starred : false,
    isOwner,
    owner: user,
    assignees: assignees.map((a) => a.user),
  };
}

/** Tarefas que a pessoa enxerga: as dela e as que atribuíram a ela. */
const visiveisPara = (userId: string): Prisma.PlannerTaskWhereInput => ({
  OR: [{ userId }, { assignees: { some: { userId } } }],
});

/** Ids pedidos que são de usuários ativos, sem o próprio dono. */
async function lerResponsaveis(value: unknown, donoId: string): Promise<string[]> {
  if (!Array.isArray(value)) throw createError('Responsáveis inválidos', 400);
  const ids = [...new Set(value.map((v) => String(v || '').trim()))].filter((id) => id && id !== donoId);
  if (!ids.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } });
  if (users.length !== ids.length) throw createError('Pessoa não encontrada', 404);
  return ids;
}

function avisar(userIds: string[], title: string, body: string, taskId: string) {
  if (userIds.length) void sendPushToUsers(userIds, { title, body, data: { type: 'planner-task', taskId } });
}

/** Aceita YYYY-MM-DD, YYYY-MM-DDTHH:mm ou ISO completo (fuso local). */
function parseDueDateTime(value: unknown): Date | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const raw = String(value).trim();

  const localDt = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (localDt) {
    return new Date(
      Number(localDt[1]),
      Number(localDt[2]) - 1,
      Number(localDt[3]),
      Number(localDt[4]),
      Number(localDt[5]),
      Number(localDt[6] || 0),
      0
    );
  }

  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
      9,
      0,
      0,
      0
    );
  }

  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function parseDate(value: unknown): Date | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

async function ensureDefaultList(userId: string) {
  const existing = await prisma.plannerTaskList.findFirst({
    where: { userId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });
  if (existing) return existing;
  return prisma.plannerTaskList.create({
    data: { userId, title: 'Minhas tarefas', position: 0 },
  });
}

export class PlannerTaskController {
  async listLists(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      await ensureDefaultList(userId);
      const [lists, recebidas] = await Promise.all([
        prisma.plannerTaskList.findMany({
          where: { userId },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          include: { tasks: { orderBy: ORDEM, include: COM_PESSOAS } },
        }),
        prisma.plannerTask.findMany({
          where: { userId: { not: userId }, assignees: { some: { userId } } },
          orderBy: ORDEM,
          include: COM_PESSOAS,
        }),
      ]);
      const data: unknown[] = lists.map((l) => ({ ...l, tasks: l.tasks.map((t) => paraResposta(t, userId)) }));
      if (recebidas.length) {
        data.push({
          id: LISTA_ATRIBUIDAS,
          userId,
          title: 'Atribuídas a mim',
          position: lists.length,
          tasks: recebidas.map((t) => paraResposta(t, userId)),
        });
      }
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async createList(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const title = String(req.body?.title || '').trim() || 'Lista sem nome';
      const maxPos = await prisma.plannerTaskList.aggregate({
        where: { userId },
        _max: { position: true },
      });
      const created = await prisma.plannerTaskList.create({
        data: {
          userId,
          title,
          position: (maxPos._max.position ?? -1) + 1,
        },
        include: { tasks: true },
      });
      res.status(201).json({ success: true, data: created });
    } catch (error) {
      next(error);
    }
  }

  async updateList(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const id = String(req.params.id || '');
      const existing = await prisma.plannerTaskList.findFirst({ where: { id, userId } });
      if (!existing) throw createError('Lista não encontrada', 404);

      const data: { title?: string; position?: number } = {};
      if (req.body?.title !== undefined) {
        const title = String(req.body.title || '').trim();
        if (!title) throw createError('Título é obrigatório', 400);
        data.title = title;
      }
      if (req.body?.position !== undefined) {
        const pos = Number(req.body.position);
        if (!Number.isNaN(pos)) data.position = pos;
      }

      const updated = await prisma.plannerTaskList.update({
        where: { id },
        data,
        include: { tasks: { orderBy: ORDEM, include: COM_PESSOAS } },
      });
      res.json({ success: true, data: { ...updated, tasks: updated.tasks.map((t) => paraResposta(t, userId)) } });
    } catch (error) {
      next(error);
    }
  }

  async deleteList(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const id = String(req.params.id || '');
      const existing = await prisma.plannerTaskList.findFirst({ where: { id, userId } });
      if (!existing) throw createError('Lista não encontrada', 404);

      const count = await prisma.plannerTaskList.count({ where: { userId } });
      if (count <= 1) throw createError('Não é possível excluir a única lista', 400);

      await prisma.plannerTaskList.delete({ where: { id } });
      res.json({ success: true, data: { id } });
    } catch (error) {
      next(error);
    }
  }

  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const from = parseDate(req.query.from);
      const to = parseDate(req.query.to);
      const onlyWithDue = String(req.query.withDue || '') === '1';
      const includeCompleted = String(req.query.includeCompleted || '1') !== '0';
      const listId = req.query.listId ? String(req.query.listId) : undefined;

      const filtros: Prisma.PlannerTaskWhereInput[] = [visiveisPara(userId)];
      if (listId === LISTA_ATRIBUIDAS) filtros.push({ userId: { not: userId } });
      else if (listId) filtros.push({ userId, listId });
      if (!includeCompleted) filtros.push({ completed: false });
      if (onlyWithDue) filtros.push({ dueDate: { not: null } });
      if (from || to) filtros.push({ dueDate: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } });

      const tasks = await prisma.plannerTask.findMany({
        where: { AND: filtros },
        orderBy: ORDEM,
        include: COM_PESSOAS,
      });

      res.json({ success: true, data: tasks.map((t) => paraResposta(t, userId)) });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const title = String(req.body?.title || '').trim();
      if (!title) throw createError('Título é obrigatório', 400);

      let listId = String(req.body?.listId || '').trim();
      if (listId === LISTA_ATRIBUIDAS) listId = '';
      const responsaveis =
        req.body?.assigneeIds === undefined ? [] : await lerResponsaveis(req.body.assigneeIds, userId);
      if (listId) {
        const list = await prisma.plannerTaskList.findFirst({ where: { id: listId, userId } });
        if (!list) throw createError('Lista não encontrada', 404);
      } else {
        const defaultList = await ensureDefaultList(userId);
        listId = defaultList.id;
      }

      const maxPos = await prisma.plannerTask.aggregate({
        where: { userId, listId, completed: false },
        _max: { position: true },
      });

      const created = await prisma.plannerTask.create({
        data: {
          userId,
          listId,
          title,
          notes: String(req.body?.notes || '').trim(),
          dueDate: parseDueDateTime(req.body?.dueDate),
          starred: Boolean(req.body?.starred),
          position: (maxPos._max.position ?? 0) + 1,
          assignees: { create: responsaveis.map((id) => ({ userId: id })) },
        },
        include: COM_PESSOAS,
      });

      avisar(responsaveis, 'Nova tarefa para você', `${created.user.name}: ${created.title}`, created.id);

      res.status(201).json({ success: true, data: paraResposta(created, userId) });
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const id = String(req.params.id || '');
      const existing = await prisma.plannerTask.findFirst({
        where: { id, ...visiveisPara(userId) },
        include: { assignees: { select: { userId: true } } },
      });
      if (!existing) throw createError('Tarefa não encontrada', 404);
      const isOwner = existing.userId === userId;
      if (!isOwner && Object.keys(req.body || {}).some((campo) => campo !== 'completed')) {
        throw createError('Só quem criou a tarefa pode editá-la', 403);
      }

      const data: {
        title?: string;
        notes?: string;
        dueDate?: Date | null;
        starred?: boolean;
        completed?: boolean;
        completedAt?: Date | null;
        position?: number;
        listId?: string;
      } = {};

      if (req.body?.title !== undefined) {
        const title = String(req.body.title || '').trim();
        if (!title) throw createError('Título é obrigatório', 400);
        data.title = title;
      }
      if (req.body?.notes !== undefined) data.notes = String(req.body.notes || '').trim();
      if (req.body?.dueDate !== undefined) {
        data.dueDate =
          req.body.dueDate === null || req.body.dueDate === ''
            ? null
            : parseDueDateTime(req.body.dueDate);
      }
      if (req.body?.starred !== undefined) data.starred = Boolean(req.body.starred);
      if (req.body?.position !== undefined) {
        const pos = Number(req.body.position);
        if (!Number.isNaN(pos)) data.position = pos;
      }
      if (req.body?.listId !== undefined) {
        const listId = String(req.body.listId || '').trim();
        const list = await prisma.plannerTaskList.findFirst({ where: { id: listId, userId } });
        if (!list) throw createError('Lista não encontrada', 404);
        data.listId = listId;
      }
      if (req.body?.completed !== undefined) {
        const completed = Boolean(req.body.completed);
        data.completed = completed;
        data.completedAt = completed ? new Date() : null;
      }

      let novos: string[] = [];
      let responsaveis: Prisma.PlannerTaskUpdateInput['assignees'];
      if (req.body?.assigneeIds !== undefined) {
        const ids = await lerResponsaveis(req.body.assigneeIds, userId);
        const antes = existing.assignees.map((a) => a.userId);
        novos = ids.filter((i) => !antes.includes(i));
        responsaveis = {
          deleteMany: { userId: { notIn: ids } },
          create: novos.map((i) => ({ userId: i })),
        };
      }

      const updated = await prisma.plannerTask.update({
        where: { id },
        data: { ...data, ...(responsaveis ? { assignees: responsaveis } : {}) } as Prisma.PlannerTaskUncheckedUpdateInput,
        include: COM_PESSOAS,
      });

      avisar(novos, 'Nova tarefa para você', `${updated.user.name}: ${updated.title}`, id);
      // Quem passou a tarefa fica sabendo quando outra pessoa a conclui.
      if (!isOwner && data.completed && !existing.completed) {
        const quem = updated.assignees.find((a) => a.userId === userId)?.user.name ?? 'Alguém';
        avisar([updated.userId], 'Tarefa concluída', `${quem} concluiu: ${updated.title}`, id);
      }

      res.json({ success: true, data: paraResposta(updated, userId) });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const id = String(req.params.id || '');
      const existing = await prisma.plannerTask.findFirst({ where: { id, ...visiveisPara(userId) } });
      if (!existing) throw createError('Tarefa não encontrada', 404);
      if (existing.userId !== userId) throw createError('Só quem criou a tarefa pode excluí-la', 403);
      await prisma.plannerTask.delete({ where: { id } });
      res.json({ success: true, data: { id } });
    } catch (error) {
      next(error);
    }
  }
}
