'use client';

// Columna abierta o contraída (24 dic 2026). Lo que elige la persona manda en cualquier ancho y se recuerda en este navegador. Sin
// elección: abierta desde 1280 px y contraída por debajo (portátiles con escala del 125-150 %).
import { useCallback, useLayoutEffect, useState } from 'react';

const KEY = 'sidebar';
const WIDE = '(min-width: 1280px)';
export type SidebarChoice = 'collapsed' | 'expanded' | null;

/** El antiguo 'open' se guardaba sin que nadie lo hubiera elegido para pantallas estrechas: cuenta como sin elección. */
export const readChoice = (stored: string | null): SidebarChoice => (stored === 'collapsed' || stored === 'expanded' ? stored : null);
export const isCollapsed = (choice: SidebarChoice, wide: boolean): boolean => (choice ? choice === 'collapsed' : !wide);

/** Misma decisión antes de pintar, para que la columna no salte al cargar (el ancho lo pone app/globals.css). */
export const SIDEBAR_SCRIPT = `(function(){var s=null;try{s=localStorage.getItem('${KEY}')}catch(e){}if(s==='collapsed'||(s!=='expanded'&&!matchMedia('${WIDE}').matches))document.documentElement.dataset.sidebar='collapsed'})();`;

export function useSidebar(): { collapsed: boolean; toggle: () => void } {
  const [choice, setChoice] = useState<SidebarChoice>(null);
  const [wide, setWide] = useState(true);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    try {
      setChoice(readChoice(localStorage.getItem(KEY)));
    } catch {
      /* sin almacenamiento: manda el ancho */
    }
    const mq = matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    on();
    setReady(true);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // La marca del script se quita cuando las clases ya dicen lo mismo: así no se anima nada al cargar.
  useLayoutEffect(() => {
    if (ready) delete document.documentElement.dataset.sidebar;
  }, [ready]);

  const collapsed = isCollapsed(choice, wide);
  const toggle = useCallback(() => {
    const next = collapsed ? 'expanded' : 'collapsed';
    setChoice(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* sin almacenamiento: vale hasta recargar */
    }
  }, [collapsed]);
  return { collapsed, toggle };
}
