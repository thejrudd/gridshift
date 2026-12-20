import { useEffect, useState } from 'react';

/**
 * Latches true once every source a surface waits on has settled (or
 * `maxWaitMs` passes) and stays true for `resetKey`, so polling or a later
 * refetch never replays the entrance. A new `resetKey` starts a new wait.
 * See the coalesced reveal in docs/Loading Motion.md.
 */
export function useCoalescedReveal(ready, resetKey, maxWaitMs) {
  const [state, setState] = useState({ key: resetKey, revealed: ready });
  if (state.key !== resetKey) setState({ key: resetKey, revealed: ready });
  else if (ready && !state.revealed) setState({ key: resetKey, revealed: true });
  const revealed = state.key === resetKey ? state.revealed : ready;

  useEffect(() => {
    if (revealed) return undefined;
    const timer = window.setTimeout(() => setState({ key: resetKey, revealed: true }), maxWaitMs);
    return () => window.clearTimeout(timer);
  }, [resetKey, revealed, maxWaitMs]);
  return revealed;
}
