import { mensajeError } from '../data/repo';
import { nuevoId } from '../lib/logica';
import { alimentoDeEtiqueta, type Etiqueta } from '../lib/nutricion';
import { CODIGO_VALIDO } from '../lib/productos';
import type { Alimento } from '../lib/tipos';
import { FormEtiqueta } from './alimento';
import { useSesion } from './contexto';
import { Hoja } from './piezas';
import { useProductos } from './usarProductos';

/** Lo que se está creando o corrigiendo */
export interface FormAlimento {
  inicial: Partial<Etiqueta>;
  editar?: Alimento;
  aviso?: string;
  /** Llave del producto compartido: código de barras o "n-…" */
  codigo?: string;
  privado?: boolean;
}

export type Resultado = 'corregido' | 'creado' | 'existia' | 'propio-nuevo' | 'propio-editado' | 'borrado';

/**
 * Hoja para crear o corregir un alimento (v1.25.0: la usan Agregar y la pantalla Alimentos).
 * - Producto compartido nuevo: con o sin código de barras, queda para todos (verificado si lo carga un cargador).
 * - Corregir uno compartido: solo cargadores y admin; queda verificado.
 * - Privado: solo lo ve quien lo creó.
 */
export function HojaAlimento({ form, alCerrar, alListo }: {
  form: FormAlimento | null;
  alCerrar: () => void;
  alListo: (tipo: Resultado, a: Alimento) => void;
}) {
  const { repo, usuario, aviso } = useSesion();
  const productos = useProductos();
  return (
    <Hoja abierta={!!form} alCerrar={alCerrar} etiqueta={form?.codigo ? (CODIGO_VALIDO.test(form.codigo) ? 'Producto envasado' : 'Alimento de StoaFit') : form?.privado ? 'Solo para vos' : ''}
      titulo={form?.editar ? (form.codigo ? 'Corregir producto' : form.editar.nombre) : form?.codigo ? 'Cargar producto' : form?.privado ? 'Crear alimento privado' : 'Crear alimento'}>
      {form && (
        <>
          {form.aviso && <p className="mb-3 rounded-[12px] bg-acentobg p-3 text-[13.5px]" role="status" data-testid="aviso-codigo">{form.aviso}</p>}
          {!form.editar && !form.codigo && (
            <p className="mb-3 text-[13.5px] text-mu" data-testid="aviso-visibilidad">
              {form.privado ? 'Solo lo ves vos: no aparece en las búsquedas de otros usuarios.' : 'Queda en StoaFit para que lo encuentren todos. Si es algo solo tuyo, creálo como privado.'}
            </p>
          )}
          <FormEtiqueta key={form.editar?.id ?? form.codigo ?? 'nuevo'} inicial={form.inicial} codigoFijo={form.codigo}
            pedirCodigo={form.editar ? !(form.codigo && CODIGO_VALIDO.test(form.codigo)) : !form.codigo && !form.privado} soloVos={!!form.editar?.propio}
            leerFoto={productos.leerFoto}
            textoGuardar={form.codigo ? (form.editar ? 'Guardar y verificar' : 'Guardar producto') : 'Guardar alimento'}
            alBorrar={form.editar && !form.codigo ? async () => {
              const a = form.editar!;
              await repo.borrarPropio(usuario.uid, a.id);
              aviso('Alimento borrado');
              alListo('borrado', a);
            } : undefined}
            alGuardar={async (e, via) => {
              try {
                if (form.codigo && form.editar) {
                  // Cargador o admin corrigiendo un producto compartido
                  const a = await productos.corregir(form.codigo, e, via);
                  aviso(e.codigo && CODIGO_VALIDO.test(e.codigo) && !CODIGO_VALIDO.test(form.codigo) ? `${a.nombre} ahora tiene código de barras ${e.codigo}` : `${a.nombre} quedó corregido y verificado`);
                  alListo('corregido', a);
                } else if (!form.editar?.propio && (form.codigo || e.codigo || !form.privado)) {
                  // Producto nuevo de la base compartida (el código es la llave)
                  const r = await productos.crear(e, via);
                  aviso(r.creado ? `${r.alimento.nombre} quedó cargado para todos` : `Ese código ya estaba cargado: ${r.alimento.nombre}`);
                  alListo(r.creado ? 'creado' : 'existia', r.alimento);
                } else {
                  const a = alimentoDeEtiqueta(form.editar?.id ?? 'p-' + nuevoId(), e);
                  await repo.guardarPropio(usuario.uid, a);
                  aviso(form.editar ? `${a.nombre} quedó actualizado` : `${a.nombre} quedó guardado`);
                  alListo(form.editar ? 'propio-editado' : 'propio-nuevo', a);
                }
              } catch (err) { aviso(mensajeError(err)); }
            }} />
        </>
      )}
    </Hoja>
  );
}
