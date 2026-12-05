import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import { codigoValido, digitoOk } from '../lib/openfoodfacts';
import { Icono } from '../../familia/iconos';
import { SIN_POSTER } from './CamaraFoto';

type Detector = { detect: (v: ImageBitmapSource) => Promise<{ rawValue: string }[]> };
const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

/**
 * Crea el detector de códigos de barras:
 *  - Android (Chrome y la APK): el del sistema, rápido y sin descargar nada.
 *  - iPhone y otros: ZXing (WebAssembly), que se descarga recién al abrir el escáner.
 */
async function crearDetector(): Promise<Detector> {
  const nativo = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (nativo) {
    try {
      const sop = (await nativo.getSupportedFormats?.()) ?? FORMATOS;
      if (FORMATOS.some((f) => sop.includes(f))) return new nativo({ formats: FORMATOS.filter((f) => sop.includes(f)) });
    } catch { /* se usa ZXing */ }
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasm }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({ overrides: { locateFile: (ruta: string, prefijo: string) => (ruta.endsWith('.wasm') ? wasm : prefijo + ruta) } });
  return new BarcodeDetector({ formats: FORMATOS as never[] }) as unknown as Detector;
}

/**
 * Lee el código de barras de una foto (v1.25.0: en la PC muchas veces no hay cámara).
 * Devuelve el código si el dígito verificador cierra, o null.
 */
export async function codigoDeFoto(archivo: Blob): Promise<string | null> {
  const detector = await crearDetector();
  const imagen = await createImageBitmap(archivo);
  try {
    const r = await detector.detect(imagen);
    return r.map((x) => codigoValido(x.rawValue)).find((x): x is string => !!x && digitoOk(x)) ?? null;
  } finally { imagen.close?.(); }
}

/** PC con mouse: ahí lo más común es subir una foto (muchas no tienen cámara) */
export const enPC = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

