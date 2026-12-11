"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAnioLectivo, ANIO_LECTIVO_ACTIVO } from "@/lib/anio-lectivo";

type Curso = {
  id: string;
  turno: string;
  ciclo: string;
  enfasis: string | null;
  grado: string;
  orden: number;
  secciones: { id: string; nombre: string }[];
};

type MatriculadoFila = {
  id: string;
  estado: string;
  estudiante_id: string;
  curso_solicitado_id: string | null;
  estudiantes: {
    nombre_completo: string;
    cedula: string | null;
    fecha_nacimiento: string | null;
    verificar: boolean | null;
    familia_id: string | null;
    familias: { tutor_nombre: string | null; tutor_cedula: string | null; tutor_telefono: string | null } | null;
  } | null;
  secciones: { nombre: string } | null;
};

type FormEdicion = {
  nombre: string;
  cedula: string;
  fecha: string;
  verificado: boolean;
  tutorNombre: string;
  tutorTelefono: string;
  tutorCedula: string;
  cursoId: string;
};

// Nombres siempre en MAYÚSCULA, sin espacios de más
const mayus = (t: string) => t.replace(/\s+/g, " ").trim().toLocaleUpperCase("es");
const soloDigitos = (t: string) => t.replace(/\D/g, "");
const fechaCorta = (f: string | null | undefined) => {
  if (!f) return "—";
  const [a, m, d] = f.split("-");
  return a && m && d ? `${d}/${m}/${a}` : f;
};

const etiquetaTurno: Record<string, string> = {
  mañana: "Turno mañana",
  tarde: "Turno tarde",
  noche: "Turno noche",
};

