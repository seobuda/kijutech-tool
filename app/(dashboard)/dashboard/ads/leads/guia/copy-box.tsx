'use client';

// Texto para copiar (el script de captura o el sufijo de URL final). Solo lectura.
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CopyBox({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="space-y-2">
      <pre className="max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 text-xs">{text}</pre>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          })
        }
      >
        <Copy aria-hidden /> {done ? 'Copiado' : label}
      </Button>
    </div>
  );
}