/** Botón (y zona para soltar) para leer el código desde una foto guardada */
function SubirFotoCodigo({ alLeer, principal }: { alLeer: (codigo: string) => void; principal: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [estado, setEstado] = useState<'' | 'leyendo' | 'no'>('');
  async function leer(f?: File | null) {
    if (!f) return;
    setEstado('leyendo');
    try {
      const c = await codigoDeFoto(f);
      if (c) { setEstado(''); alLeer(c); } else setEstado('no');
    } catch { setEstado('no'); }
  }
  return (
    <div className="mt-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); leer(e.dataTransfer.files?.[0]); }}>
      <input ref={entrada} type="file" accept="image/*" className="hidden" aria-label="Foto del código de barras"
        onChange={(e) => { leer(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className={`${principal ? 'btn' : 'btn-sec'} w-full`} disabled={estado === 'leyendo'} onClick={() => entrada.current?.click()} data-testid="subir-foto-codigo">
        <Icono n="descargar" size={20} className="rotate-180" />{estado === 'leyendo' ? 'Leyendo la foto…' : 'Subir foto del código'}
      </button>
      <p className={`mt-1.5 text-center text-[12.5px] ${estado === 'no' ? 'text-miss' : 'text-mu'}`} role={estado === 'no' ? 'alert' : undefined}>
        {estado === 'no' ? 'No encontramos un código en esa foto. Probá con una más de cerca y derecha, o escribilo abajo.' : 'También podés arrastrar la foto acá.'}
      </p>
    </div>
  );
}

/** Escáner con la cámara de atrás. También se puede subir una foto del código o escribirlo a mano. */
export function Escaner({ alLeer }: { alLeer: (codigo: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [estado, setEstado] = useState<'iniciando' | 'buscando' | 'sin-camara' | 'denegado'>('iniciando');
  const [manual, setManual] = useState('');
  const [leidoDeFoto, setLeidoDeFoto] = useState<string | null>(null);
  const leido = useRef(false);
  // Para no leer mal: el mismo código tiene que verse en 3 cuadros seguidos y su dígito verificador tiene que cerrar.
  // Después se muestra el número y la persona confirma (o vuelve a escanear).
  const [encontrado, setEncontrado] = useState<string | null>(null);
  const ultimo = useRef<{ c: string; n: number }>({ c: '', n: 0 });
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vivo = true;
    let flujo: MediaStream | null = null;
    let t = 0;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setEstado('sin-camara'); return; }
      try {
        flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        if (vivo) setEstado((e as DOMException)?.name === 'NotAllowedError' ? 'denegado' : 'sin-camara');
        return;
      }
      if (!vivo) { flujo.getTracks().forEach((x) => x.stop()); return; }
      const v = video.current!;
      v.srcObject = flujo;
      await v.play().catch(() => undefined);
      let detector: Detector;
      try { detector = await crearDetector(); } catch { if (vivo) setEstado('sin-camara'); return; }
      if (!vivo) return;
      setEstado('buscando');
      const mirar = async () => {
        if (!vivo || leido.current) return;
        try {
          if (v.readyState >= 2) {
            const r = await detector.detect(v);
            const c = r.map((x) => codigoValido(x.rawValue)).find((x): x is string => !!x && digitoOk(x));
            if (c) ultimo.current = ultimo.current.c === c ? { c, n: ultimo.current.n + 1 } : { c, n: 1 };
            if (c && ultimo.current.n >= 3 && vivo && !leido.current) {
              leido.current = true;
              navigator.vibrate?.(60);
              setEncontrado(c);
              return;
            }
          }
        } catch { /* cuadro sin código */ }
        t = window.setTimeout(mirar, 180);
      };
      mirar();
    })();
    return () => { vivo = false; clearTimeout(t); flujo?.getTracks().forEach((x) => x.stop()); };
  }, [alLeer, vuelta]);

  const valido = codigoValido(manual);
  return (
    <div>
      {estado !== 'sin-camara' && estado !== 'denegado' && (
        <div className="relative overflow-hidden rounded-[16px] bg-black" style={{ aspectRatio: '4 / 3' }}>
          <video ref={video} className={`h-full w-full object-cover transition-opacity ${estado === 'buscando' ? 'opacity-100' : 'opacity-0'}`}
            playsInline muted autoPlay poster={SIN_POSTER} aria-label="Cámara" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-[38%] w-[78%] rounded-[12px] border-2 border-lat-on" style={{ boxShadow: '0 0 0 9999px color-mix(in srgb, var(--icono-fondo) 40%, transparent)' }}>
              <span className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-[var(--icono-laurel)]" />
            </div>
          </div>
          <p className="absolute inset-x-0 bottom-3 text-center text-[13.5px] font-semibold text-lat-on">
            {estado === 'iniciando' ? 'Abriendo la cámara…' : 'Apuntá al código de barras del envase'}
          </p>
          {encontrado && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--icono-fondo)] p-5 text-center text-lat-on" data-testid="codigo-leido">
              <span className="text-[13.5px] text-lat-mu">Leímos este código. ¿Coincide con el del envase?</span>
              <span className="num text-[28px] tracking-[.06em]">{encontrado}</span>
              <div className="grid w-full max-w-[320px] grid-cols-2 gap-2">
                <button type="button" className="btn-sec" onClick={() => { leido.current = false; ultimo.current = { c: '', n: 0 }; setEncontrado(null); setVuelta((x) => x + 1); }}>Escanear de nuevo</button>
                <button type="button" className="btn" onClick={() => alLeer(encontrado)}>Usar este</button>
              </div>
            </div>
          )}
        </div>
      )}
      {(estado === 'sin-camara' || estado === 'denegado') && (
        <div className="rounded-[12px] border border-dashed border-ln3 p-4 text-center text-[15px] text-mu" role="alert">
          <Icono n="alerta" className="mx-auto oro" />
          <p className="mt-2">{estado === 'denegado'
            ? (Capacitor.isNativePlatform()
              ? 'StoaFit no tiene permiso para usar la cámara. Activalo en Ajustes del teléfono → Aplicaciones → StoaFit → Permisos → Cámara, o escribí el código abajo.'
              : 'No diste permiso para usar la cámara. Podés activarlo en los ajustes del navegador, o escribir el código abajo.')
            : 'No encontramos una cámara en este dispositivo. Subí una foto del código o escribí los números que están debajo de las barras.'}</p>
        </div>
      )}
      <SubirFotoCodigo alLeer={(c) => { setManual(c); setLeidoDeFoto(c); }} principal={estado === 'sin-camara' || estado === 'denegado' || enPC()} />
      {leidoDeFoto && (
        <div className="mt-3 rounded-[12px] border border-gold2 p-3 text-center" data-testid="codigo-de-foto">
          <span className="text-[13.5px] text-mu">Leímos este código en la foto. ¿Coincide con el del envase?</span>
          <span className="num mt-1 block text-[26px] tracking-[.06em]">{leidoDeFoto}</span>
          <button type="button" className="btn mt-2 w-full" onClick={() => alLeer(leidoDeFoto)}>Usar este</button>
        </div>
      )}
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (valido) alLeer(valido); }}>
        <input className="campo flex-1" inputMode="numeric" placeholder="O escribí el código: 7840…" value={manual}
          onChange={(e) => setManual(e.target.value.replace(/\D/g, '').slice(0, 14))} aria-label="Código de barras a mano" />
        <button className="btn h-12 shrink-0 px-4 text-[12.5px]" disabled={!valido}>Buscar</button>
      </form>
    </div>
  );
}
