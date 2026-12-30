/** Saudação de Ano Novo (temporária): vale de 26 de dezembro a 6 de janeiro e depois some sozinha. */
const MENSAGENS = [
  'Feliz Ano Novo! Que a virada traga saúde, paz e boas obras.',
  'Obrigado por construir com a gente mais um ano. Que venham novos projetos!',
  'Que o próximo ano seja de muitas entregas e ainda mais conquistas.',
  'Brindamos o que foi entregue e o que vem pela frente. Boa virada!',
  'Que cada obra de 2027 saia melhor do que a anterior.',
];

export function getSaudacaoAnoNovo(date: Date): { titulo: string; contagem: string; frase: string } | null {
  const mes = date.getMonth();
  const dia = date.getDate();
  if (!((mes === 11 && dia >= 26) || (mes === 0 && dia <= 6))) return null;

  const ano = mes === 11 ? date.getFullYear() + 1 : date.getFullYear();
  const faltam = mes === 11 ? 31 - dia : -1;
  const contagem =
    faltam > 1
      ? `Faltam ${faltam} dias para ${ano}`
      : faltam === 1
        ? `Amanhã é a virada para ${ano}!`
        : faltam === 0
          ? `Hoje é a virada! Feliz ${ano}!`
          : `Feliz ${ano}!`;

  return { titulo: `Feliz ${ano}!`, contagem, frase: MENSAGENS[dia % MENSAGENS.length] };
}
