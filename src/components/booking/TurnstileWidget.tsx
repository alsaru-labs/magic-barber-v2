'use client';

import { useEffect, useRef } from 'react';
import Script from 'next/script';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'dark' | 'light' | 'auto';
          language?: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

/** Site key pública oficial de pruebas de Cloudflare (solo desarrollo local si no hay env) */
const CLOUDFLARE_DEV_TEST_SITE_KEY = '1x00000000000000000000AA';

interface TurnstileWidgetProps {
  readonly onVerify: (token: string) => void;
  readonly onExpire: () => void;
  readonly resetSignal: number;
}

export function TurnstileWidget({
  onVerify,
  onExpire,
  resetSignal,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onExpireRef.current = onExpire;
  }, [onVerify, onExpire]);

  const siteKey =
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
    (process.env.NODE_ENV !== 'production' ? CLOUDFLARE_DEV_TEST_SITE_KEY : '');

  const mountWidget = () => {
    if (
      !siteKey ||
      !containerRef.current ||
      !window.turnstile ||
      widgetIdRef.current
    ) {
      return;
    }

    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      theme: 'dark',
      language: 'es',
      callback: (token: string) => onVerifyRef.current(token),
      'expired-callback': () => onExpireRef.current(),
      'error-callback': () => onExpireRef.current(),
    });
  };

  useEffect(() => {
    mountWidget();

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignorar si el contenedor ya se desmontó
        }
        widgetIdRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignorar si el script aún no ha inicializado
      }
    }
  }, [resetSignal]);

  if (!siteKey) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
      >
        Configura <code className="font-mono">NEXT_PUBLIC_TURNSTILE_SITE_KEY</code>{' '}
        para habilitar la protección anti-bots de Cloudflare Turnstile.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={mountWidget}
      />
      <div
        id="turnstile-widget-container"
        ref={containerRef}
        className="min-h-[66px] w-full overflow-x-auto"
      />
    </div>
  );
}
