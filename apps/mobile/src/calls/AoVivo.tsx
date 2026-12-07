import React, { useEffect, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { duracao } from '../chat/format';

/** Três pontos que vão aparecendo um a um. Os que faltam ficam transparentes, para o texto não andar. */
export function Pontinhos() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setN((v) => (v % 3) + 1), 400);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      {'.'.repeat(n)}
      <Text style={{ color: 'transparent' }}>{'.'.repeat(3 - n)}</Text>
    </>
  );
}

/** "Chamando..." enquanto toca; depois, "Em chamada · 00:12". */
export function SituacaoAoVivo({ desde, style }: { desde?: number; style?: StyleProp<TextStyle> }) {
  const [, setAgora] = useState(0);
  useEffect(() => {
    if (!desde) return;
    const t = setInterval(() => setAgora((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [desde]);
  return (
    <Text style={style} numberOfLines={1}>
      {desde ? (
        `Em chamada · ${duracao(Math.floor((Date.now() - desde) / 1000))}`
      ) : (
        <>
          Chamando
          <Pontinhos />
        </>
      )}
    </Text>
  );
}
