"use client";

import { useEffect, useRef } from "react";

/** True when focus is in a field, where single-letter hotkeys must not fire. */
function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable ||
    target.getAttribute("role") === "textbox"
  );
}

export type Hotkey = {
  /** Single key, e.g. `"k"` or `"/"`. */
  key: string;
  mod?: boolean;
  shift?: boolean;
  handler: (event: KeyboardEvent) => void;
  /** Allow firing while a field has focus (only sensible with `mod`). */
  allowInInput?: boolean;
};

export function useHotkeys(hotkeys: Hotkey[]) {
  const ref = useRef(hotkeys);
  ref.current = hotkeys;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target);

      for (const hotkey of ref.current) {
        if (event.key.toLowerCase() !== hotkey.key.toLowerCase()) continue;
        if (Boolean(hotkey.mod) !== (event.metaKey || event.ctrlKey)) continue;
        if (hotkey.shift !== undefined && hotkey.shift !== event.shiftKey) continue;
        if (typing && !hotkey.allowInInput) continue;

        event.preventDefault();
        hotkey.handler(event);
        return;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}

/**
 * Two-key "go to" sequences (`g` then `d`). The leader expires after a short
 * window so a stray `g` never swallows the next keystroke.
 */
export function useSequenceHotkeys(leader: string, map: Record<string, () => void>, timeout = 1200) {
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    let armed = false;
    let timer: number | undefined;

    const disarm = () => {
      armed = false;
      window.clearTimeout(timer);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();

      if (armed) {
        const handler = mapRef.current[key];
        disarm();
        if (handler) {
          event.preventDefault();
          handler();
        }
        return;
      }

      if (key === leader.toLowerCase()) {
        armed = true;
        timer = window.setTimeout(disarm, timeout);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      disarm();
    };
  }, [leader, timeout]);
}
