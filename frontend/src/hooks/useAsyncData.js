import { useEffect, useState } from "react";

// Runs an async loader and (optionally) refreshes it every `refreshMs`.
// const { data, loading } = useAsyncData(() => getStocks(), [], 15000);
export default function useAsyncData(loader, deps = [], refreshMs = 0) {
  const [state, setState] = useState({ data: null, loading: true, error: null });

  useEffect(() => {
    let active = true;

    const load = () =>
      loader()
        .then((data) => active && setState({ data, loading: false, error: null }))
        .catch((error) => active && setState((s) => ({ ...s, loading: false, error })));

    load();
    const timer = refreshMs ? setInterval(load, refreshMs) : null;

    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}
