// useState that remembers its value in localStorage (the Work page's projects, tasks and check-offs).
import { useState } from 'react';

export function useStore(key, init) {
  const [v, setV] = useState(() => { try { const x = JSON.parse(localStorage.getItem(key)); return x == null ? init : x; } catch { return init; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* ignore */ } }];
}
