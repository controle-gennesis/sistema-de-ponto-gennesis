import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { ORCAMENTO_MODULE_KEY } from '@sistema-ponto/permission-modules';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { createError } from '../middleware/errorHandler';
import { fixMulterOriginalName } from '../lib/fixUploadFileName';

/**
 * Caixa de entrada de orçamentos: outro sistema envia a planilha (com a chave de integração) e ela fica guardada
 * até alguém, na lista de Orçamentos, escolher, completar os dados e importar.
 */
const router = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function chaveConfere(recebida: string): boolean {
  const esperada = (process.env.ORCAMENTO_INTEGRACAO_KEY || '').trim();
  if (!esperada) return false;
  const a = crypto.createHash('sha256').update(recebida).digest();
  const b = crypto.createHash('sha256').update(esperada).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Envio pelo sistema externo: `POST /api/orcamento-caixa/enviar` com o cabeçalho `x-api-key` e o campo `file`. */
router.post(
  '/enviar',
  (req: Request, res: Response, next: NextFunction) => {
    if (!(process.env.ORCAMENTO_INTEGRACAO_KEY || '').trim()) {
      res.status(503).json({ success: false, message: 'Integração não configurada' });
      return;
    }
    const chave = String(req.header('x-api-key') || '').trim();
    if (!chave || !chaveConfere(chave)) {
      res.status(401).json({ success: false, message: 'Chave inválida' });
      return;
    }
    next();
  },
  (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ success: false, message: err instanceof Error ? err.message : 'Erro no envio' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file?.buffer?.length) throw createError('Envie a planilha no campo "file"', 400);
      const fileName = fixMulterOriginalName(req.file.originalname) || 'orcamento.xlsx';
      if (!/\.(xlsx|xls|csv)$/i.test(fileName)) throw createError('Apenas arquivos .xlsx, .xls ou .csv', 400);
      const nomeCampo = typeof req.body?.nome === 'string' ? req.body.nome.trim() : '';
      const nome = (nomeCampo || fileName.replace(/\.[^.]+$/, '')).slice(0, 200);
      const origem = typeof req.body?.origem === 'string' ? req.body.origem.trim().slice(0, 80) : null;
      const id = crypto.randomUUID();
      await prisma.$executeRaw`
        INSERT INTO "orcamento_caixa_entrada" ("id","nome","fileName","mimeType","tamanho","conteudo","origem")
        VALUES (${id}, ${nome}, ${fileName}, ${req.file.mimetype || null}, ${req.file.buffer.length}, ${req.file.buffer}, ${origem})
      `;
      res.status(201).json({ success: true, data: { id, nome } });
    } catch (error) {
      next(error);
    }
  }
);

// Daqui para baixo: usuários do sistema com acesso à página de Orçamentos.
router.use(authenticate);
router.use(requireModuleAccess(ORCAMENTO_MODULE_KEY));

type LinhaCaixa = {
  id: string;
  nome: string;
  fileName: string;
  tamanho: number;
  origem: string | null;
  createdAt: Date;
  situacao: string;
  tratadoEm: Date | null;
  tratadoPorNome: string | null;
  temArquivo: boolean;
};

router.get('/', async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Aguardando e já importados (os descartados saem da lista).
    const rows = await prisma.$queryRaw<LinhaCaixa[]>`
      SELECT c."id", c."nome", c."fileName", c."tamanho", c."origem", c."createdAt", c."situacao", c."tratadoEm",
             u."name" AS "tratadoPorNome", (octet_length(c."conteudo") > 0) AS "temArquivo"
      FROM "orcamento_caixa_entrada" c
      LEFT JOIN "users" u ON u."id" = c."tratadoPor"
      WHERE c."situacao" IN ('PENDENTE', 'IMPORTADO')
      ORDER BY c."createdAt" DESC
      LIMIT 500
    `;
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/arquivo', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.$queryRaw<Array<{ fileName: string; mimeType: string | null; conteudo: Buffer }>>`
      SELECT "fileName","mimeType","conteudo" FROM "orcamento_caixa_entrada"
      WHERE "id" = ${req.params.id} AND "situacao" IN ('PENDENTE', 'IMPORTADO') AND octet_length("conteudo") > 0
    `;
    const r = rows[0];
    if (!r) throw createError('Orçamento não encontrado na caixa de entrada', 404);
    res.setHeader('Content-Type', r.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(r.fileName)}`);
    res.send(Buffer.from(r.conteudo));
  } catch (error) {
    next(error);
  }
});

/** Marca como importado (vai para "Já importados", mantendo o arquivo) ou descartado (some e apaga o arquivo). */
async function tratar(id: string, situacao: 'IMPORTADO' | 'DESCARTADO', userId: string | undefined) {
  if (situacao === 'IMPORTADO') {
    return prisma.$executeRaw`
      UPDATE "orcamento_caixa_entrada"
      SET "situacao" = 'IMPORTADO', "tratadoEm" = NOW(), "tratadoPor" = ${userId ?? null}
      WHERE "id" = ${id} AND "situacao" = 'PENDENTE'
    `;
  }
  return prisma.$executeRaw`
    UPDATE "orcamento_caixa_entrada"
    SET "situacao" = 'DESCARTADO', "tratadoEm" = NOW(), "tratadoPor" = ${userId ?? null}, "conteudo" = ''::bytea
    WHERE "id" = ${id} AND "situacao" IN ('PENDENTE', 'IMPORTADO')
  `;
}

router.post('/:id/importado', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await tratar(String(req.params.id), 'IMPORTADO', req.user?.id);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await tratar(String(req.params.id), 'DESCARTADO', req.user?.id);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;
