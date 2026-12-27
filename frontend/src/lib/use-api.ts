import { useEffect, useState } from "react";

/**
 * Loads data for a key and keeps the last answer while a newer one loads.
 * A null key means there is nothing to load yet.
 */
export function useApi<T>(key: string | null, load: () => Promise<T>) {
  const [result, setResult] = useState<{ key: string; data: T } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let active = true;
    load().then((data) => {
      if (!active) return;
      setResult({ key, data });
      setFailedKey(null);
    }).catch(() => { if (active) setFailedKey(key); });
    return () => { active = false; };
    // The key names everything the loader depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  const current = key !== null && result?.key === key;
  return {
    data: result?.data ?? null,
    /** The shown data belongs to another key, or nothing has arrived. */
    loading: key !== null && !current && failedKey !== key,
    failed: key !== null && failedKey === key && !current,
    retry() { setFailedKey(null); setAttempt((value) => value + 1); },
  };
}
