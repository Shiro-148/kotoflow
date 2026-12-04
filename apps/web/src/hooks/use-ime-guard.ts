'use client';

import { useCallback, useRef, useState } from 'react';
import type { CompositionEvent, KeyboardEvent } from 'react';

/**
 * Japanese IME Composition Guard (Spec 05 Section 1.4).
 * Prevents Enter from submitting forms while the user is confirming Kanji candidates.
 */
export function useImeGuard() {
  const isComposingRef = useRef(false);
  const [isComposing, setIsComposing] = useState(false);

  const onCompositionStart = useCallback((_e: CompositionEvent<HTMLElement>) => {
    isComposingRef.current = true;
    setIsComposing(true);
  }, []);

  const onCompositionEnd = useCallback((_e: CompositionEvent<HTMLElement>) => {
    isComposingRef.current = false;
    setIsComposing(false);
  }, []);

  const isEventComposing = useCallback((e: KeyboardEvent<HTMLElement>): boolean => {
    const native = e.nativeEvent as unknown as { isComposing?: boolean; keyCode?: number };
    return Boolean(isComposingRef.current || native?.isComposing || native?.keyCode === 229);
  }, []);

  const guardEnter = useCallback(
    (onSubmit: () => void) => (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        if (isEventComposing(e)) {
          return;
        }
        e.preventDefault();
        onSubmit();
      }
    },
    [isEventComposing],
  );

  return {
    isComposing,
    imeProps: {
      onCompositionStart,
      onCompositionEnd,
    },
    isEventComposing,
    guardEnter,
  };
}
