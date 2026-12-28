/** Saudação de Natal (temporária): vale de 1º de dezembro a 6 de janeiro e depois some sozinha. */
const MENSAGENS = [
  'Boas festas! Que o fim de ano seja de descanso e boas companhias.',
  'Obrigado por construir com a gente mais um ano. Feliz Natal!',
  'Que o Natal traga paz para você e para a sua família.',
  'Um ano de obra entregue se comemora junto. Boas festas!',
  'Que o próximo ano venha com saúde, segurança e bons projetos.',
];

export function getSaudacaoNatal(date: Date): { contagem: string; frase: string } | null {
  const mes = date.getMonth();
  const dia = date.getDate();
  if (!(mes === 11 || (mes === 0 && dia <= 6))) return null;

  const faltam = mes === 11 ? 25 - dia : -1;
  const contagem =
    faltam > 1
      ? `Faltam ${faltam} dias para o Natal`
      : faltam === 1
        ? 'Amanhã é Natal!'
        : faltam === 0
          ? 'Feliz Natal!'
          : 'Boas festas!';

  return { contagem, frase: MENSAGENS[dia % MENSAGENS.length] };
}
