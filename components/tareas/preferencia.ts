'use client';

// Tareas · una elección de la persona guardada en su navegador. En el servidor y al hidratar vale `alServidor`; después, lo guardado.
import { useCallback, useSyncExternalStore } from 'react';

const memoria = new Map<string, string>();
const oyentes = new Set<() => void>();
const suscribir = (f: () => void) => {
  oyentes.add(f);
  window.addEventListener('storage', f);
  return () => {
    oyentes.delete(f);
    window.removeEventListener('storage', f);
  };
};
function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave) ?? memoria.get(clave) ?? null;
  } catch {
    return memoria.get(clave) ?? null;
  }
}

export function usePreferencia<S extends string | null>(clave: string, porDefecto: string, alServidor: S): [string | S, (v: string) => void] {
  const valor = useSyncExternalStore<string | S>(suscribir, () => leer(clave) ?? porDefecto, () => alServidor);
  const guardar = useCallback((v: string) => {
    memoria.set(clave, v);
    try {
      localStorage.setItem(clave, v);
    } catch {
      // Sin almacenamiento (modo privado): vale mientras dure la página.
    }
    oyentes.forEach((f) => f());
  }, [clave]);
  return [valor, guardar];
}
