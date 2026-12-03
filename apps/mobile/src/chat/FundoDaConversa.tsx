import React from 'react';
import { ImageBackground, StyleSheet, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { coresDoTema, type TemaChat } from './tema';

const DESENHOS_CLARO = require('../../assets/backgrounds/padrao-engenharia-claro.png');
const DESENHOS_ESCURO = require('../../assets/backgrounds/padrao-engenharia-escuro.png');

/** Fundo da conversa: foto escolhida, ou a cor com (ou sem) os desenhos. */
export default function FundoDaConversa({ tema }: { tema: TemaChat }) {
  const { isDark } = useTheme();
  const { fundo } = coresDoTema(tema, isDark);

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
            source={isDark ? DESENHOS_ESCURO : DESENHOS_CLARO}
            style={StyleSheet.absoluteFill}
            imageStyle={{ opacity: isDark ? (tema.fundo ? 0.35 : 0.55) : 1 }}
            resizeMode="repeat"
          />
        </View>
      ) : null}
    </View>
  );
}
