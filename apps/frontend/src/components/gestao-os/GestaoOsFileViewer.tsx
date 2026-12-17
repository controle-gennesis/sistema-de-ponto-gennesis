'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

/**
 * Visualizador de arquivos no navegador (POC E1, req 34): PDF, imagem, desenho 2D (DXF/DWG) e modelo 3D
 * (IFC, glTF/GLB, OBJ). RVT precisa do conversor da Autodesk e ainda não abre aqui.
 */

export type FileViewKind = 'pdf' | 'image' | 'cad2d' | 'model3d' | 'rvt' | 'other';

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'];
const MODEL3D_EXT = ['ifc', 'glb', 'gltf', 'obj'];

function extensionOf(value: string): string {
  const clean = value.split(/[?#]/)[0] || '';
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function fileViewKind(name?: string | null, url?: string | null): FileViewKind {
  const ext = extensionOf(name || '') || extensionOf(url || '');
  if (ext === 'pdf') return 'pdf';
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (ext === 'dxf' || ext === 'dwg') return 'cad2d';
  if (MODEL3D_EXT.includes(ext)) return 'model3d';
  if (ext === 'rvt' || ext === 'rfa') return 'rvt';
  return 'other';
}

/** Tem pré-visualização no navegador? (RVT mostra o aviso do conversor.) */
export function canViewFile(name?: string | null, url?: string | null): boolean {
  return fileViewKind(name, url) !== 'other';
}

async function fetchBuffer(src: string): Promise<ArrayBuffer> {
  const res = await fetch(src);
  if (res.status === 403) throw new Error('Documento restrito. Você não tem permissão para abrir este arquivo.');
  if (!res.ok) throw new Error('Não foi possível carregar o arquivo.');
  return res.arrayBuffer();
}

const toolbarBtn =
  'inline-flex items-center gap-1.5 rounded-md border border-gray-600 bg-gray-800/90 px-2.5 py-1.5 text-xs font-medium text-gray-100 hover:bg-gray-700';

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-gray-900/80 p-6 text-center text-sm text-gray-100">
      {children}
    </div>
  );
}

/** Desenho 2D: DXF direto; DWG é convertido para DXF no navegador. Zoom com a roda, deslocar arrastando. */
function Cad2dViewer({ src, ext }: { src: string; ext: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const buffer = await fetchBuffer(src);
        let dxfBlob: Blob;
        if (ext === 'dwg') {
          const { LibreDwg } = await import('@mlightcad/libredwg-web');
          const libredwg = await LibreDwg.create('/wasm');
          const dxf = libredwg.dwg_write_dxf(buffer);
          if (!dxf) throw new Error('Não foi possível converter este DWG.');
          dxfBlob = new Blob([dxf as BlobPart], { type: 'application/dxf' });
        } else {
          dxfBlob = new Blob([buffer], { type: 'application/dxf' });
        }
        if (cancelled || !hostRef.current) return;
        objectUrl = URL.createObjectURL(dxfBlob);
        const THREE = await import('three');
        const { DxfViewer } = await import('dxf-viewer');
        if (cancelled || !hostRef.current) return;
        const viewer = new DxfViewer(hostRef.current, {
          autoResize: true,
          clearColor: new THREE.Color('#111827'),
          colorCorrection: true,
          antialias: true,
        } as any);
        viewerRef.current = viewer;
        await viewer.Load({ url: objectUrl, fonts: ['/fonts/LiberationSans-Regular.ttf'] } as any);
        if (!cancelled) setState('ready');
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Não foi possível abrir o desenho.');
          setState('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      try {
        viewerRef.current?.Destroy();
      } catch {
        /* ignora */
      }
      viewerRef.current = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, ext]);

  const zoom = (factor: number) => {
    const v = viewerRef.current;
    const cam = v?.GetCamera?.();
    if (!cam) return;
    cam.zoom *= factor;
    cam.updateProjectionMatrix();
    v.Render();
  };
  const fit = () => {
    const v = viewerRef.current;
    const b = v?.GetBounds?.();
    if (b) v.FitView(b.minX, b.maxX, b.minY, b.maxY, 0.1);
  };

  return (
    <div className="relative h-full min-h-[60vh] w-full overflow-hidden rounded-lg bg-gray-900">
      <div ref={hostRef} className="h-full min-h-[60vh] w-full" data-viewer="cad2d" data-state={state} />
      {state === 'loading' ? <Overlay>Carregando desenho…</Overlay> : null}
      {state === 'error' ? <Overlay>{error}</Overlay> : null}
      {state === 'ready' ? (
        <div className="absolute left-3 top-3 z-10 flex gap-1.5">
          <button type="button" className={toolbarBtn} onClick={() => zoom(1.4)} title="Ampliar">
            <ZoomIn className="h-4 w-4" /> Ampliar
          </button>
          <button type="button" className={toolbarBtn} onClick={() => zoom(1 / 1.4)} title="Reduzir">
            <ZoomOut className="h-4 w-4" /> Reduzir
          </button>
          <button type="button" className={toolbarBtn} onClick={fit} title="Ajustar à tela">
            <Maximize2 className="h-4 w-4" /> Ajustar
          </button>
        </div>
      ) : null}
      {state === 'ready' ? (
        <p className="absolute bottom-2 left-3 z-10 text-[11px] text-gray-400">
          Roda do mouse: aproximar e afastar · Arrastar: deslocar
        </p>
      ) : null}
    </div>
  );
}

