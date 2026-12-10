import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Location from 'expo-location';
import MapView, { Marker } from 'react-native-maps';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, FileSpreadsheet, X } from 'lucide-react-native';
import { fetchFdList } from '../services/approvals';
import api from '../services/api';
import { readApiJson } from '../services/http';
import { rotuloStatusFicha, rotuloStatusOrcamento } from './referencias';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { useTheme } from '../context/ThemeContext';
import ListaDeContatos from './ListaDeContatos';
import type { NovoExtra } from './types';
import { Campo, CampoBusca } from './ui';

export type TipoExtra = NovoExtra['type'];

type FormProps = { enviando: boolean; onEnviar: (extra: NovoExtra) => void };

function Enquete({ enviando, onEnviar }: FormProps) {
  const { colors } = useTheme();
  const [pergunta, setPergunta] = useState('');
  const [opcoes, setOpcoes] = useState(['', '']);
  const [varias, setVarias] = useState(false);
  const preenchidas = [...new Set(opcoes.map((o) => o.trim()).filter(Boolean))];

  const mudar = (i: number, texto: string) =>
    setOpcoes((atuais) => {
      const novas = atuais.map((o, n) => (n === i ? texto : o));
      // Preencheu a última: aparece mais uma em branco.
      if (novas[novas.length - 1]!.trim() && novas.length < 12) novas.push('');
      return novas;
    });

  return (
    <View style={styles.form}>
      <Text style={[styles.rotulo, { color: colors.textSecondary }]}>Pergunta</Text>
      <Campo value={pergunta} onChangeText={setPergunta} placeholder="Faça uma pergunta" maxLength={300} multiline />
      <Text style={[styles.rotulo, { color: colors.textSecondary }]}>Opções</Text>
      {opcoes.map((o, i) => (
        <View key={i} style={styles.linha}>
          <View style={styles.cresce}>
            <Campo value={o} onChangeText={(t) => mudar(i, t)} placeholder={`Opção ${i + 1}`} maxLength={120} />
          </View>
          {opcoes.length > 2 && o ? (
            <TouchableOpacity hitSlop={8} accessibilityLabel="Remover opção" onPress={() => setOpcoes((l) => l.filter((_, n) => n !== i))}>
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      <View style={styles.linha}>
        <Text style={[styles.cresce, styles.texto, { color: colors.text }]}>Permitir várias respostas</Text>
        <Switch value={varias} onValueChange={setVarias} trackColor={{ true: colors.primary }} />
      </View>
      <SheetPrimaryButton
        label="Enviar enquete"
        loading={enviando}
        disabled={!pergunta.trim() || preenchidas.length < 2}
        onPress={() => onEnviar({ type: 'poll', question: pergunta.trim(), options: preenchidas, multiple: varias })}
      />
    </View>
  );
}

function Evento({ enviando, onEnviar }: FormProps) {
  const { colors, isDark } = useTheme();
  const [titulo, setTitulo] = useState('');
  const [local, setLocal] = useState('');
  const [descricao, setDescricao] = useState('');
  const [quando, setQuando] = useState(() => {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
  });
  // No Android o seletor é uma janela que abre ao tocar; no iPhone os dois ficam na própria folha.
  const [escolhendo, setEscolhendo] = useState<'date' | 'time' | null>(null);

  const seletor = (modo: 'date' | 'time') => (
    <DateTimePicker
      value={quando}
      mode={modo}
      locale="pt-BR"
      themeVariant={isDark ? 'dark' : 'light'}
      accentColor={colors.primary}
      display={Platform.OS === 'ios' ? 'compact' : 'default'}
      onChange={(evento, escolhida) => {
        setEscolhendo(null);
        if (evento.type !== 'dismissed' && escolhida) setQuando(escolhida);
      }}
    />
  );

  return (
    <View style={styles.form}>
      <Campo value={titulo} onChangeText={setTitulo} placeholder="Nome do evento" maxLength={120} />
      <View style={styles.linha}>
        <Text style={[styles.cresce, styles.texto, { color: colors.text }]}>Quando</Text>
        {Platform.OS === 'ios' ? (
          <>
            {seletor('date')}
            {seletor('time')}
          </>
        ) : (
          <>
            <TouchableOpacity style={styles.data} onPress={() => setEscolhendo('date')}>
              <Text style={{ color: colors.text }}>{quando.toLocaleDateString('pt-BR')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.data} onPress={() => setEscolhendo('time')}>
              <Text style={{ color: colors.text }}>
                {quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </TouchableOpacity>
            {escolhendo ? seletor(escolhendo) : null}
          </>
        )}
      </View>
      <Campo value={local} onChangeText={setLocal} placeholder="Local (opcional)" maxLength={200} />
      <Campo value={descricao} onChangeText={setDescricao} placeholder="Descrição (opcional)" maxLength={500} multiline />
      <SheetPrimaryButton
        label="Enviar evento"
        loading={enviando}
        disabled={!titulo.trim()}
        onPress={() =>
          onEnviar({ type: 'event', title: titulo.trim(), startsAt: quando.toISOString(), local: local.trim(), description: descricao.trim() })
        }
      />
    </View>
  );
}

function Contato({ enviando, onEnviar }: FormProps) {
  const [busca, setBusca] = useState('');
  return (
    <View style={styles.cresce}>
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar pessoa..." />
      <ListaDeContatos busca={busca} onEscolher={(userId) => (enviando ? undefined : onEnviar({ type: 'contact', userId }))} />
    </View>
  );
}

function Ficha({ enviando, onEnviar }: FormProps) {
  const { colors } = useTheme();
  const [busca, setBusca] = useState('');
  const { data, isLoading, isError } = useQuery({ queryKey: ['chat-referencia-fichas'], queryFn: () => fetchFdList(), staleTime: 60_000 });
  const q = busca.trim().toLowerCase();
  const lista = (data ?? [])
    .filter((f) => !q || `${f.displayNumber ?? ''} ${f.codFichaDemanda ?? ''} ${f.obra ?? ''}`.toLowerCase().includes(q))
    .slice(0, 100);
  return (
    <View style={styles.form}>
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar por número, código ou obra..." />
      <View style={styles.listaFicha}>
        {isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : null}
        {!isLoading && !lista.length ? (
          <Text style={[styles.texto, styles.aviso, { color: colors.textSecondary, marginTop: 24 }]}>
            {isError ? 'Não foi possível carregar as FDs.' : 'Nenhuma FD encontrada'}
          </Text>
        ) : null}
        <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {lista.map((f) => (
            <TouchableOpacity key={f.id} style={styles.linhaFicha} disabled={enviando} onPress={() => onEnviar({ type: 'ficha', id: f.id })}>
              <View style={[styles.seloFicha, { backgroundColor: 'rgba(249,115,22,0.14)' }]}>
                <ClipboardList size={20} color="#f97316" />
              </View>
              <View style={styles.cresce}>
                <Text style={[styles.texto, { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
                  {f.displayNumber ? `#${f.displayNumber} · ` : ''}
                  {f.codFichaDemanda || 'FD'}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }} numberOfLines={1}>
                  {[f.obra, rotuloStatusFicha(f.status, f.purchaseStatus ?? null)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

type OrcamentoLinha = {
  contractId: string;
  orcamentoId: string;
  nome: string;
  contrato: string;
  status: string | null;
  em: string;
  familia: string;
  versao: number;
};

/** Mesma lista do site: orçamentos dos contratos que a pessoa pode ver, só a revisão mais recente. */
async function buscarOrcamentos(): Promise<OrcamentoLinha[]> {
  const res = await readApiJson<any>(await api.get('/api/contracts?limit=500'));
  const bruto = res?.data ?? res;
  const contratos = (Array.isArray(bruto) ? bruto : []).filter(
    (c: { id?: string; costCenterId?: string }) => c?.id && c.costCenterId,
  ) as { id: string; costCenterId: string; name?: string; number?: string }[];
  // Um pedido por centro de custo (vários contratos podem dividir o mesmo), poucos de cada vez.
  // Contratos sem permissão respondem erro e ficam de fora (o servidor decide).
  const porCentro = [...new Map(contratos.map((c) => [c.costCenterId, c])).values()];
  const buscar = async (c: (typeof contratos)[number]) => {
      const r = await readApiJson<any>(await api.get(`/api/orcamento/${c.costCenterId}`));
      const corpo = r?.orcamentos ? r : r?.data;
      const lista = Array.isArray(corpo?.orcamentos) ? corpo.orcamentos : [];
      return lista.map(
        (o: { id: string; nome: string; statusAprovacao?: string; updatedAt?: string; familiaId?: string; versao?: number }) => ({
          contractId: c.id,
          orcamentoId: o.id,
          nome: o.nome,
          contrato: (c.name || c.number || '').trim(),
          status: o.statusAprovacao ?? null,
          em: o.updatedAt ?? '',
          familia: typeof o.familiaId === 'string' && o.familiaId.trim() ? o.familiaId.trim() : o.id,
          versao: Number.isFinite(Number(o.versao)) && Number(o.versao) >= 1 ? Math.floor(Number(o.versao)) : 1,
        }),
      ) as OrcamentoLinha[];
  };
  const resultados: PromiseSettledResult<OrcamentoLinha[]>[] = [];
  for (let i = 0; i < porCentro.length; i += 6) {
    resultados.push(...(await Promise.allSettled(porCentro.slice(i, i + 6).map(buscar))));
  }
  const ccPorContrato = new Map(contratos.map((c) => [c.id, c.costCenterId]));
  // Um centro de custo em dois contratos não repete o orçamento; de cada um fica a revisão mais nova.
  const atuais = new Map<string, OrcamentoLinha>();
  for (const o of resultados.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))) {
    const chave = `${ccPorContrato.get(o.contractId)}::${o.familia}`;
    const atual = atuais.get(chave);
    if (!atual || o.versao > atual.versao) atuais.set(chave, o);
  }
  return [...atuais.values()].sort((a, b) => b.em.localeCompare(a.em));
}

function Orcamento({ enviando, onEnviar }: FormProps) {
  const { colors } = useTheme();
  const [busca, setBusca] = useState('');
  const { data, isLoading, isError } = useQuery({
    queryKey: ['chat-referencia-orcamentos'],
    queryFn: buscarOrcamentos,
    staleTime: 60_000,
  });
  const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = semAcento(busca.trim());
  const lista = (data ?? []).filter((o) => !q || semAcento(`${o.nome} ${o.contrato}`).includes(q)).slice(0, 100);
  return (
    <View style={styles.form}>
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar orçamento ou contrato..." />
      <View style={styles.listaFicha}>
        {isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : null}
        {!isLoading && !lista.length ? (
          <Text style={[styles.texto, styles.aviso, { color: colors.textSecondary, marginTop: 24 }]}>
            {isError ? 'Não foi possível carregar os orçamentos.' : 'Nenhum orçamento encontrado'}
          </Text>
        ) : null}
        <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {lista.map((o) => (
            <TouchableOpacity
              key={`${o.contractId}-${o.orcamentoId}`}
              style={styles.linhaFicha}
              disabled={enviando}
              onPress={() => onEnviar({ type: 'orcamento', contractId: o.contractId, orcamentoId: o.orcamentoId })}
            >
              <View style={[styles.seloFicha, { backgroundColor: 'rgba(220,38,38,0.12)' }]}>
                <FileSpreadsheet size={20} color="#dc2626" />
              </View>
              <View style={styles.cresce}>
                <Text style={[styles.texto, { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
                  {o.nome}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }} numberOfLines={1}>
                  {[o.contrato, rotuloStatusOrcamento(o.status)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}


function Localizacao({ enviando, onEnviar }: FormProps) {
  const { colors } = useTheme();
  const [onde, setOnde] = useState<{ latitude: number; longitude: number } | null>(null);
  const [falha, setFalha] = useState('');
  const [endereco, setEndereco] = useState('');

  useEffect(() => {
    let aberta = true;
    void (async () => {
      try {
        const permissao = await Location.requestForegroundPermissionsAsync();
        if (permissao.status !== 'granted') {
          setFalha('Libere a localização nas configurações do celular.');
          return;
        }
        const posicao = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        if (!aberta) return;
        const { latitude, longitude } = posicao.coords;
        setOnde({ latitude, longitude });
        const [rua] = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
        if (aberta && rua) {
          setEndereco([rua.street || rua.name, rua.district, rua.city || rua.subregion].filter(Boolean).join(', '));
        }
      } catch {
        if (aberta) setFalha('Não foi possível obter a localização. Confira se o GPS está ligado.');
      }
    })();
    return () => {
      aberta = false;
    };
  }, []);

  return (
    <View style={styles.form}>
      <View style={[styles.mapa, styles.centro]}>
        {onde ? (
          <MapView style={StyleSheet.absoluteFill} initialRegion={{ ...onde, latitudeDelta: 0.005, longitudeDelta: 0.005 }}>
            <Marker coordinate={onde} />
          </MapView>
        ) : falha ? (
          <Text style={[styles.aviso, { color: colors.textSecondary }]}>{falha}</Text>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
      <Campo value={endereco} onChangeText={setEndereco} placeholder="Nome do local (opcional)" maxLength={200} />
      <SheetPrimaryButton
        label="Enviar localização atual"
        loading={enviando}
        disabled={!onde}
        onPress={() => onde && onEnviar({ type: 'location', lat: onde.latitude, lng: onde.longitude, label: endereco.trim() })}
      />
    </View>
  );
}

function Comunicado({ enviando, onEnviar }: FormProps) {
  const { colors } = useTheme();
  const [aviso, setAviso] = useState('');
  return (
    <View style={styles.form}>
      <Campo value={aviso} onChangeText={setAviso} placeholder="Escreva o comunicado" multiline maxLength={2000} />
      <Text style={[styles.texto, { color: colors.textSecondary }]}>
        Cada pessoa do grupo toca em "Li e estou ciente", e você vê quem ainda não confirmou.
      </Text>
      <SheetPrimaryButton
        label="Enviar comunicado"
        loading={enviando}
        disabled={!aviso.trim()}
        onPress={() => onEnviar({ type: 'announcement', text: aviso.trim() })}
      />
    </View>
  );
}

const TELAS = {
  announcement: ['Novo comunicado', Comunicado],
  poll: ['Nova enquete', Enquete],
  contact: ['Enviar contato', Contato],
  event: ['Novo evento', Evento],
  location: ['Enviar localização', Localizacao],
  ficha: ['Enviar FD', Ficha],
  orcamento: ['Enviar orçamento', Orcamento],
} as const;

/** Janela de criação de enquete, contato, evento ou localização. */
export default function CriarExtra({
  tipo,
  enviando,
  onClose,
  onEnviar,
}: FormProps & { tipo: TipoExtra | null; onClose: () => void }) {
  // Guarda o último tipo para o conteúdo não sumir enquanto a folha desce.
  const [ultimo, setUltimo] = useState<TipoExtra>('poll');
  useEffect(() => {
    if (tipo) setUltimo(tipo);
  }, [tipo]);
  const [titulo, Formulario] = TELAS[tipo ?? ultimo];
  // O contato usa os mesmos blocos de "Nova conversa".
  const emBlocos = (tipo ?? ultimo) === 'contact';

  return (
    <SheetModal
      visible={Boolean(tipo)}
      onClose={onClose}
      title={titulo}
      size={emBlocos ? 'tall' : 'auto'}
      scroll={!emBlocos}
      tituloCentro={emBlocos}
    >
      <Formulario key={tipo ?? ultimo} enviando={enviando} onEnviar={onEnviar} />
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  form: { gap: 10 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cresce: { flex: 1, minWidth: 0 },
  rotulo: { fontSize: 13, fontWeight: '700' },
  texto: { fontSize: 15.5 },
  data: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(127,127,127,0.16)' },
  mapa: { height: 220, borderRadius: 16, overflow: 'hidden', backgroundColor: 'rgba(127,127,127,0.12)' },
  centro: { alignItems: 'center', justifyContent: 'center' },
  aviso: { textAlign: 'center', paddingHorizontal: 24 },
  listaFicha: { height: 360 },
  linhaFicha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  seloFicha: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
