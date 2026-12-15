import { createError } from '../middleware/errorHandler';

/** Regra de senha escolhida pela própria pessoa (troca, redefinição por link ou por código). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_RULE_MESSAGE = `A senha deve ter ao menos ${PASSWORD_MIN_LENGTH} caracteres, com letras e números`;

export function passwordPolicyError(password: unknown): string | null {
  const value = String(password ?? '');
  if (value.length < PASSWORD_MIN_LENGTH) return PASSWORD_RULE_MESSAGE;
  if (!/[A-Za-zÀ-ÿ]/.test(value) || !/\d/.test(value)) return PASSWORD_RULE_MESSAGE;
  return null;
}

export function assertStrongPassword(password: unknown): void {
  const problem = passwordPolicyError(password);
  if (problem) throw createError(problem, 400);
}
