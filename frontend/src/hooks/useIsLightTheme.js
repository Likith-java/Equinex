import { useEffect, useState } from "react";

// Lets canvas charts (which cannot use CSS) follow the light/dark switch.
export default function useIsLightTheme() {
  const read = () => document.documentElement.dataset.theme === "light";
  const [light, setLight] = useState(read);

  useEffect(() => {
    const update = () => setLight(read());
    window.addEventListener("equinex-theme-applied", update);
    return () => window.removeEventListener("equinex-theme-applied", update);
  }, []);

  return light;
}
