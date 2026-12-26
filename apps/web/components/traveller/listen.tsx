'use client';

import { useEffect, useState } from 'react';
import { T, usePrefs } from '@/lib/prefs';

/** Reads text aloud with the phone's own voice. On messages it only shows for people who asked for it. */
export function Listen({ text, always = false, label }: { text: string; always?: boolean; label?: string }) {
  const { listen } = usePrefs();
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => setCan('speechSynthesis' in window), []);
  useEffect(() => {
    setOn(false);
    return () => window.speechSynthesis?.cancel();
  }, [text]);
  if (!can || (!always && !listen)) return null;

  const toggle = () => {
    window.speechSynthesis.cancel();
    if (on) return setOn(false);
    const say = new SpeechSynthesisUtterance(text);
    say.lang = 'en-NG';
    say.onend = say.onerror = () => setOn(false);
    window.speechSynthesis.speak(say);
    setOn(true);
  };
  return <button type="button" className="tp-link" aria-label={label && !on ? `Listen: ${label}` : undefined} onClick={toggle}><T>{on ? 'Stop' : 'Listen'}</T></button>;
}
