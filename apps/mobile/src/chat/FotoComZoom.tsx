import React, { useMemo, useRef } from 'react';
import { Animated, GestureResponderEvent, Image, PanResponder, Platform, ScrollView, View } from 'react-native';

const MAXIMO = 4;
const NO_TOQUE_DUPLO = 2.5;

type Props = {
  uri: string;
  largura: number;
  altura: number;
  /** Avisa quando a foto está ampliada, para a lista parar de passar de foto. */
  onAmpliar: (ampliada: boolean) => void;
};

/** Reconhece dois toques seguidos no mesmo lugar, sem atrapalhar o arraste nem a pinça. */
function useToqueDuplo(acao: (x: number, y: number) => void) {
  const inicio = useRef<{ x: number; y: number; multi: boolean } | null>(null);
  const ultimo = useRef(0);
  return {
    onTouchStart: (e: GestureResponderEvent) => {
      const { pageX, pageY, touches } = e.nativeEvent;
      if (touches.length > 1) {
        if (inicio.current) inicio.current.multi = true;
        return;
      }
      inicio.current = { x: pageX, y: pageY, multi: false };
    },
    onTouchEnd: (e: GestureResponderEvent) => {
      const de = inicio.current;
      const { pageX, pageY, touches } = e.nativeEvent;
      if (touches.length > 0 || !de) return;
      inicio.current = null;
      if (de.multi || Math.hypot(pageX - de.x, pageY - de.y) > 12) {
        ultimo.current = 0;
        return;
      }
      const agora = Date.now();
      if (agora - ultimo.current < 280) {
        ultimo.current = 0;
        acao(pageX, pageY);
      } else {
        ultimo.current = agora;
      }
    },
  };
}

/** No iPhone o zoom é o do próprio sistema: pinça, arraste e dois toques. */
function ZoomIos({ uri, largura, altura, onAmpliar }: Props) {
  const lista = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const escala = useRef(1);
  const toque = useToqueDuplo((x, y) => {
    const ampliar = escala.current <= 1.01;
    const w = ampliar ? largura / NO_TOQUE_DUPLO : largura;
    const h = ampliar ? altura / NO_TOQUE_DUPLO : altura;
    (lista.current as any)?.scrollResponderZoomTo({
      x: ampliar ? x - w / 2 : 0,
      y: ampliar ? y - h / 2 : 0,
      width: w,
      height: h,
      animated: true,
    });
    escala.current = ampliar ? NO_TOQUE_DUPLO : 1;
    onAmpliar(ampliar);
  });

  return (
    <ScrollView
      ref={lista}
      style={{ width: largura, height: altura }}
      maximumZoomScale={MAXIMO}
      minimumZoomScale={1}
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => {
        const nova = e.nativeEvent.zoomScale ?? 1;
        if (nova > 1.01 !== escala.current > 1.01) onAmpliar(nova > 1.01);
        escala.current = nova;
      }}
    >
      <View {...toque}>
        <Image source={{ uri }} style={{ width: largura, height: altura }} resizeMode="contain" />
      </View>
    </ScrollView>
  );
}

/** No Android a lista não amplia sozinha: a pinça e o arraste são tratados aqui. */
function ZoomAndroid({ uri, largura, altura, onAmpliar }: Props) {
  const escala = useRef(new Animated.Value(1)).current;
  const posicao = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const atual = useRef({ escala: 1, x: 0, y: 0 });
  const gesto = useRef({ distancia: 0, escala: 1, x: 0, y: 0, dedoX: 0, dedoY: 0 });

  const aplicar = (nova: number, x: number, y: number) => {
    const z = Math.min(MAXIMO, Math.max(1, nova));
    // Não deixa a foto sair da tela.
    const limiteX = ((z - 1) * largura) / 2;
    const limiteY = ((z - 1) * altura) / 2;
    atual.current = {
      escala: z,
      x: Math.min(limiteX, Math.max(-limiteX, x)),
      y: Math.min(limiteY, Math.max(-limiteY, y)),
    };
    escala.setValue(z);
    posicao.setValue({ x: atual.current.x, y: atual.current.y });
  };

  const comecar = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    gesto.current = {
      distancia: a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0,
      escala: atual.current.escala,
      x: atual.current.x,
      y: atual.current.y,
      dedoX: a?.pageX ?? 0,
      dedoY: a?.pageY ?? 0,
    };
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length > 1 || atual.current.escala > 1,
        onPanResponderGrant: comecar,
        onPanResponderMove: (e) => {
          const [a, b] = e.nativeEvent.touches;
          if (!a) return;
          const doisDedos = Boolean(b);
          // Mudou de um dedo para dois (ou o contrário): recomeça a conta do ponto atual.
          if (doisDedos !== gesto.current.distancia > 0) comecar(e);
          const g = gesto.current;
          if (b) {
            const distancia = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
            aplicar((g.escala * distancia) / (g.distancia || distancia), atual.current.x, atual.current.y);
          } else {
            aplicar(atual.current.escala, g.x + a.pageX - g.dedoX, g.y + a.pageY - g.dedoY);
          }
        },
        onPanResponderRelease: () => onAmpliar(atual.current.escala > 1.01),
        onPanResponderTerminate: () => onAmpliar(atual.current.escala > 1.01),
        onPanResponderTerminationRequest: () => false,
      }),
    [largura, altura, onAmpliar],
  );

  const toque = useToqueDuplo(() => {
    const ampliar = atual.current.escala <= 1.01;
    aplicar(ampliar ? NO_TOQUE_DUPLO : 1, 0, 0);
    onAmpliar(ampliar);
  });

  return (
    <View
      style={{ width: largura, height: altura, overflow: 'hidden' }}
      {...responder.panHandlers}
      onTouchStart={(e) => {
        // Com dois dedos a lista para na hora, senão ela rouba a pinça.
        if (e.nativeEvent.touches.length > 1) onAmpliar(true);
        toque.onTouchStart(e);
      }}
      onTouchEnd={(e) => {
        if (e.nativeEvent.touches.length === 0) onAmpliar(atual.current.escala > 1.01);
        toque.onTouchEnd(e);
      }}
    >
      <Animated.Image
        source={{ uri }}
        resizeMode="contain"
        style={{
          width: largura,
          height: altura,
          transform: [{ translateX: posicao.x }, { translateY: posicao.y }, { scale: escala }],
        }}
      />
    </View>
  );
}

/** Foto em tela cheia que dá para aproximar e afastar. */
export function FotoComZoom(props: Props) {
  return Platform.OS === 'ios' ? <ZoomIos {...props} /> : <ZoomAndroid {...props} />;
}