/** Modelo 3D: IFC (BIM aberto), glTF/GLB e OBJ. Girar arrastando, roda para aproximar, botão direito para deslocar. */
function Model3dViewer({ src, ext }: { src: string; ext: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<{ zoom: (f: number) => void; fit: () => void } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | null = null;
    (async () => {
      try {
        const buffer = await fetchBuffer(src);
        const THREE = await import('three');
        const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
        if (cancelled || !hostRef.current) return;
        const host = hostRef.current;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#111827');
        scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
        const sun = new THREE.DirectionalLight(0xffffff, 1.4);
        sun.position.set(5, 10, 7);
        scene.add(sun);

        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        host.appendChild(renderer.domElement);
        const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100000);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;

        const root = new THREE.Group();
        scene.add(root);

        if (ext === 'ifc') {
          const WebIFC = await import('web-ifc');
          const api = new WebIFC.IfcAPI();
          api.SetWasmPath('/wasm/', true);
          await api.Init();
          const modelId = api.OpenModel(new Uint8Array(buffer));
          api.StreamAllMeshes(modelId, (mesh: any) => {
            const placed = mesh.geometries;
            for (let i = 0; i < placed.size(); i++) {
              const pg = placed.get(i);
              const geom = api.GetGeometry(modelId, pg.geometryExpressID);
              const verts = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize()) as Float32Array;
              const index = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize()) as Uint32Array;
              const positions = new Float32Array((verts.length / 6) * 3);
              const normals = new Float32Array((verts.length / 6) * 3);
              for (let v = 0; v < verts.length / 6; v++) {
                positions.set(verts.subarray(v * 6, v * 6 + 3), v * 3);
                normals.set(verts.subarray(v * 6 + 3, v * 6 + 6), v * 3);
              }
              const bg = new THREE.BufferGeometry();
              bg.setAttribute('position', new THREE.BufferAttribute(positions, 3));
              bg.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
              bg.setIndex(new THREE.BufferAttribute(index.slice(), 1));
              const c = pg.color;
              const material = new THREE.MeshStandardMaterial({
                color: new THREE.Color(c.x, c.y, c.z),
                opacity: c.w,
                transparent: c.w < 1,
                side: THREE.DoubleSide,
              });
              const m = new THREE.Mesh(bg, material);
              m.applyMatrix4(new THREE.Matrix4().fromArray(pg.flatTransformation));
              root.add(m);
              geom.delete();
            }
          });
          api.CloseModel(modelId);
        } else if (ext === 'glb' || ext === 'gltf') {
          const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
          const gltf = await new GLTFLoader().parseAsync(buffer, '');
          root.add(gltf.scene);
        } else if (ext === 'obj') {
          const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
          const obj = new OBJLoader().parse(new TextDecoder().decode(buffer));
          obj.traverse((o: any) => {
            if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0xb0b7c3, side: THREE.DoubleSide });
          });
          root.add(obj);
        }

        if (cancelled) return;
        if (!root.children.length) throw new Error('O arquivo não tem geometria para mostrar.');

        const fitCamera = () => {
          const box = new THREE.Box3().setFromObject(root);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const radius = Math.max(size.x, size.y, size.z, 0.001);
          camera.near = radius / 1000;
          camera.far = radius * 1000;
          camera.updateProjectionMatrix();
          camera.position.copy(center).add(new THREE.Vector3(radius * 1.2, radius * 0.9, radius * 1.2));
          controls.target.copy(center);
          controls.update();
        };
        fitCamera();

        const resize = () => {
          const w = host.clientWidth || 1;
          const h = host.clientHeight || 1;
          renderer.setSize(w, h);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(host);

        let raf = 0;
        const loop = () => {
          controls.update();
          renderer.render(scene, camera);
          raf = requestAnimationFrame(loop);
        };
        loop();

        apiRef.current = {
          zoom: (f: number) => {
            const dir = camera.position.clone().sub(controls.target).multiplyScalar(1 / f);
            camera.position.copy(controls.target).add(dir);
            controls.update();
          },
          fit: fitCamera,
        };
        dispose = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          controls.dispose();
          root.traverse((o: any) => {
            o.geometry?.dispose?.();
            const mat = o.material;
            if (Array.isArray(mat)) mat.forEach((x: any) => x.dispose?.());
            else mat?.dispose?.();
          });
          renderer.dispose();
          renderer.domElement.remove();
        };
        setState('ready');
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Não foi possível abrir o modelo.');
          setState('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      apiRef.current = null;
      dispose?.();
    };
  }, [src, ext]);

  return (
    <div className="relative h-full min-h-[60vh] w-full overflow-hidden rounded-lg bg-gray-900">
      <div ref={hostRef} className="absolute inset-0" data-viewer="model3d" data-state={state} />
      {state === 'loading' ? <Overlay>Carregando modelo 3D…</Overlay> : null}
      {state === 'error' ? <Overlay>{error}</Overlay> : null}
      {state === 'ready' ? (
        <div className="absolute left-3 top-3 z-10 flex gap-1.5">
          <button type="button" className={toolbarBtn} onClick={() => apiRef.current?.zoom(1.4)}>
            <ZoomIn className="h-4 w-4" /> Aproximar
          </button>
          <button type="button" className={toolbarBtn} onClick={() => apiRef.current?.zoom(1 / 1.4)}>
            <ZoomOut className="h-4 w-4" /> Afastar
          </button>
          <button type="button" className={toolbarBtn} onClick={() => apiRef.current?.fit()}>
            <Maximize2 className="h-4 w-4" /> Ajustar
          </button>
        </div>
      ) : null}
      {state === 'ready' ? (
        <p className="absolute bottom-2 left-3 z-10 text-[11px] text-gray-400">
          Arrastar: girar · Roda do mouse: aproximar e afastar · Botão direito: deslocar
        </p>
      ) : null}
    </div>
  );
}

