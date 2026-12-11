"use client";

import { useEffect, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";

type Seccion = { id: string; nombre: string };
type Curso = { id: string; grado: string; turno: string; ciclo: string; enfasis: string | null; secciones: Seccion[] };
type InscripcionFila = {
  id: string;
  estado: string;
  creado_en: string;
  estudiante_id: string;
  curso_solicitado_id: string | null;
  anio_lectivo: number | null;
  estudiantes: {
    nombre_completo: string;
    cedula: string | null;
    fecha_nacimiento: string | null;
    verificar: boolean | null;
    familia_id: string | null;
    familias: { tutor_nombre: string | null; tutor_cedula: string | null; tutor_telefono: string | null } | null;
  } | null;
  cursos: { id: string; grado: string; turno: string } | null;
};

type FormEdicion = {
  nombre: string;
  cedula: string;
  fecha: string;
  verificado: boolean;
  tutorNombre: string;
  tutorTelefono: string;
  tutorCedula: string;
};

// Nombres siempre en MAYÚSCULA, sin espacios de más
const mayus = (t: string) => t.replace(/\s+/g, " ").trim().toLocaleUpperCase("es");
const soloDigitos = (t: string) => t.replace(/\D/g, "");
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const ANIO_ACTUAL = new Date().getFullYear();
const ANIOS_LECTIVOS = [ANIO_ACTUAL - 1, ANIO_ACTUAL, ANIO_ACTUAL + 1, ANIO_ACTUAL + 2, ANIO_ACTUAL + 3];

export default function InscripcionInstitucional() {
  const supabase = createClient();
  const [cursos, setCursos] = useState<Curso[]>([]);
  const [pendientes, setPendientes] = useState<InscripcionFila[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const [tutorCedula, setTutorCedula] = useState("");
  const [tutorNombre, setTutorNombre] = useState("");
  const [tutorParentesco, setTutorParentesco] = useState("");
  const [tutorTelefono, setTutorTelefono] = useState("");
  const [tutorEmail, setTutorEmail] = useState("");
  const [tutorDireccion, setTutorDireccion] = useState("");
  const [estudianteNombre, setEstudianteNombre] = useState("");
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [cursoId, setCursoId] = useState("");
  const [anioLectivo, setAnioLectivo] = useState(String(ANIO_ACTUAL));

  const [seccionSeleccionada, setSeccionSeleccionada] = useState<Record<string, string>>({});
  const [nuevaSeccionNombre, setNuevaSeccionNombre] = useState<Record<string, string>>({});
  const [mostrarNuevaSeccion, setMostrarNuevaSeccion] = useState<Record<string, boolean>>({});
  const [procesando, setProcesando] = useState<string | null>(null);

  const [anioPanel, setAnioPanel] = useState("2027");
  const [busqueda, setBusqueda] = useState("");
  const [avisoCierre, setAvisoCierre] = useState<{ cerrado: boolean; texto: string } | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [formEdicion, setFormEdicion] = useState<FormEdicion | null>(null);
  const [mensajeEdicion, setMensajeEdicion] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const { data: cursosData } = await supabase
      .from("cursos")
      .select("id, grado, turno, ciclo, enfasis, secciones(id, nombre)")
      .order("orden");
    setCursos((cursosData as unknown as Curso[]) ?? []);

    const columnas =
      "id, estado, creado_en, estudiante_id, curso_solicitado_id, anio_lectivo, estudiantes(nombre_completo, cedula, fecha_nacimiento, verificar, familia_id, familias(tutor_nombre, tutor_cedula, tutor_telefono)), cursos(id, grado, turno)";
    const { data: filasData } = await supabase
      .from("inscripciones")
      .select(columnas)
      .eq("anio_lectivo", Number(anioPanel))
      .order("creado_en", { ascending: false })
      .limit(1000);
    const filas = ((filasData as unknown as InscripcionFila[]) ?? []).slice();
    filas.sort((a, b) => {
      const pa = a.estado === "pendiente" ? 0 : 1;
      const pb = b.estado === "pendiente" ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return (a.estudiantes?.nombre_completo ?? "").localeCompare(b.estudiantes?.nombre_completo ?? "", "es");
    });
    setPendientes(filas);

    // Aviso de cierre/reapertura de inscripciones para las familias
    const { data: cfg } = await supabase
      .from("configuracion_inscripcion")
      .select("cierra_en, reabre_en")
      .eq("id", 1)
      .maybeSingle();
    if (cfg?.cierra_en && cfg?.reabre_en) {
      const ahora = Date.now();
      const cierra = new Date(cfg.cierra_en as string);
      const reabre = new Date(cfg.reabre_en as string);
      const fmt = (d: Date) =>
        d.toLocaleString("es-PY", { timeZone: "America/Asuncion", dateStyle: "long", timeStyle: "short" });
      if (ahora < cierra.getTime()) {
        setAvisoCierre({
          cerrado: false,
          texto: `Las familias podrán inscribir hasta el ${fmt(cierra)}. Se reabre el ${fmt(reabre)}.`,
        });
      } else if (ahora < reabre.getTime()) {
        setAvisoCierre({
          cerrado: true,
          texto: `Inscripciones de familias CERRADAS hasta el ${fmt(reabre)}. El colegio sí puede seguir cargando.`,
        });
      } else {
        setAvisoCierre(null);
      }
    } else {
      setAvisoCierre(null);
    }
  }, [supabase, anioPanel]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos desde Supabase
    cargar();
  }, [cargar]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setMensaje(null);

    // 1) Buscar si ya existe una familia con esa cédula de tutor (para vincular hermanos)
    const { data: familiaExistente } = await supabase
      .from("familias")
      .select("id")
      .eq("tutor_cedula", tutorCedula)
      .maybeSingle();

    let familiaId = familiaExistente?.id as string | undefined;

    if (!familiaId) {
      const { data: nuevaFamilia, error: errorFamilia } = await supabase
        .from("familias")
        .insert({
          tutor_nombre: mayus(tutorNombre),
          tutor_cedula: tutorCedula,
          tutor_parentesco: mayus(tutorParentesco),
          tutor_telefono: tutorTelefono,
          tutor_email: tutorEmail,
          tutor_direccion: mayus(tutorDireccion),
        })
        .select("id")
        .single();

      if (errorFamilia || !nuevaFamilia) {
        setMensaje("No se pudo crear la familia: " + errorFamilia?.message);
        setGuardando(false);
        return;
      }
      familiaId = nuevaFamilia.id;
    }

    const { data: estudiante, error: errorEstudiante } = await supabase
      .from("estudiantes")
      .insert({
        familia_id: familiaId,
        nombre_completo: mayus(estudianteNombre),
        fecha_nacimiento: fechaNacimiento || null,
      })
      .select("id")
      .single();

    if (errorEstudiante || !estudiante) {
      setMensaje("No se pudo crear el estudiante: " + errorEstudiante?.message);
      setGuardando(false);
      return;
    }

    const { error: errorInscripcion } = await supabase.from("inscripciones").insert({
      estudiante_id: estudiante.id,
      curso_solicitado_id: cursoId || null,
      anio_lectivo: Number(anioLectivo),
      estado: "pendiente",
    });

    if (errorInscripcion) {
      setMensaje("No se pudo registrar la inscripción: " + errorInscripcion.message);
      setGuardando(false);
      return;
    }

    setMensaje(
      familiaExistente
        ? "Inscripción cargada y vinculada a la familia ya existente."
        : "Inscripción cargada con una familia nueva."
    );
    setEstudianteNombre("");
    setFechaNacimiento("");
    setCursoId("");
    setAnioLectivo(String(ANIO_ACTUAL));
    setGuardando(false);
    cargar();
  }

  function abrirEdicion(p: InscripcionFila) {
    setMensajeEdicion(null);
    setEditandoId(p.id);
    setFormEdicion({
      nombre: p.estudiantes?.nombre_completo ?? "",
      cedula: p.estudiantes?.cedula ?? "",
      fecha: p.estudiantes?.fecha_nacimiento ?? "",
      verificado: false,
      tutorNombre: p.estudiantes?.familias?.tutor_nombre ?? "",
      tutorTelefono: p.estudiantes?.familias?.tutor_telefono ?? "",
      tutorCedula: p.estudiantes?.familias?.tutor_cedula ?? "",
    });
  }

  async function guardarEdicion(p: InscripcionFila) {
    if (!formEdicion) return;
    const nombre = mayus(formEdicion.nombre);
    if (!nombre) {
      setMensajeEdicion("El nombre del estudiante no puede quedar vacío.");
      return;
    }
    setProcesando(p.id);
    setMensajeEdicion(null);

    const cambios: Record<string, unknown> = {
      nombre_completo: nombre,
      cedula: soloDigitos(formEdicion.cedula) || null,
      fecha_nacimiento: formEdicion.fecha || null,
    };
    if (formEdicion.verificado) cambios.verificar = false;

    const { error: errorEst } = await supabase.from("estudiantes").update(cambios).eq("id", p.estudiante_id);
    if (errorEst) {
      setMensajeEdicion("NO se pudo guardar al estudiante: " + errorEst.message);
      setProcesando(null);
      return;
    }

    const familiaId = p.estudiantes?.familia_id;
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
        setProcesando(null);
        cargar();
        return;
      }
    }

    setProcesando(null);
    setEditandoId(null);
    setFormEdicion(null);
    cargar();
  }

  async function matricular(fila: InscripcionFila) {
    const seccionId = seccionSeleccionada[fila.id];
    if (!seccionId) return;
    setProcesando(fila.id);
    // La sección se guarda SOLO en la inscripción de este año (no en el estudiante),
    // para que los alumnos de un año no aparezcan mezclados en las listas de otro.
    await supabase
      .from("inscripciones")
      .update({ estado: "aprobada", seccion_asignada_id: seccionId })
      .eq("id", fila.id);
    setProcesando(null);
    cargar();
  }

  async function rechazar(inscripcionId: string) {
    setProcesando(inscripcionId);
    await supabase.from("inscripciones").update({ estado: "rechazada" }).eq("id", inscripcionId);
    setProcesando(null);
    cargar();
  }

  // Elimina una inscripción rechazada o pendiente incompleta.
  // - Si el estudiante NO tiene otros datos (otras inscripciones, asistencias, notas),
  //   se borra el registro completo para que la familia pueda volver a inscribirlo
  //   sin que la cédula figure como "ya usada".
  // - Si SÍ tiene otros datos (por ejemplo, ya cursó en otro año), se borra
  //   únicamente esta inscripción y el estudiante se conserva con todo su historial.
  async function eliminarInscripcionRechazada(fila: InscripcionFila) {
    const nombre = fila.estudiantes?.nombre_completo ?? "este estudiante";
    setProcesando(fila.id);

    const [otras, asist, notas] = await Promise.all([
      supabase
        .from("inscripciones")
        .select("id", { count: "exact", head: true })
        .eq("estudiante_id", fila.estudiante_id)
        .neq("id", fila.id),
      supabase.from("asistencias").select("id", { count: "exact", head: true }).eq("estudiante_id", fila.estudiante_id),
      supabase.from("calificaciones").select("id", { count: "exact", head: true }).eq("estudiante_id", fila.estudiante_id),
    ]);
    const tieneOtrosDatos = (otras.count ?? 0) > 0 || (asist.count ?? 0) > 0 || (notas.count ?? 0) > 0;

    if (tieneOtrosDatos) {
      const confirmadoSolo = window.confirm(
        `${nombre} tiene otros datos en la plataforma (otro año, asistencias o notas).\n\n¿Eliminar SOLO esta inscripción? El estudiante y su historial se conservan.`
      );
      if (!confirmadoSolo) {
        setProcesando(null);
        return;
      }
      await supabase.from("inscripciones").delete().eq("id", fila.id);
    } else {
      const confirmado = window.confirm(
        `¿Eliminar definitivamente a ${nombre}?\n\nNo tiene otros datos, así que se borra el registro completo para que la familia pueda volver a inscribirlo si corresponde.`
      );
      if (!confirmado) {
        setProcesando(null);
        return;
      }
      await supabase.from("estudiantes").delete().eq("id", fila.estudiante_id);
    }
    setProcesando(null);
    cargar();
  }

  async function crearSeccion(fila: InscripcionFila, cursoDestinoId: string) {
    const nombre = (nuevaSeccionNombre[fila.id] ?? "").trim();
    if (!nombre) return;
    setProcesando(fila.id);
    const { data, error } = await supabase
      .from("secciones")
      .insert({ curso_id: cursoDestinoId, nombre })
      .select("id, nombre")
      .single();
    if (!error && data) {
      await cargar();
      setSeccionSeleccionada((prev) => ({ ...prev, [fila.id]: data.id }));
      setNuevaSeccionNombre((prev) => ({ ...prev, [fila.id]: "" }));
      setMostrarNuevaSeccion((prev) => ({ ...prev, [fila.id]: false }));
    }
    setProcesando(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl">Inscripción</h1>
        <p className="text-sm text-text-soft mt-1">
          Si la cédula del tutor ya existe, el estudiante se vincula automáticamente
          a esa familia (para hermanos).
        </p>
      </div>

      {avisoCierre && (
        <div
          className={`text-sm rounded-lg px-3 py-2 border ${
            avisoCierre.cerrado
              ? "bg-[#FBEAE8] text-danger border-danger"
              : "bg-[#FBEFE6] text-warning border-warning"
          }`}
        >
          {avisoCierre.texto}
        </div>
      )}

      <form onSubmit={guardar} className="bg-card border border-border rounded-xl p-5 grid md:grid-cols-2 gap-4">
        <Campo label="Cédula del tutor" value={tutorCedula} onChange={setTutorCedula} required />
        <Campo label="Nombre completo del tutor" value={tutorNombre} onChange={setTutorNombre} required mayuscula />
        <Campo label="Parentesco" value={tutorParentesco} onChange={setTutorParentesco} mayuscula />
        <Campo label="Teléfono" value={tutorTelefono} onChange={setTutorTelefono} />
        <Campo label="Correo electrónico" value={tutorEmail} onChange={setTutorEmail} type="email" />
        <Campo label="Dirección" value={tutorDireccion} onChange={setTutorDireccion} mayuscula />

        <div className="md:col-span-2 border-t border-border pt-4 mt-1 text-[12.5px] font-semibold text-text-soft">
          DATOS DEL ESTUDIANTE
        </div>
        <Campo label="Nombre completo del estudiante" value={estudianteNombre} onChange={setEstudianteNombre} required mayuscula />
        <Campo label="Fecha de nacimiento" value={fechaNacimiento} onChange={setFechaNacimiento} type="date" />

        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          Año lectivo
          <select
            required
            value={anioLectivo}
            onChange={(e) => setAnioLectivo(e.target.value)}
            className="h-11 w-full rounded-lg border border-border px-3 text-sm bg-card"
          >
            {ANIOS_LECTIVOS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-[13px] font-medium md:col-span-2">
          Curso al que postula
          <select
            value={cursoId}
            onChange={(e) => setCursoId(e.target.value)}
            className="h-11 w-full rounded-lg border border-border px-3 text-sm bg-card"
          >
            <option value="">Seleccionar curso…</option>
            {cursos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.grado} {c.enfasis ? `— ${c.enfasis}` : ""} — Turno {c.turno}
              </option>
            ))}
          </select>
        </label>

        {mensaje && <div className="md:col-span-2 text-sm text-text-soft bg-bg rounded-lg px-3 py-2">{mensaje}</div>}

        <button
          type="submit"
          disabled={guardando}
          className="md:col-span-2 h-11 rounded-lg bg-navy text-white font-semibold text-sm disabled:opacity-60"
        >
          {guardando ? "Guardando…" : "Registrar inscripción"}
        </button>
      </form>

      <div className="bg-card border border-border rounded-xl p-5">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-1">
          <h3 className="font-display text-lg">Inscripciones {anioPanel}</h3>
          <label className="flex flex-col gap-1 text-[12px] font-medium">
            Año lectivo del panel
            <select
              value={anioPanel}
              onChange={(e) => setAnioPanel(e.target.value)}
              className="h-9 rounded-lg border border-border px-3 text-sm bg-card"
            >
              {ANIOS_LECTIVOS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-xs text-text-soft mb-3">
          {pendientes.length} inscripciones · {pendientes.filter((x) => x.estado === "pendiente").length} pendientes.
          Las pendientes necesitan que les asignes una sección para quedar matriculadas y aparecer en
          Calificaciones y Seguimiento. Los que dicen <b className="text-warning">(verificar)</b> tienen datos que
          conviene confirmar con la familia.
        </p>
        <input
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar por nombre o cédula…"
          className="h-10 w-full rounded-lg border border-border px-3 text-sm bg-card mb-3"
        />
        <div className="flex flex-col">
          {pendientes
            .filter((p) => {
              const q = sinTildes(busqueda.trim());
              if (!q) return true;
              return (
                sinTildes(p.estudiantes?.nombre_completo ?? "").includes(q) ||
                (/^[\d.\s-]+$/.test(q) && (p.estudiantes?.cedula ?? "").includes(q.replace(/\D/g, "")))
              );
            })
            .map((p) => {
            const curso = p.cursos ? cursos.find((c) => c.id === p.cursos!.id) : undefined;
            const ocupado = procesando === p.id;
            return (
              <div key={p.id} className="flex flex-col gap-2.5 py-3 border-b border-border last:border-none">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {p.estudiantes?.nombre_completo ?? "—"}
                    {p.estudiantes?.verificar && <b className="text-warning"> (verificar)</b>}
                    {" — "}
                    {p.cursos ? `${p.cursos.grado} (${p.cursos.turno})` : "sin curso"}
                    {p.estudiantes?.cedula ? ` · C.I. ${p.estudiantes.cedula}` : ""}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded-full ${
                      p.estado === "aprobada"
                        ? "bg-[#E7F3EB] text-success"
                        : p.estado === "rechazada"
                        ? "bg-[#FBEAE8] text-danger"
                        : "bg-[#FBEFE6] text-warning"
                    }`}
                  >
                    {p.estado}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-text-soft">
                  <span>
                    Padre/madre/tutor: {p.estudiantes?.familias?.tutor_nombre ?? "—"}
                    {p.estudiantes?.familias?.tutor_telefono ? ` · Tel. ${p.estudiantes.familias.tutor_telefono}` : " · sin teléfono"}
                  </span>
                  {editandoId !== p.id && (
                    <button
                      type="button"
                      onClick={() => abrirEdicion(p)}
                      className="h-8 rounded-lg border border-border text-navy font-semibold text-xs px-3"
                    >
                      ✏️ Editar datos
                    </button>
                  )}
                </div>

                {editandoId === p.id && formEdicion && (
                  <div className="bg-bg rounded-lg p-3 grid md:grid-cols-2 gap-3">
                    <Campo label="Apellidos y nombres del estudiante" value={formEdicion.nombre} onChange={(v) => setFormEdicion({ ...formEdicion, nombre: v })} required mayuscula />
                    <Campo label="Cédula del estudiante (solo números)" value={formEdicion.cedula} onChange={(v) => setFormEdicion({ ...formEdicion, cedula: v })} />
                    <Campo label="Fecha de nacimiento" type="date" value={formEdicion.fecha} onChange={(v) => setFormEdicion({ ...formEdicion, fecha: v })} />
                    <Campo label="Nombre del padre/madre/tutor" value={formEdicion.tutorNombre} onChange={(v) => setFormEdicion({ ...formEdicion, tutorNombre: v })} mayuscula />
                    <Campo label="Teléfono del padre/madre/tutor" value={formEdicion.tutorTelefono} onChange={(v) => setFormEdicion({ ...formEdicion, tutorTelefono: v })} />
                    <Campo label="Cédula del padre/madre/tutor (solo números)" value={formEdicion.tutorCedula} onChange={(v) => setFormEdicion({ ...formEdicion, tutorCedula: v })} />
                    {p.estudiantes?.verificar && (
                      <label className="md:col-span-2 flex items-center gap-2 text-[13px] font-medium">
                        <input
                          type="checkbox"
                          checked={formEdicion.verificado}
                          onChange={(e) => setFormEdicion({ ...formEdicion, verificado: e.target.checked })}
                        />
                        Ya verifiqué estos datos (quitar la marca verificar)
                      </label>
                    )}
                    {mensajeEdicion && (
                      <div className="md:col-span-2 text-sm text-danger font-semibold">{mensajeEdicion}</div>
                    )}
                    <div className="md:col-span-2 flex gap-2">
                      <button
                        type="button"
                        disabled={procesando === p.id}
                        onClick={() => guardarEdicion(p)}
                        className="h-10 rounded-lg bg-navy text-white font-semibold text-sm px-4 disabled:opacity-50"
                      >
                        {procesando === p.id ? "Guardando…" : "Guardar cambios"}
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

                {p.estado === "rechazada" && (
                  <div className="bg-bg rounded-lg p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-text-soft">
                      Si fue un error, o la familia quiere volver a intentar la inscripción, eliminá este registro.
                    </p>
                    <button
                      type="button"
                      disabled={procesando === p.id}
                      onClick={() => eliminarInscripcionRechazada(p)}
                      className="h-9 rounded-lg border border-border text-danger font-semibold text-xs px-4 w-full sm:w-auto disabled:opacity-50 shrink-0"
                    >
                      🗑️ Eliminar estudiante e inscripción
                    </button>
                  </div>
                )}

                {p.estado === "pendiente" && (
                  <div className="bg-bg rounded-lg p-3 flex flex-col gap-2.5">
                    {!curso ? (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-text-soft">
                          No tiene un curso solicitado válido — pedile a la familia que
                          vuelva a inscribirse eligiendo un curso, y mientras tanto eliminá
                          este registro incompleto.
                        </p>
                        <button
                          type="button"
                          disabled={procesando === p.id}
                          onClick={() => eliminarInscripcionRechazada(p)}
                          className="h-9 rounded-lg border border-border text-danger font-semibold text-xs px-4 w-full sm:w-auto disabled:opacity-50 shrink-0"
                        >
                          🗑️ Eliminar estudiante e inscripción
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                          <label className="flex flex-col gap-1.5 text-[12.5px] font-medium flex-1">
                            Sección
                            <select
                              value={seccionSeleccionada[p.id] ?? ""}
                              onChange={(e) =>
                                setSeccionSeleccionada((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              className="h-10 w-full rounded-lg border border-border px-3 text-sm bg-card"
                            >
                              <option value="">
                                {curso.secciones.length === 0 ? "Sin secciones todavía…" : "Seleccionar sección…"}
                              </option>
                              {curso.secciones.map((s) => (
                                <option key={s.id} value={s.id}>
                                  Sección {s.nombre}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            disabled={ocupado || !seccionSeleccionada[p.id]}
                            onClick={() => matricular(p)}
                            className="h-10 rounded-lg bg-navy text-white font-semibold text-sm px-4 w-full sm:w-auto disabled:opacity-50"
                          >
                            Matricular
                          </button>
                          <button
                            type="button"
                            disabled={ocupado}
                            onClick={() => rechazar(p.id)}
                            className="h-10 rounded-lg border border-border text-danger font-semibold text-sm px-4 w-full sm:w-auto disabled:opacity-50"
                          >
                            Rechazar
                          </button>
                        </div>

                        {mostrarNuevaSeccion[p.id] ? (
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              value={nuevaSeccionNombre[p.id] ?? ""}
                              onChange={(e) =>
                                setNuevaSeccionNombre((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              placeholder="Nombre de la sección (ej. A)"
                              className="h-9 w-full sm:flex-1 rounded-md border border-border px-2.5 text-sm bg-card"
                            />
                            <button
                              type="button"
                              disabled={ocupado}
                              onClick={() => crearSeccion(p, curso.id)}
                              className="h-9 rounded-md bg-navy text-white text-xs font-semibold px-3 disabled:opacity-50"
                            >
                              Crear sección
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setMostrarNuevaSeccion((prev) => ({ ...prev, [p.id]: true }))}
                            className="text-xs text-teal font-medium text-left"
                          >
                            + Crear una sección nueva para este curso
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {pendientes.length === 0 && (
            <p className="text-sm text-text-soft">No hay inscripciones cargadas para {anioPanel}.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Campo({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  mayuscula = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  mayuscula?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-medium">
      {label}
      <input
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange(mayuscula ? e.target.value.toLocaleUpperCase("es") : e.target.value)}
        className={`h-11 w-full rounded-lg border border-border px-3 text-sm bg-card focus:outline-none focus:border-teal${mayuscula ? " uppercase" : ""}`}
      />
    </label>
  );
}
