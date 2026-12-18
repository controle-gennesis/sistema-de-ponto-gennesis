import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Mic, MicOff, Phone, PhoneOff, Video } from 'lucide-react-native';
import { useLigacoes } from './CallProvider';

const FUNDO = '#1c1c1e';
// A barra cobre a área da barra de status, então as telas não precisam de folga no topo. No Android as telas
// tratam "topo = 0" como "não sei a altura" e somam a barra de status de novo (sobrava um espaço em branco);
// um valor mínimo diferente de zero evita isso.
const TOPO_COBERTO = Platform.OS === 'android' ? 0.01 : 0;
const VERDE = '#30d158';
const VERMELHO = '#ff2d55';

const relogio = (segundos: number) => {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = segundos % 60;
  const dois = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${dois(m)}:${dois(s)}` : `${dois(m)}:${dois(s)}`;
};

/**
 * Com a ligação minimizada, o app desce e ganha no topo a barra da ligação (como no iPhone/WhatsApp):
 * microfone, nome com o estado e o botão de desligar. Tocar no meio volta para a tela da ligação.
 */
export default function ComBarraDaLigacao({ children }: { children: React.ReactNode }) {
  const chamada = useLigacoes();
  const { ligacao, minimizada, mudo } = chamada;
  const insets = useSafeAreaInsets();
  // Ligação de vídeo minimizada vira o retângulo com o vídeo (TelaDeLigacao.tsx), não a barra.
  const ativa = Boolean(ligacao && minimizada && ligacao.fase !== 'recebendo' && !ligacao.video);
  const desde = ligacao?.desde;
  const [segundos, setSegundos] = useState(0);

  useEffect(() => {
    setSegundos(0);
    if (!ativa || !desde) return;
    const contar = () => setSegundos(Math.floor((Date.now() - desde) / 1000));
    contar();
    const id = setInterval(contar, 1000);
    return () => clearInterval(id);
  }, [ativa, desde]);

  const estado = !ligacao
    ? ''
    : ligacao.fase === 'chamando'
      ? 'Chamando'
      : ligacao.fase === 'conectando'
        ? 'Conectando...'
        : ligacao.fase === 'encerrada'
          ? (ligacao.motivo ?? 'Chamada encerrada')
          : ligacao.instavel
            ? 'Reconectando...'
            : relogio(segundos);

  return (
    <View style={ativa ? [styles.raiz, { paddingTop: insets.top }] : styles.livre}>
      {ativa && ligacao ? (
        <>
          <StatusBar style="light" />
          <View style={styles.barra}>
            <TouchableOpacity
              style={[styles.botao, mudo && styles.botaoLigado]}
              onPress={chamada.alternarMudo}
              activeOpacity={0.7}
              accessibilityLabel={mudo ? 'Ativar som' : 'Silenciar'}
            >
              {mudo ? <MicOff size={20} color="#111111" /> : <Mic size={20} color="#ffffff" />}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.centro}
              activeOpacity={0.7}
              onPress={() => chamada.minimizar(false)}
              accessibilityLabel="Voltar para a ligação"
            >
              {ligacao.video ? (
                <Video size={15} color={VERDE} />
              ) : (
                <Phone size={15} color={VERDE} fill={VERDE} />
              )}
              <Text style={styles.texto} numberOfLines={1}>
                {ligacao.nome} - {estado}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.botao, { backgroundColor: VERMELHO }]}
              onPress={chamada.desligar}
              activeOpacity={0.7}
              accessibilityLabel="Encerrar ligação"
            >
              <PhoneOff size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </>
      ) : null}
      {/* Mesmo lugar na árvore com ou sem barra: o app não é recriado ao minimizar. */}
      <View style={ativa ? styles.conteudo : styles.livre}>
        <SafeAreaInsetsContext.Provider value={ativa ? { ...insets, top: TOPO_COBERTO } : insets}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  livre: { flex: 1 },
  raiz: { flex: 1, backgroundColor: FUNDO },
  barra: {
    height: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  botao: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  botaoLigado: { backgroundColor: '#ffffff' },
  centro: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  texto: { color: VERDE, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1 },
  conteudo: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
});