/** Imagem com zoom (botões e roda) e deslocamento por arrasto. */
function ImageViewer({ src, alt }: { src: string; alt: string }) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  return (
    <div
      className="relative h-full min-h-[60vh] w-full select-none overflow-hidden rounded-lg bg-gray-900"
      onWheel={(e) => setScale((s) => Math.min(20, Math.max(0.1, s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
      onMouseDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
      }}
      onMouseMove={(e) => {
        const d = drag.current;
        if (d) setPos({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
      }}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
    >
      <div className="flex h-full min-h-[60vh] w-full items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`, maxWidth: '100%', maxHeight: '75vh' }}
        />
      </div>
      <div className="absolute left-3 top-3 z-10 flex gap-1.5">
        <button type="button" className={toolbarBtn} onClick={() => setScale((s) => Math.min(20, s * 1.3))}>
          <ZoomIn className="h-4 w-4" /> Ampliar
        </button>
        <button type="button" className={toolbarBtn} onClick={() => setScale((s) => Math.max(0.1, s / 1.3))}>
          <ZoomOut className="h-4 w-4" /> Reduzir
        </button>
        <button
          type="button"
          className={toolbarBtn}
          onClick={() => {
            setScale(1);
            setPos({ x: 0, y: 0 });
          }}
        >
          <Maximize2 className="h-4 w-4" /> Ajustar
        </button>
      </div>
    </div>
  );
}

export function GestaoOsFileViewerModal({
  url,
  name,
  title: titleProp,
  onClose,
}: {
  url: string;
  name?: string | null;
  /** Título da janela; sem ele usa o nome do arquivo. */
  title?: string;
  onClose: () => void;
}) {
  const kind = fileViewKind(name, url);
  const ext = extensionOf(name || '') || extensionOf(url);
  const src = resolveApiMediaUrl(url) || '';
  const title = titleProp || name || 'Arquivo';

  return (
    <Modal isOpen onClose={onClose} title={title} size="full">
      <div className="h-[78vh]" data-file-viewer={kind}>
        {kind === 'pdf' ? (
          <iframe src={src} title={title} className="h-full w-full rounded-lg border-0 bg-white" />
        ) : kind === 'image' ? (
          <ImageViewer src={src} alt={title} />
        ) : kind === 'cad2d' ? (
          <Cad2dViewer src={src} ext={ext} />
        ) : kind === 'model3d' ? (
          <Model3dViewer src={src} ext={ext} />
        ) : kind === 'rvt' ? (
          <div className="flex h-full items-center justify-center rounded-lg bg-gray-50 p-8 text-center text-sm text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            <div className="max-w-md space-y-2">
              <p className="font-medium text-gray-900 dark:text-gray-100">Modelo Revit (RVT)</p>
              <p>
                Para ver um RVT no navegador é preciso o conversor da Autodesk (APS), que ainda não está ligado. Baixe
                o arquivo ou exporte o modelo do Revit em IFC, que abre aqui direto.
              </p>
            </div>
          </div>
        ) : (
          <p className="p-6 text-sm text-gray-500">Este tipo de arquivo não tem pré-visualização.</p>
        )}
      </div>
    </Modal>
  );
}
