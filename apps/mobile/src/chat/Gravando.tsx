import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Send, Trash2 } from 'lucide-react-native';
import { HeaderIconButton } from '../components/AppHeader';
import CreateListButton from '../components/CreateListButton';
import { showAppToast } from '../components/AppToast';
import { useTheme } from '../context/ThemeContext';
import type { ArquivoLocal } from './types';

/**
 * A parte nativa do áudio só existe em builds feitos depois que o expo-audio entrou no app. Sem ela,
 * importar a biblioteca derrubaria o app, então só carregamos quando o aparelho tem.
 */
export const gravacaoDisponivel = Boolean(requireOptionalNativeModule('ExpoAudio'));

const relogio = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Barra de gravação: lixeira para desistir, tempo correndo e enviar. */
export default function Gravando({
  onEnviar,
  onFechar,
}: {
  onEnviar: (audio: ArquivoLocal) => Promise<void>;
  onFechar: () => void;
}) {
  const { useAudioRecorder, useAudioRecorderState, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } =
    require('expo-audio') as typeof import('expo-audio');
  const { colors } = useTheme();
  const gravador = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const estado = useAudioRecorderState(gravador, 300);
  const [enviando, setEnviando] = useState(false);
  const ativo = useRef(true);

  useEffect(() => {
    ativo.current = true;
    void (async () => {
      try {
        const permissao = await requestRecordingPermissionsAsync();
        if (!permissao.granted) {
          showAppToast({ type: 'error', text1: 'Libere o microfone nas configurações do celular.' });
          onFechar();
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await gravador.prepareToRecordAsync();
        if (ativo.current) gravador.record();
      } catch {
        showAppToast({ type: 'error', text1: 'Não foi possível gravar' });
        onFechar();
      }
    })();
    return () => {
      ativo.current = false;
      void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
  }, []);

  const enviar = async () => {
    setEnviando(true);
    try {
      await gravador.stop();
      if (!gravador.uri) throw new Error('sem arquivo');
      await onEnviar({ uri: gravador.uri, name: `audio-${Date.now()}.m4a`, type: 'audio/mp4' });
    } catch {
      showAppToast({ type: 'error', text1: 'Não foi possível enviar o áudio' });
    }
    onFechar();
  };

  const descartar = () => {
    void gravador.stop().catch(() => {});
    onFechar();
  };

  return (
    <View style={styles.linha}>
      <HeaderIconButton onPress={descartar} accessibilityLabel="Descartar áudio">
        <Trash2 size={22} color={colors.error} />
      </HeaderIconButton>
      <View style={styles.meio}>
        <View style={[styles.ponto, { backgroundColor: colors.primary }]} />
        <Text style={[styles.tempo, { color: colors.text }]}>{relogio(estado.durationMillis)}</Text>
        <Text style={{ color: colors.textSecondary }}>Gravando…</Text>
      </View>
      <CreateListButton onPress={() => (enviando ? undefined : void enviar())} accessibilityLabel="Enviar áudio">
        {enviando ? <ActivityIndicator color="#fff" /> : <Send size={20} color="#fff" />}
      </CreateListButton>
    </View>
  );
}

const styles = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meio: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  tempo: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
