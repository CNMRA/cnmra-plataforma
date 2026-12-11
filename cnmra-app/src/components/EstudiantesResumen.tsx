"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAnioLectivo } from "@/lib/anio-lectivo";

type Alerta = {
  id: string;
  mensaje: string;
  severidad: string | null;
  estudiantes: { nombre_completo: string } | null;
};

type Resumen = {
  estudiantes: number;
  pendientes: number;
  presentes_hoy: number;
  fichas_completas: number;
  confirmadas: number;
};

// Todo se calcula solo, según el año elegido arriba (2026, 2027, 2028...).
// Estudiante "del año": tiene inscripción aprobada ese año o asistencia registrada ese año.
export default function EstudiantesResumen({ conVolver }: { conVolver: boolean }) {
  const supabase = createClient();
  const { anio } = useAnioLectivo();
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [alertas, setAlertas] = useState<Alerta[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    async function cargar() {
      setResumen(null);
      setAlertas(null);
      setError(null);
      const desde = `${anio}-01-01T00:00:00-03:00`;
      const hasta = `${anio + 1}-01-01T00:00:00-03:00`;
      const [res, al] = await Promise.all([
        supabase.rpc("resumen_panel", { p_anio: anio }),
        supabase
          .from("alertas")
          .select("id, mensaje, severidad, creado_en, estudiantes(nombre_completo)")
          .gte("creado_en", desde)
          .lt("creado_en", hasta)
          .order("creado_en", { ascending: false })
          .limit(6),
      ]);
      if (!vigente) return;
      if (res.error) {
        setError("No se pudieron leer los datos: " + res.error.message);
        return;
      }
      setResumen(res.data as Resumen);
      setAlertas((al.data as unknown as Alerta[] | null) ?? []);
    }
    cargar();
    return () => {
      vigente = false;
    };
  }, [supabase, anio]);

  const anioHoy = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" }).slice(0, 4));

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

      {error && <div className="text-sm text-danger font-semibold">{error}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Stat label={`Estudiantes ${anio}`} value={resumen?.estudiantes} />
        <Stat label="Inscripciones pendientes" value={resumen?.pendientes} color="text-warning" />
        {anio === anioHoy && <Stat label="Presentes hoy" value={resumen?.presentes_hoy} color="text-success" />}
        {alertas && alertas.length > 0 && <Stat label="Alertas recientes" value={alertas.length} color="text-danger" />}
        {resumen && resumen.fichas_completas > 0 && (
          <Stat label="Fichas de matriculación completas" value={resumen.fichas_completas} color="text-success" />
        )}
        {resumen && resumen.confirmadas > 0 && (
          <Stat label="Carta de Compromiso firmada" value={resumen.confirmadas} color="text-navy" />
        )}
      </div>

      <div className="bg-card border border-border rounded-xl p-5">
        <h3 className="font-display text-lg mb-3">Últimas alertas</h3>
        {!alertas ? (
          <p className="text-sm text-text-soft">Cargando…</p>
        ) : alertas.length === 0 ? (
          <p className="text-sm text-text-soft">No hay alertas cargadas en {anio}.</p>
        ) : (
          <div className="flex flex-col">
            {alertas.map((a) => (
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
