import crypto from 'crypto';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';
import { fixMulterOriginalName } from './fixUploadFileName';

/** Confere a planilha recebida e devolve o nome do arquivo já corrigido. */
export function validarPlanilha(file: Express.Multer.File | undefined): { file: Express.Multer.File; fileName: string } {
  if (!file?.buffer?.length) throw createError('Envie a planilha no campo "file"', 400);
  const fileName = fixMulterOriginalName(file.originalname) || 'orcamento.xlsx';
  if (!/\.(xlsx|xls|csv)$/i.test(fileName)) throw createError('Apenas arquivos .xlsx, .xls ou .csv', 400);
  return { file, fileName };
}

/** Guarda a planilha na caixa de entrada de orçamentos. */
export async function salvarNaCaixa(
  planilha: { file: Express.Multer.File; fileName: string },
  nomeInformado: unknown,
  origemInformada: unknown,
): Promise<{ id: string; nome: string }> {
  const { file, fileName } = planilha;
  const nomeCampo = typeof nomeInformado === 'string' ? nomeInformado.trim() : '';
  const nome = (nomeCampo || fileName.replace(/\.[^.]+$/, '')).slice(0, 200);
  const origem = typeof origemInformada === 'string' ? origemInformada.trim().slice(0, 80) : null;
  const id = crypto.randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "orcamento_caixa_entrada" ("id","nome","fileName","mimeType","tamanho","conteudo","origem")
    VALUES (${id}, ${nome}, ${fileName}, ${file.mimetype || null}, ${file.buffer.length}, ${file.buffer}, ${origem})
  `;
  return { id, nome };
}
