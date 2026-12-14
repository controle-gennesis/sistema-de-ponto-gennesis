import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import MapView, { Marker } from 'react-native-maps';
import { Crosshair, LocateFixed, MapPin, RotateCw, Search, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import type { NovoExtra } from './types';

type Ponto = { latitude: number; longitude: number };
type Local = Ponto & { titulo: string; detalhe: string };

const ZOOM = { latitudeDelta: 0.004, longitudeDelta: 0.004 };

/** Rua e bairro do ponto, pelo serviço de endereços do próprio aparelho. */
async function descrever(ponto: Ponto): Promise<{ titulo: string; detalhe: string } | null> {
  const [r] = await Location.reverseGeocodeAsync(ponto).catch(() => []);
  if (!r) return null;
  const rua = [r.street || r.name, r.streetNumber].filter(Boolean).join(', ');
  const resto = [r.district, r.city || r.subregion, r.region].filter(Boolean).join(', ');
  return { titulo: rua || resto, detalhe: rua ? resto : '' };
}

const enderecoDe = (l: { titulo: string; detalhe: string }) => [l.titulo, l.detalhe].filter(Boolean).join(', ').slice(0, 200);

/**
 * "Enviar localização" em tela cheia, como no WhatsApp: busca de endereço, mapa e, embaixo, os locais
 * para enviar com um toque (a posição atual, um ponto marcado no mapa ou um resultado da busca).
 */
export default function EnviarLocalizacao({
  visible,
  enviando,
  onClose,
  onEnviar,
}: {
  visible: boolean;
  enviando: boolean;
  onClose: () => void;
  onEnviar: (extra: NovoExtra) => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {/* Montado só com a janela aberta: cada abertura busca a posição de novo. */}
      {visible ? <Conteudo enviando={enviando} onClose={onClose} onEnviar={onEnviar} /> : null}
    </Modal>
  );
}

function Conteudo({
  enviando,
  onClose,
  onEnviar,
}: {
  enviando: boolean;
  onClose: () => void;
  onEnviar: (extra: NovoExtra) => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const mapa = useRef<MapView>(null);
  const [aqui, setAqui] = useState<(Ponto & { precisao: number | null }) | null>(null);
  const [endereco, setEndereco] = useState('');
  const [falha, setFalha] = useState('');
  const [localizando, setLocalizando] = useState(false);
  const [marcado, setMarcado] = useState<Local | null>(null);
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState<Local[] | null>(null);
  const montada = useRef(true);

  const irPara = useCallback((p: Ponto) => {
    mapa.current?.animateToRegion({ latitude: p.latitude, longitude: p.longitude, ...ZOOM }, 350);
  }, []);

  const localizar = useCallback(async () => {
    setLocalizando(true);
    setFalha('');
    try {
      const permissao = await Location.requestForegroundPermissionsAsync();
      if (permissao.status !== 'granted') {
        setFalha('Libere a localização nas configurações do celular.');
        return;
      }
      const posicao = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (!montada.current) return;
      const { latitude, longitude, accuracy } = posicao.coords;
      setAqui({ latitude, longitude, precisao: accuracy });
      irPara({ latitude, longitude });
      const d = await descrever({ latitude, longitude });
      if (montada.current && d) setEndereco(enderecoDe(d));
    } catch {
      if (montada.current) setFalha('Não foi possível obter a localização. Confira se o GPS está ligado.');
    } finally {
      if (montada.current) setLocalizando(false);
    }
  }, [irPara]);

  useEffect(() => {
    montada.current = true;
    void localizar();
    return () => {
      montada.current = false;
    };
  }, [localizar]);

  const marcar = async (ponto: Ponto) => {
    setMarcado({ ...ponto, titulo: 'Local marcado no mapa', detalhe: '' });
    const d = await descrever(ponto);
    if (montada.current && d) {
      setMarcado((m) => (m && m.latitude === ponto.latitude && m.longitude === ponto.longitude ? { ...ponto, ...d } : m));
    }
  };

  const pesquisar = async () => {
    const texto = busca.trim();
    if (!texto) return;
    setBuscando(true);
    try {
      const achados = (await Location.geocodeAsync(texto)).slice(0, 4);
      const locais: Local[] = [];
      for (const { latitude, longitude } of achados) {
        const d = await descrever({ latitude, longitude });
        locais.push({ latitude, longitude, titulo: d?.titulo || texto, detalhe: d?.detalhe || '' });
      }
      if (!montada.current) return;
      setResultados(locais);
      if (locais[0]) {
        setMarcado(locais[0]);
        irPara(locais[0]);
      }
    } catch {
      if (montada.current) setResultados([]);
    } finally {
      if (montada.current) setBuscando(false);
    }
  };

  const limparBusca = () => {
    setBusca('');
    setResultados(null);
    setMarcado(null);
  };

  const enviar = (p: Ponto, label: string) => {
    if (enviando) return;
    onEnviar({ type: 'location', lat: p.latitude, lng: p.longitude, label });
  };

  const fundo = isDark ? '#0b0f17' : '#f4f4f6';
  const cartao = isDark ? colors.card : '#ffffff';
  const linha = isDark ? '#374151' : '#e5e7eb';

  const item = (chave: string, icone: React.ReactNode, titulo: string, detalhe: string, aoTocar: () => void, comLinha: boolean) => (
    <TouchableOpacity key={chave} style={styles.item} onPress={aoTocar} disabled={enviando} activeOpacity={0.6}>
      <View style={styles.icone}>{icone}</View>
      <View style={[styles.textos, comLinha && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: linha }]}>
        <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={1}>
          {titulo}
        </Text>
        {detalhe ? (
          <Text style={[styles.detalhe, { color: colors.textSecondary }]} numberOfLines={1}>
            {detalhe}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );

  return (
    // No iPhone a folha já começa abaixo da barra de status.
    <View style={[styles.tela, { backgroundColor: fundo, paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
      <View style={styles.topo}>
        <TouchableOpacity style={[styles.redondo, { backgroundColor: cartao }]} onPress={onClose} accessibilityLabel="Fechar">
          <X size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.cabecalho, { color: colors.text }]}>Enviar localização</Text>
        <TouchableOpacity
          style={[styles.redondo, { backgroundColor: cartao }]}
          onPress={() => {
            limparBusca();
            void localizar();
          }}
          accessibilityLabel="Atualizar localização"
        >
          {localizando ? <ActivityIndicator color={colors.primary} /> : <RotateCw size={20} color={colors.text} />}
        </TouchableOpacity>
      </View>

      <View style={[styles.busca, { backgroundColor: cartao }]}>
        <Search size={19} color={colors.textSecondary} />
        <TextInput
          style={[styles.campo, { color: colors.text }]}
          value={busca}
          onChangeText={setBusca}
          onSubmitEditing={() => void pesquisar()}
          placeholder="Pesquise ou insira um endereço"
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
        />
        {buscando ? (
          <ActivityIndicator color={colors.primary} />
        ) : busca ? (
          <TouchableOpacity hitSlop={10} onPress={limparBusca} accessibilityLabel="Limpar busca">
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.areaMapa}>
        <MapView
          ref={mapa}
          style={StyleSheet.absoluteFill}
          userInterfaceStyle={isDark ? 'dark' : 'light'}
          initialRegion={aqui ? { latitude: aqui.latitude, longitude: aqui.longitude, ...ZOOM } : undefined}
          onMapReady={() => aqui && irPara(aqui)}
          onPress={(e) => {
            // Tocar num marcador não marca outro ponto.
            if ((e.nativeEvent as { action?: string }).action !== 'marker-press') void marcar(e.nativeEvent.coordinate);
          }}
        >
          {aqui ? (
            <Marker coordinate={aqui} anchor={{ x: 0.5, y: 0.5 }} onPress={() => setMarcado(null)}>
              <View style={styles.pontoFora}>
                <View style={[styles.pontoDentro, { backgroundColor: colors.primary }]} />
              </View>
            </Marker>
          ) : null}
          {marcado ? <Marker coordinate={marcado} /> : null}
        </MapView>
        {aqui ? (
          <TouchableOpacity
            style={[styles.redondo, styles.centralizar, { backgroundColor: colors.primary }]}
            onPress={() => {
              setMarcado(null);
              irPara(aqui);
            }}
            accessibilityLabel="Voltar para minha posição"
          >
            <Crosshair size={22} color="#ffffff" strokeWidth={2.2} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.lista, { backgroundColor: fundo }]}>
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 16, gap: 10 }}
          keyboardShouldPersistTaps="handled"
        >
          {falha ? <Text style={[styles.aviso, { color: colors.textSecondary }]}>{falha}</Text> : null}
          <View style={[styles.cartao, { backgroundColor: cartao }]}>
            {aqui
              ? item(
                  'aqui',
                  <LocateFixed size={26} color={colors.primary} />,
                  'Localização atual',
                  aqui.precisao ? `Precisão de ${Math.round(aqui.precisao)} m` : endereco,
                  () => enviar(aqui, endereco),
                  Boolean(marcado),
                )
              : !falha && (
                  <View style={styles.esperando}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={[styles.detalhe, { color: colors.textSecondary }]}>Procurando sua posição…</Text>
                  </View>
                )}
            {marcado && !resultados
              ? item(
                  'marcado',
                  <MapPin size={24} color={colors.text} />,
                  marcado.titulo,
                  marcado.detalhe || 'Toque para enviar este ponto',
                  () => enviar(marcado, enderecoDe(marcado)),
                  false,
                )
              : null}
          </View>

          {resultados ? (
            <>
              <Text style={[styles.secao, { color: colors.textSecondary }]}>
                {resultados.length ? 'Resultados da busca' : 'Nenhum endereço encontrado'}
              </Text>
              {resultados.length ? (
                <View style={[styles.cartao, { backgroundColor: cartao }]}>
                  {resultados.map((r, i) =>
                    item(
                      `${r.latitude},${r.longitude},${i}`,
                      <MapPin size={24} color={colors.text} />,
                      r.titulo,
                      r.detalhe,
                      () => enviar(r, enderecoDe(r)),
                      i < resultados.length - 1,
                    ),
                  )}
                </View>
              ) : null}
            </>
          ) : null}

          {enviando ? <ActivityIndicator color={colors.primary} /> : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14 },
  cabecalho: { fontSize: 17, fontWeight: '700' },
  redondo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  busca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginBottom: 10,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 22,
  },
  campo: { flex: 1, fontSize: 16, paddingVertical: 0 },
  areaMapa: { flex: 1, backgroundColor: 'rgba(127,127,127,0.12)' },
  centralizar: { position: 'absolute', right: 14, bottom: 38 },
  pontoFora: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  pontoDentro: { width: 16, height: 16, borderRadius: 8 },
  // Sobe um pouco sobre o mapa, com os cantos de cima arredondados.
  lista: { height: '42%', marginTop: -24, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  cartao: { borderRadius: 24, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, gap: 14 },
  icone: { width: 30, alignItems: 'center' },
  textos: { flex: 1, minWidth: 0, paddingVertical: 12, paddingRight: 14 },
  titulo: { fontSize: 16.5 },
  detalhe: { fontSize: 13 },
  secao: { fontSize: 15, fontWeight: '700', marginTop: 6, marginLeft: 14 },
  esperando: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  aviso: { textAlign: 'center', paddingHorizontal: 16 },
});
