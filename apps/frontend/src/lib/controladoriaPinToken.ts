/**
 * Token do PIN da Controladoria Gennesis (TV da diretoria). Fica só na memória da página:
 * recarregar, a tela apagar ou passar 2 horas apaga o token e a tela pede o PIN de novo.
 */
let token: string | null = null;

export function setControladoriaPinToken(valor: string | null): void {
  token = valor;
}

export function getControladoriaPinToken(): string | null {
  return token;
}

export const CONTROLADORIA_PIN_HEADER = 'X-Controladoria-Pin';
