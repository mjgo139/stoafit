import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { normalizar } from '../lib/alimentos';
import { formatoNumero } from '../lib/logica';
import { etiquetaDe, macrosDe } from '../lib/nutricion';
import { CODIGO_VALIDO, alimentoDeProducto, codigoDeId } from '../lib/productos';
import type { Alimento, Producto } from '../lib/tipos';
import { SelloVerificado } from '../ui/alimento';
import { useSesion } from '../ui/contexto';
import { Escaner } from '../ui/Escaner';
import { CabeceraPagina } from '../ui/familia';
import { HojaAlimento, type FormAlimento } from '../ui/HojaAlimento';
import { Icono } from '../../familia/iconos';
import { Cargando, Hoja, Vacio } from '../ui/piezas';

type Pestana = 'creados' | 'privados' | 'recetas' | 'verificar';

/**
 * Alimentos (v1.25.0, pedido del dueño: "un apartado específico para crear alimento y ver los creados").
 * Crear (para todos, privado o receta), buscar por código de barras (cámara o foto) y ver lo que cargaste.
 * Admin y cargadores: "Por verificar" con el botón Verificar y el acceso al panel de productos.
 * Lecturas: los productos que cargaste (1 consulta, hasta 200), tus alimentos privados y, si sos cargador, los sin verificar.
 */
