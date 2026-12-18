-- Novo tipo de solicitação da Administração: Material de limpeza (sem escolher colaborador).
ALTER TYPE "DpRequestType" ADD VALUE IF NOT EXISTS 'ADM_MATERIAL_LIMPEZA';
