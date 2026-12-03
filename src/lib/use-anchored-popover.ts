'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

export type PopoverAlign = 'start' | 'end';

interface UseAnchoredPopoverOptions {
  align?: PopoverAlign;
  onOpen?: () => void;
}

type AnchorStyle = CSSProperties & {
  anchorName?: string;
  positionAnchor?: string;
};

/**
 * Coordinates a native Popover (`popover="auto"`) with CSS Anchor Positioning
 * (`position-area` + `position-try-fallbacks`) and a lightweight JS fallback
 * for browsers that support Popover but not yet CSS Anchor Positioning (e.g. Firefox).
 */
export function useAnchoredPopover({
  align = 'end',
  onOpen,
}: UseAnchoredPopoverOptions = {}) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const panelId = `pulse-popover-${safeId}`;
  const anchorToken = `--pulse-anchor-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onOpenRef = useRef(onOpen);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  const applyFallbackPosition = useCallback(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    if (typeof CSS !== 'undefined' && CSS.supports('position-area', 'block-end')) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const gap = 8;
    const pad = 8;

    const panelW = panelRect.width || 288;
    const panelH = panelRect.height || 240;

    // Prefer below trigger; flip above if overflowing bottom and there is more room above
    let top = triggerRect.bottom + gap;
    if (top + panelH > vh - pad && triggerRect.top - gap - panelH >= pad) {
      top = triggerRect.top - gap - panelH;
    } else if (top + panelH > vh - pad) {
      top = Math.max(pad, vh - pad - panelH);
    }

    let left =
      align === 'end' ? triggerRect.right - panelW : triggerRect.left;
    if (left + panelW > vw - pad) {
      left = Math.max(pad, vw - pad - panelW);
    }
    if (left < pad) {
      left = pad;
    }

    panel.style.position = 'fixed';
    panel.style.inset = 'auto';
    panel.style.margin = '0';
    panel.style.top = `${Math.round(top)}px`;
    panel.style.left = `${Math.round(left)}px`;
  }, [align]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent;
      const isOpen = toggleEvent.newState === 'open';
      setOpen(isOpen);
      if (isOpen) {
        applyFallbackPosition();
        onOpenRef.current?.();
      }
    };

    panel.addEventListener('toggle', handleToggle);
    return () => {
      panel.removeEventListener('toggle', handleToggle);
    };
  }, [applyFallbackPosition]);

  // Keep JS fallback placement aligned on viewport resize/scroll while open
  useEffect(() => {
    if (!open) return;
    if (typeof CSS !== 'undefined' && CSS.supports('position-area', 'block-end')) {
      return;
    }

    const reposition = () => applyFallbackPosition();
    window.addEventListener('resize', reposition, { passive: true });
    window.addEventListener('scroll', reposition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, { capture: true });
    };
  }, [open, applyFallbackPosition]);

  const close = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (typeof panel.hidePopover === 'function') {
      try {
        panel.hidePopover();
      } catch {
        // Ignore if already closed
      }
    } else {
      setOpen(false);
    }
  }, []);

  const triggerStyle: AnchorStyle = { anchorName: anchorToken };
  const panelStyle: AnchorStyle = { positionAnchor: anchorToken };
  const alignClass =
    align === 'start' ? 'pulse-popover--start' : 'pulse-popover--end';

  return {
    panelId,
    open,
    close,
    triggerRef,
    panelRef,
    triggerStyle,
    panelStyle,
    alignClass,
  };
}
