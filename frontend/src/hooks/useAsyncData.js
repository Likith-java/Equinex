import { useEffect, useState } from "react";

// Runs an async loader and (optionally) refreshes it every `refreshMs`.
// const { data, loading } = useAsyncData(() => getStocks(), [], 15000);
export default function useAsyncData(loader, deps = [], refreshMs = 0) {
  // Guard: always treat deps as an array so spread never throws if the caller
  // mistakenly passes null / undefined.
  const safeDeps = Array.isArray(deps) ? deps : [];
  const requestKey = JSON.stringify(safeDeps);
  const [state, setState] = useState({ key: null, data: null, loading: true, error: null });

  useEffect(() => {
    let active = true;

    const load = () =>
      loader()
        .then((data) => active && setState({ key: requestKey, data, loading: false, error: null }))
        .catch((error) => active && setState({ key: requestKey, data: null, loading: false, error }));

    load();
    const timer = refreshMs ? setInterval(load, refreshMs) : null;

    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...safeDeps, requestKey]);

  return state.key === requestKey ? state : { data: null, loading: true, error: null };
}
