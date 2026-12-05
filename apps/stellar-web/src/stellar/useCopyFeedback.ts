import { useCallback, useEffect, useRef, useState } from 'react';

export function useCopyFeedback(resetMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const copy = useCallback(async (text: string, key = 'default'): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
        timerRef.current = null;
      }, resetMs);
      return true;
    } catch {
      return false;
    }
  }, [resetMs]);

  const isCopied = useCallback((key = 'default') => copiedKey === key, [copiedKey]);

  const clear = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setCopiedKey(null);
  }, []);

  return { copiedKey, isCopied, copy, clear };
}
