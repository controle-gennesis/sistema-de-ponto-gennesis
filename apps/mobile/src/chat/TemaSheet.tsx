import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { Check, CheckCheck, ImagePlus, Trash2 } from 'lucide-react-native';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { coresDoTema, MAPA_DE_CORES, TEMA_PADRAO, useTemaChat, type TemaChat } from './tema';
import { erro, escolherFoto } from './folhasLista';
import { Caixa, Chip, Opcao, Opcoes, useCoresChat } from './ui';
import FundoDaConversa from './FundoDaConversa';

/** Copia a foto escolhida para a pasta do app (a original é temporária). */
async function guardarImagem(uri: string): Promise<string> {
  const pasta = new Directory(Paths.document, 'chat-fundo');
  if (!pasta.exists) pasta.create();
  const destino = new File(pasta, `fundo-${Date.now()}.jpg`);
  await new File(uri).copy(destino);
  return destino.uri;
}

function MapaDeCores({ valor, onEscolher }: { valor: string; onEscolher: (cor: string) => void }) {
  const { linha, colors } = useCoresChat();
  return (
    <View style={styles.mapa}>
      {MAPA_DE_CORES.map((fileira, i) => (
        <View key={i} style={styles.fileira}>
          {fileira.map((cor) => (
            <TouchableOpacity
              key={cor}
              style={[
                styles.cor,
                { backgroundColor: cor, borderColor: valor === cor ? colors.text : linha },
                valor === cor && styles.corAtiva,
              ]}
              onPress={() => onEscolher(cor)}
              accessibilityLabel={`Cor ${cor}`}
            >
              {valor === cor ? <Check size={14} color="#111827" strokeWidth={3} /> : null}
            </TouchableOpacity>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Tema do chat. Nada muda na conversa antes de tocar em "Pronto". */
export default function TemaSheet({
  visible,
  onClose,
  userId,
  chatId,
}: {
  visible: boolean;
  onClose: () => void;
  userId: string;
  /** Sem conversa, altera só o tema geral. */
  chatId?: string;
}) {
  const { colors, isDark, linha } = useCoresChat();
  const { tema, temProprio, salvar, usarGeral } = useTemaChat(userId, chatId);
  const [rascunho, setRascunho] = useState<TemaChat>(tema);
  const [escopo, setEscopo] = useState<'conversa' | 'geral'>(chatId ? 'conversa' : 'geral');
  const [parte, setParte] = useState<'bolha' | 'fundo'>('bolha');

  useEffect(() => {
    if (!visible) return;
    setRascunho(tema);
    setEscopo(chatId ? 'conversa' : 'geral');
    // Só ao abrir: depois disso o rascunho é de quem está mexendo.
  }, [visible]);

  const cores = coresDoTema(rascunho, isDark);

  const escolherImagem = async () => {
    const foto = await escolherFoto();
    if (!foto) return;
    try {
      const imagem = await guardarImagem(foto.uri);
      setRascunho((r) => ({ ...r, imagem }));
    } catch (e) {
      erro(e, 'Não deu para guardar a imagem');
    }
  };

  return (
    <SheetModal visible={visible} onClose={onClose} title="Tema do chat" size="tall">
      <View style={[styles.previa, { borderColor: linha }]}>
        <FundoDaConversa tema={rascunho} />
        <View style={[styles.balao, styles.deles, { backgroundColor: cores.deles.fundo }]}>
          <Text style={{ color: cores.deles.texto }}>Bom dia! Tudo certo?</Text>
        </View>
        <View style={[styles.balao, styles.meu, { backgroundColor: cores.minha.fundo }]}>
          <Text style={{ color: cores.minha.texto }}>Tudo certo, obrigado!</Text>
          <View style={styles.meta}>
            <Text style={{ color: cores.minha.suave, fontSize: 11 }}>09:41</Text>
            <CheckCheck size={14} color={cores.minha.lida} />
          </View>
        </View>
      </View>

      {chatId ? (
        <View style={styles.chips}>
          <Chip label="Esta conversa" ativo={escopo === 'conversa'} onPress={() => setEscopo('conversa')} />
          <Chip label="Todas as conversas" ativo={escopo === 'geral'} onPress={() => setEscopo('geral')} />
        </View>
      ) : null}

      <View style={styles.chips}>
        <Chip label="Minhas mensagens" ativo={parte === 'bolha'} onPress={() => setParte('bolha')} />
        <Chip label="Fundo" ativo={parte === 'fundo'} onPress={() => setParte('fundo')} />
      </View>

      <MapaDeCores valor={rascunho[parte]} onEscolher={(cor) => setRascunho((r) => ({ ...r, [parte]: cor }))} />
      <TouchableOpacity onPress={() => setRascunho((r) => ({ ...r, [parte]: '' }))} style={styles.padrao}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>Usar a cor padrão</Text>
      </TouchableOpacity>

      {parte === 'fundo' ? (
        <>
          <TouchableOpacity
            style={styles.desenhos}
            onPress={() => setRascunho((r) => ({ ...r, desenhos: !r.desenhos }))}
          >
            <Caixa marcada={rascunho.desenhos} />
            <Text style={{ color: colors.text, fontSize: 15 }}>Mostrar desenhos no fundo</Text>
          </TouchableOpacity>
          <Opcoes>
            <Opcao icon={ImagePlus} label="Escolher imagem de fundo" onPress={() => void escolherImagem()} />
            {rascunho.imagem ? (
              <Opcao icon={Trash2} label="Remover imagem" onPress={() => setRascunho((r) => ({ ...r, imagem: '' }))} perigo />
            ) : null}
          </Opcoes>
        </>
      ) : null}

      <View style={styles.rodape}>
        <SheetPrimaryButton
          label="Pronto"
          onPress={() => {
            salvar(rascunho, escopo);
            onClose();
          }}
        />
        <TouchableOpacity
          style={styles.padrao}
          onPress={() => {
            if (chatId && temProprio) usarGeral();
            else salvar(TEMA_PADRAO, 'geral');
            onClose();
          }}
        >
          <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>
            {chatId && temProprio ? 'Usar o tema geral' : 'Restaurar o tema original'}
          </Text>
        </TouchableOpacity>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  previa: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, padding: 12, gap: 8, marginBottom: 14 },
  balao: { maxWidth: '80%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  deles: { alignSelf: 'flex-start' },
  meu: { alignSelf: 'flex-end' },
  meta: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  mapa: { gap: 6 },
  fileira: { flexDirection: 'row', gap: 4 },
  cor: { flex: 1, aspectRatio: 1, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  corAtiva: { borderWidth: 2 },
  padrao: { alignItems: 'center', paddingVertical: 12 },
  desenhos: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  rodape: { marginTop: 10 },
});
