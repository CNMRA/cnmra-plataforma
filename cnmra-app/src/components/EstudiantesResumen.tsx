"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAnioLectivo, ANIO_LECTIVO_ACTIVO } from "@/lib/anio-lectivo";

type Alerta = {
  id: string;
  mensaje: string;
  severidad: string | null;
  estudiantes: { nombre_completo: string } | null;
};

type Datos = {
  estudiantesActivos: number;
  inscripcionesPendientes: number;
  presentesHoy: number;
  alertas: Alerta[];
  matriculados: number;
  fichasCompletas: number;
  confirmadas: number;
};

export default function EstudiantesResumen({ conVolver }: { conVolver: boolean }) {
  const supabase = createClient();
  const { anio } = useAnioLectivo();
  const [datos, setDatos] = useState<Datos | null>(null);

  useEffect(() => {
    let vigente = true;
    async function cargar() {
      setDatos(null);
      if (anio === ANIO_LECTIVO_ACTIVO) {
        // Año en curso (2026): datos en vivo del colegio
        const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" });
        const [activos, pendientes, alertasRes, presentes] = await Promise.all([
          supabase.from("estudiantes").select("*", { count: "exact", head: true }).eq("estado", "activo"),
          supabase.from("inscripciones").select("*", { count: "exact", head: true }).eq("estado", "pendiente").eq("anio_lectivo", anio),
          supabase
            .from("alertas")
            .select("id, mensaje, severidad, creado_en, estudiantes(nombre_completo)")
            .order("creado_en", { ascending: false })
            .limit(6),
          supabase.from("asistencias").select("*", { count: "exact", head: true }).eq("fecha", hoy).eq("estado", "presente"),
        ]);
        if (!vigente) return;
        setDatos({
          estudiantesActivos: activos.count ?? 0,
          inscripcionesPendientes: pendientes.count ?? 0,
          presentesHoy: presentes.count ?? 0,
          alertas: (alertasRes.data as unknown as Alerta[] | null) ?? [],
          matriculados: 0,
          fichasCompletas: 0,
          confirmadas: 0,
        });
      } else {
        // Año de matriculación (2027): solo datos de ese año
        const [matric, pendientes, fichas, confirm] = await Promise.all([
          supabase.from("inscripciones").select("*", { count: "exact", head: true }).eq("anio_lectivo", anio).eq("estado", "aprobada"),
          supabase.from("inscripciones").select("*", { count: "exact", head: true }).eq("anio_lectivo", anio).eq("estado", "pendiente"),
          supabase.from("fichas_matriculacion").select("*", { count: "exact", head: true }).eq("anio_lectivo", anio).not("completado_en", "is", null),
          supabase.from("fichas_matriculacion").select("*", { count: "exact", head: true }).eq("anio_lectivo", anio).not("confirmacion_final_en", "is", null),
        ]);
        if (!vigente) return;
        setDatos({
          estudiantesActivos: 0,
          inscripcionesPendientes: pendientes.count ?? 0,
          presentesHoy: 0,
          alertas: [],
          matriculados: matric.count ?? 0,
          fichasCompletas: fichas.count ?? 0,
          confirmadas: confirm.count ?? 0,
        });
      }
    }
    cargar();
    return () => {
      vigente = false;
    };
  }, [supabase, anio]);

  const esActivo = anio === ANIO_LECTIVO_ACTIVO;

  return (
    <div className="flex flex-col gap-6">
      <div>
        {conVolver && (
          <Link href="/institucion" className="text-xs text-navy font-medium">
            ← Panel
          </Link>
        )}
        <h1 className={`font-display text-2xl ${conVolver ? "mt-1" : ""}`}>
          {conVolver ? "Estudiantes" : "Panel institucional"}
        </h1>
        <p className="text-sm text-text-soft mt-1" suppressHydrationWarning>
          {new Date().toLocaleDateString("es-PY", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "America/Asuncion",
          })}{" "}
          · Ciclo lectivo {anio}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Link href="/institucion/inscripcion" className="bg-card border border-border rounded-xl p-4 text-center text-sm font-semibold text-navy hover:border-teal">
          Inscripción
        </Link>
        <Link href="/institucion/cursos" className="bg-card border border-border rounded-xl p-4 text-center text-sm font-semibold text-navy hover:border-teal">
          Cursos
        </Link>
        <Link href="/institucion/avisos" className="bg-card border border-border rounded-xl p-4 text-center text-sm font-semibold text-navy hover:border-teal">
          Avisos
        </Link>
      </div>

      {esActivo ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat label="Estudiantes activos" value={datos?.estudiantesActivos} />
          <Stat label="Inscripciones pendientes" value={datos?.inscripcionesPendientes} color="text-warning" />
          <Stat label="Presentes hoy" value={datos?.presentesHoy} color="text-success" />
          <Stat label="Alertas recientes" value={datos ? datos.alertas.length : undefined} color="text-danger" />
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat label={`Matriculados ${anio}`} value={datos?.matriculados} />
          <Stat label="Inscripciones pendientes" value={datos?.inscripcionesPendientes} color="text-warning" />
          <Stat label="Fichas completas" value={datos?.fichasCompletas} color="text-success" />
          <Stat label="Carta firmada (confirmación final)" value={datos?.confirmadas} color="text-navy" />
        </div>
      )}

      {esActivo ? (
        <div className="bg-card border border-border rounded-xl p-5">
          <h3 className="font-display text-lg mb-3">Últimas alertas</h3>
          {!datos ? (
            <p className="text-sm text-text-soft">Cargando…</p>
          ) : datos.alertas.length === 0 ? (
            <p className="text-sm text-text-soft">Todavía no hay alertas cargadas.</p>
          ) : (
            <div className="flex flex-col">
              {datos.alertas.map((a) => (
                <div key={a.id} className="flex items-center gap-3 py-2.5 border-b border-border last:border-none">
                  <span
                    className={`w-2 h-2 rounded-full flex-none ${
                      a.severidad === "alta" ? "bg-danger" : a.severidad === "media" ? "bg-warning" : "bg-gold"
                    }`}
                  />
                  <div className="flex-1">
                    <div className="text-[13.5px] font-medium">{a.estudiantes?.nombre_completo ?? "—"}</div>
                    <div className="text-xs text-text-soft">{a.mensaje}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[#EAF0FF] border border-[#C9D8FF] rounded-lg p-3.5 text-[13px] text-navy leading-relaxed max-w-xl">
          Estás viendo solo los datos de <strong>{anio}</strong>. Las alertas y la asistencia del día se habilitan con el
          pase de año oficial. Los datos de 2026 se ven cambiando el selector a 2026.
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value?: number; color?: string }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-xs text-text-soft">{label}</div>
      <div className={`font-display text-[28px] font-bold mt-1.5 ${color ?? ""}`}>{value === undefined ? "…" : value}</div>
    </div>
  );
}