export default function Alimentos() {
  const { repo, usuario, cargador, admin, aviso } = useSesion();
  const nav = useNavigate();
  const [pestana, setPestana] = useState<Pestana>('creados');
  const [creados, setCreados] = useState<Producto[] | null>(null);
  const [propios, setPropios] = useState<Alimento[] | null>(null);
  const [pendientes, setPendientes] = useState<Producto[] | null>(null);
  const [form, setForm] = useState<FormAlimento | null>(null);
  const [ver, setVer] = useState<Alimento | null>(null);
  const [escanear, setEscanear] = useState(false);
  const [texto, setTexto] = useState('');

  const recargar = useCallback(() => {
    repo.leerProductosDe(usuario.uid).then(setCreados).catch(() => setCreados([]));
    repo.leerPropios(usuario.uid).then(setPropios).catch(() => setPropios([]));
    if (cargador) repo.leerSinVerificar().then(setPendientes).catch(() => setPendientes([]));
  }, [repo, usuario.uid, cargador]);
  useEffect(recargar, [recargar]);

  const privados = useMemo(() => propios?.filter((a) => !a.receta) ?? null, [propios]);
  const recetas = useMemo(() => propios?.filter((a) => a.receta) ?? null, [propios]);
  const listas: Record<Pestana, Alimento[] | null> = {
    creados: creados?.map(alimentoDeProducto) ?? null,
    privados,
    recetas,
    verificar: pendientes?.map(alimentoDeProducto) ?? null,
  };
  const q = normalizar(texto.trim());
  const lista = listas[pestana]?.filter((a) => !q || normalizar(`${a.nombre} ${a.marca ?? ''} ${a.codigo ?? ''}`).includes(q)) ?? null;

  const pestanas: { v: Pestana; t: string; n?: number }[] = [
    { v: 'creados', t: 'Para todos', n: creados?.length },
    { v: 'privados', t: 'Privados', n: privados?.length },
    { v: 'recetas', t: 'Recetas', n: recetas?.length },
    ...(cargador ? [{ v: 'verificar' as const, t: 'Por verificar', n: pendientes?.length }] : []),
  ];

  /** Tocar un alimento: corregir (admin/cargador o privado propio), abrir la receta, o ver su ficha */
  function abrir(a: Alimento) {
    if (a.receta) { nav(`/receta?id=${a.id}`); return; }
    if (a.compartido && cargador) { setForm({ inicial: etiquetaDe(a), editar: a, codigo: a.codigo ?? codigoDeId(a.id) ?? undefined }); return; }
    if (a.propio) { setForm({ inicial: etiquetaDe(a), editar: a, privado: true }); return; }
    setVer(a);
  }

  async function verificar(p: Producto) {
    await repo.guardarProducto({ ...p, verificado: true, verificadoPor: usuario.uid, actualizado: Date.now() });
    aviso(`${p.nombre} quedó verificado`);
    recargar();
  }

  /** Código leído (cámara, foto o a mano): si ya está, se abre; si no, se carga */
  async function porCodigo(c: string) {
    setEscanear(false);
    const p = await repo.leerProducto(c).catch(() => null);
    if (p) { abrir(alimentoDeProducto(p)); return; }
    const propio = propios?.find((a) => a.codigo === c);
    if (propio) { abrir(propio); return; }
    setForm({ inicial: {}, codigo: c, aviso: `El código ${c} todavía no está en StoaFit. Cargalo y queda para todos.` });
  }

  return (
    <div className="pt-6 lg:pt-10">
      <CabeceraPagina etiqueta="Tu despensa" titulo="Alimentos" />

      <div className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="acciones-alimentos">
        {([
          ['mas', 'Crear alimento', 'Para todos', () => setForm({ inicial: {} })],
          ['ojo', 'Alimento privado', 'Solo para vos', () => setForm({ inicial: {}, privado: true })],
          ['receta', 'Nueva receta', 'Con ingredientes', () => nav('/receta')],
          ['barras', 'Buscar por código', 'Cámara o foto', () => setEscanear(true)],
        ] as const).map(([i, t, s, f]) => (
          <button key={t} className="tarjeta flex items-center gap-3 py-3 text-left transition-colors hover:border-gold2" onClick={f}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-goldbg oro"><Icono n={i} size={20} /></span>
            <span className="min-w-0"><b className="block truncate text-[15px]">{t}</b><span className="block truncate text-[12.5px] text-mu">{s}</span></span>
          </button>
        ))}
      </div>

      {cargador && (
        <div className="mt-3 flex items-center gap-3 rounded-[14px] border border-gold2 p-3" data-testid="control-admin">
          <SelloVerificado a={{ compartido: true, verificado: true } as Alimento} />
          <span className="min-w-0 flex-1 text-[13.5px] text-mu">
            {admin ? 'Sos admin' : 'Sos cargador'}: lo que cargás o corregís queda verificado para todos.
          </span>
          <Link to="/productos" className="shrink-0 text-[13.5px] font-semibold oro">Reportes →</Link>
        </div>
      )}

      <div className="mt-6 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Tus alimentos">
        {pestanas.map((p) => (
          <button key={p.v} role="tab" aria-selected={pestana === p.v} className={`chip shrink-0 ${pestana === p.v ? 'chip-on' : ''}`} onClick={() => setPestana(p.v)}>
            {p.t}{p.n !== undefined && <span className="num ml-1 opacity-70">{p.n}</span>}
          </button>
        ))}
      </div>

      <input className="campo mt-3" placeholder="Buscar en esta lista" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar en tus alimentos" />

      <div className="mt-4">
        {!lista ? <Cargando forma="lista" /> : lista.length === 0 ? (
          <Vacio titulo={q ? 'Sin resultados' : pestana === 'verificar' ? 'Todo verificado' : 'Todavía no hay nada acá'}
            linea={q ? 'Probá con otra palabra.' : pestana === 'creados' ? 'Lo que cargues con "Crear alimento" queda para todos y aparece acá.' : pestana === 'privados' ? 'Los alimentos privados solo los ves vos.' : pestana === 'recetas' ? 'Armá una receta con sus ingredientes.' : 'Los productos que cargan los usuarios aparecen acá hasta que los revises.'} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Lista de alimentos">
            {lista.map((a) => {
              const p = a.porciones[0] ?? { nombre: '100 g', gramos: 100 };
              const m = macrosDe(a, p.gramos);
              const prod = pestana === 'verificar' ? pendientes?.find((x) => alimentoDeProducto(x).id === a.id) : undefined;
              return (
                <li key={a.id} className="tarjeta flex items-center gap-3 py-3 transition-colors hover:border-gold2" data-testid="mi-alimento">
                  <button className="min-w-0 flex-1 text-left" onClick={() => abrir(a)}>
                    <span className="flex items-center gap-2">
                      <b className="truncate text-[15px]">{a.nombre}</b>
                      <SelloVerificado a={a} chico />
                    </span>
                    <span className="mt-0.5 block truncate text-[13.5px] text-mu">
                      <b className="font-semibold text-tx">{formatoNumero(m.kcal)} kcal</b> · {p.nombre}{a.marca ? ` · ${a.marca}` : ''}
                      {a.codigo && CODIGO_VALIDO.test(a.codigo) ? ` · ${a.codigo}` : ''}
                    </span>
                  </button>
                  {prod
                    ? <button className="btn h-10 shrink-0 px-4 text-[12.5px]" onClick={() => verificar(prod)}>Verificar</button>
                    : <Icono n="editar" size={20} className="shrink-0 text-mu" />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <HojaAlimento form={form} alCerrar={() => setForm(null)} alListo={(tipo) => {
        setForm(null);
        if (tipo === 'propio-nuevo') setPestana('privados');
        if (tipo === 'creado') setPestana('creados');
        recargar();
      }} />

      <Hoja abierta={escanear} alCerrar={() => setEscanear(false)} etiqueta="Buscar por código" titulo="Código de barras">
        {escanear && <Escaner alLeer={porCodigo} />}
      </Hoja>

      <Hoja abierta={!!ver} alCerrar={() => setVer(null)} etiqueta="Alimento de StoaFit" titulo={ver?.nombre ?? ''}>
        {ver && (() => {
          const p = ver.porciones[0] ?? { nombre: '100 g', gramos: 100 };
          const m = macrosDe(ver, p.gramos);
          return (
            <div>
              <div className="flex flex-wrap items-center gap-2"><SelloVerificado a={ver} />{ver.marca && <span className="text-[13.5px] text-mu">{ver.marca}</span>}</div>
              <p className="mt-3 text-[15px]">Por {p.nombre}: <b className="num">{formatoNumero(m.kcal)} kcal</b> · P {formatoNumero(m.prot)} · C {formatoNumero(m.carb)} · G {formatoNumero(m.gras)}</p>
              <p className="mt-3 text-[13.5px] text-mu">{ver.verificado ? 'Un administrador revisó estos valores.' : 'Todavía no lo revisó un administrador. Solo un administrador puede corregirlo.'}</p>
            </div>
          );
        })()}
      </Hoja>
    </div>
  );
}

