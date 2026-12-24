'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { flushSync } from 'react-dom';

type Theme = 'light' | 'dark';

interface ThemeContextData {
  theme: Theme;
  /** Aceita o clique (ou um ponto {x, y}) de onde a animação de troca de tema se espalha. */
  toggleTheme: (origin?: unknown) => void;
  isDark: boolean;
}

const ThemeContext = createContext<ThemeContextData>({} as ThemeContextData);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    loadTheme();
  }, []);

  useEffect(() => {
    // Aplicar classe dark no elemento html
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const loadTheme = () => {
    try {
      if (typeof window !== 'undefined') {
        const savedTheme = localStorage.getItem('theme');
        if (savedTheme === 'dark' || savedTheme === 'light') {
          setTheme(savedTheme);
        } else {
          // Verificar preferência do sistema
          const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          setTheme(prefersDark ? 'dark' : 'light');
        }
      }
    } catch (error) {
      console.error('Erro ao carregar tema:', error);
    }
  };

  /** Ponto de partida da animação: o clique, ou o centro do botão focado (o próprio botão de tema). */
  const animationOrigin = (origin?: unknown) => {
    const o = origin as { clientX?: number; clientY?: number; x?: number; y?: number } | undefined;
    if (typeof o?.clientX === 'number' && typeof o?.clientY === 'number') return { x: o.clientX, y: o.clientY };
    if (typeof o?.x === 'number' && typeof o?.y === 'number') return { x: o.x, y: o.y };
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: window.innerWidth - 80, y: 40 };
  };

  const toggleTheme = (origin?: unknown) => {
    try {
      const newTheme: Theme = theme === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        localStorage.setItem('theme', newTheme);
      }

      const root = document.documentElement;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => { ready: Promise<void> };
      };
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Sem suporte (ou com "reduzir movimento"): só um fade suave das cores.
      if (!doc.startViewTransition || reduceMotion) {
        if (!reduceMotion) {
          root.classList.add('theme-fade');
          window.setTimeout(() => root.classList.remove('theme-fade'), 450);
        }
        setTheme(newTheme);
        return;
      }

      // Círculo que nasce no botão e cobre a tela inteira com o novo tema.
      const { x, y } = animationOrigin(origin);
      const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      const transition = doc.startViewTransition(() => {
        flushSync(() => setTheme(newTheme));
        root.classList.toggle('dark', newTheme === 'dark');
      });
      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`]
            },
            {
              duration: 700,
              easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(() => {});
    } catch (error) {
      console.error('Erro ao salvar tema:', error);
    }
  };

  const isDark = theme === 'dark';

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, isDark }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme deve ser usado dentro de ThemeProvider');
  }
  return context;
};