export default function CursosPage() {
  const supabase = createClient();
  const { anio } = useAnioLectivo();
  const [cursos, setCursos] = useState<Curso[]>([]);
  const [todos, setTodos] = useState<MatriculadoFila[]>([]);
  const [soloCurso, setSoloCurso] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [formEdicion, setFormEdicion] = useState<FormEdicion | null>(null);
  const [mensajeEdicion, setMensajeEdicion] = useState<string | null>(null);
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const matriculados = todos.filter((m) => m.estado === "aprobada");

  const cargar = useCallback(async () => {
    setCargando(true);
    const { data } = await supabase
      .from("cursos")
      .select("id, turno, ciclo, enfasis, grado, orden, secciones(id, nombre)")
      .order("orden");
    setCursos((data as Curso[] | null) ?? []);

    if (anio !== ANIO_LECTIVO_ACTIVO) {
      const { data: inscripcionesData } = await supabase
        .from("inscripciones")
        .select("id, estado, estudiante_id, curso_solicitado_id, estudiantes(nombre_completo, cedula, fecha_nacimiento, verificar, familia_id, familias(tutor_nombre, tutor_cedula, tutor_telefono)), secciones:seccion_asignada_id(nombre)")
        .eq("anio_lectivo", anio)
        .in("estado", ["aprobada", "pendiente"]);
      setTodos((inscripcionesData as unknown as MatriculadoFila[]) ?? []);
    } else {
      setTodos([]);
    }

    setCargando(false);
  }, [supabase, anio]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos desde Supabase
    cargar();
  }, [cargar]);

  useEffect(() => {
    const alTerminar = () => setSoloCurso(null);
    window.addEventListener("afterprint", alTerminar);
    return () => window.removeEventListener("afterprint", alTerminar);
  }, []);

  function abrirEdicion(m: MatriculadoFila) {
    setMensajeEdicion(null);
    setEditandoId(m.id);
    setFormEdicion({
      nombre: m.estudiantes?.nombre_completo ?? "",
      cedula: m.estudiantes?.cedula ?? "",
      fecha: m.estudiantes?.fecha_nacimiento ?? "",
      verificado: false,
      tutorNombre: m.estudiantes?.familias?.tutor_nombre ?? "",
      tutorTelefono: m.estudiantes?.familias?.tutor_telefono ?? "",
      tutorCedula: m.estudiantes?.familias?.tutor_cedula ?? "",
      cursoId: m.curso_solicitado_id ?? "",
    });
  }

  async function guardarEdicion(m: MatriculadoFila) {
    if (!formEdicion) return;
    const nombre = mayus(formEdicion.nombre);
    if (!nombre) {
      setMensajeEdicion("El nombre del estudiante no puede quedar vacío.");
      return;
    }
    setGuardandoEdicion(true);
    setMensajeEdicion(null);

    // Si cambió el curso, buscamos la sección A del curso nuevo antes de guardar nada
    const cambioCurso = !!formEdicion.cursoId && formEdicion.cursoId !== m.curso_solicitado_id;
    let seccionANueva: string | null = null;
    if (cambioCurso) {
      const cursoNuevo = cursos.find((c) => c.id === formEdicion.cursoId);
      seccionANueva = cursoNuevo?.secciones.find((x) => x.nombre === "A")?.id ?? null;
      if (!seccionANueva) {
        setMensajeEdicion("El curso elegido no tiene sección A. No se guardó nada.");
        setGuardandoEdicion(false);
        return;
      }
    }

    const cambios: Record<string, unknown> = {
      nombre_completo: nombre,
      cedula: soloDigitos(formEdicion.cedula) || null,
      fecha_nacimiento: formEdicion.fecha || null,
    };
    if (formEdicion.verificado) cambios.verificar = false;

    const { error: errorEst } = await supabase.from("estudiantes").update(cambios).eq("id", m.estudiante_id);
    if (errorEst) {
      setMensajeEdicion("NO se pudo guardar al estudiante: " + errorEst.message);
      setGuardandoEdicion(false);
      return;
    }

    const familiaId = m.estudiantes?.familia_id;
    if (familiaId) {
      const { error: errorFam } = await supabase
        .from("familias")
        .update({
          tutor_nombre: mayus(formEdicion.tutorNombre) || null,
          tutor_telefono: formEdicion.tutorTelefono.trim() || null,
          tutor_cedula: soloDigitos(formEdicion.tutorCedula) || null,
        })
        .eq("id", familiaId);
      if (errorFam) {
        setMensajeEdicion("Se guardó el estudiante, pero NO los datos del padre/madre: " + errorFam.message);
        setGuardandoEdicion(false);
        cargar();
        return;
      }
    }

    if (cambioCurso) {
      const { error: errorCurso } = await supabase
        .from("inscripciones")
        .update({ curso_solicitado_id: formEdicion.cursoId, seccion_asignada_id: seccionANueva })
        .eq("id", m.id);
      if (errorCurso) {
        setMensajeEdicion("Se guardaron los datos, pero NO se pudo cambiar el curso: " + errorCurso.message);
        setGuardandoEdicion(false);
        cargar();
        return;
      }
      // Si la familia ya había completado la ficha 2027, también se actualiza el curso en la ficha
      await supabase
        .from("fichas_matriculacion")
        .update({ curso_id: formEdicion.cursoId })
        .eq("estudiante_id", m.estudiante_id)
        .eq("anio_lectivo", anio);
    }

    setGuardandoEdicion(false);
    setEditandoId(null);
    setFormEdicion(null);
    cargar();
  }

  function imprimir(cursoId: string | null) {
    setSoloCurso(cursoId);
    setTimeout(() => window.print(), 150);
  }

  const porTurno: Record<string, Curso[]> = {};
  cursos.forEach((c) => {
    porTurno[c.turno] = porTurno[c.turno] ?? [];
    porTurno[c.turno].push(c);
  });

  const esAnioActivo = anio === ANIO_LECTIVO_ACTIVO;

  const nombreCurso = (c: Curso) =>
    `${c.grado}${c.enfasis ? ` — ${c.enfasis}` : ""} — ${etiquetaTurno[c.turno] ?? c.turno}`;
  const ordenar = (a: MatriculadoFila, b: MatriculadoFila) =>
    (a.estudiantes?.nombre_completo ?? "").localeCompare(b.estudiantes?.nombre_completo ?? "", "es");
  const idsCursos = new Set(cursos.map((c) => c.id));
  const bloquesImpresion = cursos
    .filter((c) => (soloCurso ? c.id === soloCurso : true))
    .map((c) => ({ titulo: nombreCurso(c), filas: todos.filter((m) => m.curso_solicitado_id === c.id).sort(ordenar) }))
    .filter((b) => (soloCurso ? true : b.filas.length > 0));
  const sinCurso = soloCurso
    ? []
    : todos.filter((m) => !m.curso_solicitado_id || !idsCursos.has(m.curso_solicitado_id)).sort(ordenar);
  if (sinCurso.length > 0) bloquesImpresion.push({ titulo: "Sin curso indicado", filas: sinCurso });
  const totalImpresion = bloquesImpresion.reduce((suma, b) => suma + b.filas.length, 0);
  const totalMatriculados = bloquesImpresion.reduce((suma, b) => suma + b.filas.filter((f) => f.estado === "aprobada").length, 0);
  const ahora = new Date().toLocaleString("es-PY", { timeZone: "America/Asuncion", dateStyle: "short", timeStyle: "short" });
  const celdaImp = { border: "1px solid #444", padding: "3px 6px", fontSize: "11px", textAlign: "left" as const };

  return (
    <>
    <div className="flex flex-col gap-6 print:hidden">
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="font-display text-2xl">Cursos</h1>
        <span className="text-xs font-bold text-white bg-navy px-2.5 py-1 rounded-full">Año {anio}</span>
        {!esAnioActivo && (
          <button
            type="button"
            onClick={() => imprimir(null)}
            disabled={cargando || todos.length === 0}
            className="ml-auto h-9 rounded-lg bg-navy text-white font-semibold text-xs px-4 disabled:opacity-50"
          >
            🖨️ Imprimir lista de inscriptos
          </button>
        )}
      </div>

      {esAnioActivo ? (
        <p className="text-sm text-text-soft max-w-xl">
          Elegí un curso para cargar asistencia, registro anecdótico o calificaciones. Tocá el ícono de impresora para bajar la lista del curso.
        </p>
      ) : (
        <div className="bg-[#EAF0FF] border border-[#C9D8FF] rounded-lg p-3.5 text-[13px] text-navy leading-relaxed max-w-xl">
          Estos son los cursos con los estudiantes ya matriculados para <strong>{anio}</strong>. Todavía no se puede
          cargar asistencia ni notas acá — eso se habilita recién con el pase de año oficial.
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        {Object.entries(porTurno).map(([turno, lista]) => {
          const porCiclo: Record<string, Curso[]> = {};
          lista.forEach((c) => {
            const clave = c.enfasis ? `${c.ciclo} — Énfasis en ${c.enfasis}` : c.ciclo;
            porCiclo[clave] = porCiclo[clave] ?? [];
            porCiclo[clave].push(c);
          });

          return (
            <div key={turno} className="bg-card border border-border rounded-xl p-5 flex flex-col gap-4">
              <div className="text-[11px] font-bold tracking-wide text-navy bg-[#E7EAFB] inline-flex w-fit px-2.5 py-1 rounded-full uppercase">
                {etiquetaTurno[turno] ?? turno}
              </div>
              {Object.entries(porCiclo).map(([ciclo, cursosCiclo]) => (
                <div key={ciclo}>
                  <div className="text-[12.5px] font-semibold mb-2">{ciclo}</div>
                  <div className="flex flex-col gap-1.5">
                    {cursosCiclo.map((c) => {
                      if (esAnioActivo) {
                        return (
                          <div
                            key={c.id}
                            className="bg-bg rounded-lg px-3 py-2.5 text-sm flex items-center justify-between gap-2 hover:bg-[#ECEAE1]"
                          >
                            <Link
                              href={`/institucion/cursos/${c.id}`}
                              className="flex-1 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
                            >
                              <span className="font-medium">{c.grado}</span>
                              <span className="text-text-soft text-xs">
                                {c.secciones.length > 0
                                  ? `Secciones ${c.secciones.map((s) => s.nombre).sort().join(" · ")}`
                                  : "Sin secciones"}
                              </span>
                            </Link>
                            <Link
                              href={`/institucion/cursos/${c.id}/imprimir-lista`}
                              title="Imprimir lista del curso"
                              className="flex-none w-8 h-8 flex items-center justify-center rounded-md border border-border text-text-soft hover:text-navy hover:border-navy bg-card"
                            >
                              🖨️
                            </Link>
                          </div>
                        );
                      }

                      const delCurso = matriculados.filter((m) => m.curso_solicitado_id === c.id).sort(ordenar);
                      return (
                        <div key={c.id} className="bg-bg rounded-lg px-3 py-2.5 text-sm flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{c.grado}</span>
                            <span className="flex items-center gap-2">
                              <span className="text-text-soft text-xs">
                                {delCurso.length === 0 ? "Sin matriculados todavía" : `${delCurso.length} matriculado(s)`}
                              </span>
                              <button
                                type="button"
                                title="Imprimir la lista de este curso"
                                onClick={() => imprimir(c.id)}
                                className="flex-none w-8 h-8 flex items-center justify-center rounded-md border border-border text-text-soft hover:text-navy hover:border-navy bg-card"
                              >
                                🖨️
                              </button>
                            </span>
                          </div>
                          {delCurso.length > 0 && (
                            <div className="flex flex-col gap-0.5 pl-0.5">
                              {delCurso.map((m) => (
                                <div key={m.id} className="flex flex-col gap-1.5">
                                  <div className="text-xs text-text-soft flex items-center justify-between gap-2">
                                    <span>
                                      {m.estudiantes?.nombre_completo ?? "—"}
                                      {m.estudiantes?.verificar && <b className="text-warning"> (verificar)</b>}
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0">
                                      <span>{m.secciones?.nombre ? `Sección ${m.secciones.nombre}` : "sin sección"}</span>
                                      {editandoId !== m.id && (
                                        <button
                                          type="button"
                                          title="Editar datos"
                                          onClick={() => abrirEdicion(m)}
                                          className="h-7 rounded-md border border-border text-navy font-semibold text-[11px] px-2 bg-card"
                                        >
                                          ✏️ Editar
                                        </button>
                                      )}
                                      {editandoId !== m.id && (
                                        <a
                                          href={`/institucion/formulario-2027/${m.estudiante_id}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="Imprimir ficha y Carta de Compromiso"
                                          className="h-7 inline-flex items-center rounded-md border border-border text-navy font-semibold text-[11px] px-2 bg-card"
                                        >
                                          🖨️ Ficha y Carta
                                        </a>
                                      )}
                                    </span>
                                  </div>
                                  {editandoId === m.id && formEdicion && (
                                    <div className="bg-card border border-border rounded-lg p-3 grid sm:grid-cols-2 gap-3 my-1">
                                      <label className="sm:col-span-2 flex flex-col gap-1.5 text-[12.5px] font-medium">
                                        Curso y turno (si se equivocó, elegí el correcto)
                                        <select
                                          value={formEdicion.cursoId}
                                          onChange={(e) => setFormEdicion({ ...formEdicion, cursoId: e.target.value })}
                                          className="h-10 w-full rounded-lg border border-border px-3 text-sm bg-card focus:outline-none focus:border-teal"
                                        >
                                          {cursos.map((cc) => (
                                            <option key={cc.id} value={cc.id}>
                                              {nombreCurso(cc)}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                      <Campo label="Apellidos y nombres del estudiante" value={formEdicion.nombre} onChange={(v) => setFormEdicion({ ...formEdicion, nombre: v })} />
                                      <Campo label="Cédula del estudiante (solo números)" value={formEdicion.cedula} onChange={(v) => setFormEdicion({ ...formEdicion, cedula: v })} />
                                      <Campo label="Fecha de nacimiento" type="date" value={formEdicion.fecha} onChange={(v) => setFormEdicion({ ...formEdicion, fecha: v })} />
                                      <Campo label="Nombre y apellido del responsable" value={formEdicion.tutorNombre} onChange={(v) => setFormEdicion({ ...formEdicion, tutorNombre: v })} />
                                      <Campo label="Teléfono del responsable" value={formEdicion.tutorTelefono} onChange={(v) => setFormEdicion({ ...formEdicion, tutorTelefono: v })} />
                                      <Campo label="Cédula del responsable (solo números)" value={formEdicion.tutorCedula} onChange={(v) => setFormEdicion({ ...formEdicion, tutorCedula: v })} />
                                      {m.estudiantes?.verificar && (
                                        <label className="sm:col-span-2 flex items-center gap-2 text-[13px] font-medium">
                                          <input
                                            type="checkbox"
                                            checked={formEdicion.verificado}
                                            onChange={(e) => setFormEdicion({ ...formEdicion, verificado: e.target.checked })}
                                          />
                                          Ya verifiqué estos datos (quitar la marca verificar)
                                        </label>
                                      )}
                                      {mensajeEdicion && (
                                        <div className="sm:col-span-2 text-sm text-danger font-semibold">{mensajeEdicion}</div>
                                      )}
                                      <div className="sm:col-span-2 flex gap-2">
                                        <button
                                          type="button"
                                          disabled={guardandoEdicion}
                                          onClick={() => guardarEdicion(m)}
                                          className="h-10 rounded-lg bg-navy text-white font-semibold text-sm px-4 disabled:opacity-50"
                                        >
                                          {guardandoEdicion ? "Guardando…" : "Guardar cambios"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditandoId(null);
                                            setFormEdicion(null);
                                            setMensajeEdicion(null);
                                          }}
                                          className="h-10 rounded-lg border border-border font-semibold text-sm px-4"
                                        >
                                          Cancelar
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {!cargando && cursos.length === 0 && (
        <div className="bg-card border border-border rounded-xl p-5 text-sm text-text-soft">
          Todavía no hay cursos cargados en la base de datos.
        </div>
      )}
    </div>

    <div className="hidden print:block" style={{ fontFamily: "Arial, sans-serif", color: "#000" }}>
      <div style={{ fontSize: "15px", fontWeight: 700 }}>Colegio Nacional Mariano Roque Alonso</div>
      <div style={{ fontSize: "13px", marginBottom: "2px" }}>
        Lista de inscriptos {anio}
        {soloCurso && bloquesImpresion[0] ? ` — ${bloquesImpresion[0].titulo}` : ""}
      </div>
      <div style={{ fontSize: "10px", marginBottom: "10px", color: "#444" }}>
        Al {ahora} · {totalImpresion} inscripto(s): {totalMatriculados} matriculado(s) y {totalImpresion - totalMatriculados} pendiente(s)
      </div>
      {bloquesImpresion.map((b) => (
        <div key={b.titulo} style={{ marginBottom: "14px", breakInside: "avoid" }}>
          <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "3px" }}>
            {b.titulo} ({b.filas.length})
          </div>
          {b.filas.length === 0 ? (
            <div style={{ fontSize: "11px", color: "#555" }}>Sin inscriptos todavía.</div>
          ) : (
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr>
                  <th style={{ ...celdaImp, width: "28px" }}>N°</th>
                  <th style={celdaImp}>Apellido y nombres</th>
                  <th style={{ ...celdaImp, width: "80px" }}>C.I.</th>
                  <th style={{ ...celdaImp, width: "80px" }}>Fecha de nac.</th>
                  <th style={celdaImp}>Responsable</th>
                  <th style={{ ...celdaImp, width: "90px" }}>Teléfono</th>
                </tr>
              </thead>
              <tbody>
                {b.filas.map((f, i) => (
                  <tr key={f.id}>
                    <td style={celdaImp}>{i + 1}</td>
                    <td style={celdaImp}>
                      {f.estudiantes?.nombre_completo ?? "—"}
                      {f.estudiantes?.verificar ? " (verificar)" : ""}
                      {f.estado !== "aprobada" ? " (pendiente)" : ""}
                    </td>
                    <td style={celdaImp}>{f.estudiantes?.cedula ?? "—"}</td>
                    <td style={celdaImp}>{fechaCorta(f.estudiantes?.fecha_nacimiento)}</td>
                    <td style={celdaImp}>{f.estudiantes?.familias?.tutor_nombre ?? "—"}</td>
                    <td style={celdaImp}>{f.estudiantes?.familias?.tutor_telefono ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </div>
    </>
  );
}
function Campo({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
      {label}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-lg border border-border px-3 text-sm bg-card focus:outline-none focus:border-teal"
      />
    </label>
  );
}
