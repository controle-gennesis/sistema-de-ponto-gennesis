import React, { useState } from 'react';
import { ImageBackground, StyleSheet, View, type ImageURISource } from 'react-native';
import { Asset } from 'expo-asset';
import { useTheme } from '../context/ThemeContext';
import { preCarregarGuardados } from './armazenamento';
import { coresDoTema, type TemaChat } from './tema';

const DESENHOS_CLARO = require('../../assets/backgrounds/padrao-engenharia-claro.png');
const DESENHOS_ESCURO = require('../../assets/backgrounds/padrao-engenharia-escuro.png');

/** Desenhos já gravados no aparelho. No app de desenvolvimento, sem isto eles vêm pela rede a cada abertura. */
const locais = new Map<number, ImageURISource>();

/** Deixa os desenhos e o tema salvo prontos antes de abrir uma conversa, sem piscar a cor lisa. */
export function prepararFundo(userId: string) {
  for (const desenhos of [DESENHOS_CLARO, DESENHOS_ESCURO]) {
    if (locais.has(desenhos)) continue;
    void Asset.fromModule(desenhos)
      .downloadAsync()
      .then(({ localUri, width, height }) => {
        if (localUri) locais.set(desenhos, { uri: localUri, width: width ?? undefined, height: height ?? undefined, scale: 1 });
      })
      .catch(() => {});
  }
  if (userId) void preCarregarGuardados(`chat-tema:${userId}`).catch(() => {});
}

/** Fundo da conversa: foto escolhida, ou a cor com (ou sem) os desenhos. */
export default function FundoDaConversa({ tema }: { tema: TemaChat }) {
  const { isDark } = useTheme();
  const { fundo } = coresDoTema(tema, isDark);
  const desenhos = isDark ? DESENHOS_ESCURO : DESENHOS_CLARO;
  // Escolhido na abertura: trocar a origem no meio recarregaria a imagem.
  const [prontos] = useState(() => new Map(locais));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: fundo }]}>
      {tema.imagem ? (
        <ImageBackground
          source={{ uri: tema.imagem }}
          style={StyleSheet.absoluteFill}
          imageStyle={{ opacity: isDark ? 0.5 : 1 }}
          resizeMode="cover"
        />
      ) : tema.desenhos ? (
        // A imagem dos desenhos é opaca: sobre outra cor, ela se mistura ao fundo.
        <View
          style={[
            StyleSheet.absoluteFill,
            tema.fundo ? { mixBlendMode: isDark ? 'screen' : 'multiply' } : null,
          ]}
        >
          <ImageBackground
            source={prontos.get(desenhos) ?? desenhos}
            style={StyleSheet.absoluteFill}
            imageStyle={{ opacity: isDark ? (tema.fundo ? 0.35 : 0.55) : 1 }}
            resizeMode="repeat"
            fadeDuration={0}
          />
        </View>
      ) : null}
    </View>
  );
}
