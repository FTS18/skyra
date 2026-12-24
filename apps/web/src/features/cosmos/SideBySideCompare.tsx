import { useEffect, useState } from "react";

export interface SideBySideCompareProps {
  readonly urlA: string;
  readonly urlB: string;
  readonly labelA: string;
  readonly labelB: string;
  readonly altA: string;
  readonly altB: string;
  readonly transformB?: string | undefined;
  readonly fallbackMessage: string;
}

export function SideBySideCompare({
  urlA,
  urlB,
  labelA,
  labelB,
  altA,
  altB,
  transformB,
  fallbackMessage
}: SideBySideCompareProps) {
  const [loadedA, setLoadedA] = useState(false);
  const [loadedB, setLoadedB] = useState(false);
  const [errorA, setErrorA] = useState(false);
  const [errorB, setErrorB] = useState(false);

  useEffect(() => {
    setLoadedA(false);
    setErrorA(false);
  }, [urlA]);

  useEffect(() => {
    setLoadedB(false);
    setErrorB(false);
  }, [urlB]);

  const panels = [
    {
      url: urlA,
      label: labelA,
      alt: altA,
      loaded: loadedA,
      err: errorA,
      onLoad: () => {
        setLoadedA(true);
      },
      onErr: () => {
        setErrorA(true);
      },
      transform: undefined
    },
    {
      url: urlB,
      label: labelB,
      alt: altB,
      loaded: loadedB,
      err: errorB,
      onLoad: () => {
        setLoadedB(true);
      },
      onErr: () => {
        setErrorB(true);
      },
      transform: transformB
    }
  ];

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {panels.map((panel) => (
        <div
          key={`${panel.label}-${panel.url}`}
          className="relative aspect-square w-full overflow-hidden rounded-xl border border-(--skyra-border) bg-(--skyra-media-bg)"
        >
          {!panel.loaded && !panel.err && <div className="skyra-skeleton absolute inset-0" />}
          {panel.err ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-[11px] text-(--skyra-text-muted)">
              {fallbackMessage}
            </div>
          ) : (
            <img
              src={panel.url}
              alt={panel.alt}
              onLoad={panel.onLoad}
              onError={panel.onErr}
              style={panel.transform ? { transform: panel.transform } : undefined}
              className={`h-full w-full object-contain transition-opacity duration-300 ${panel.loaded ? "opacity-100" : "opacity-0"}`}
            />
          )}
          <span className="pointer-events-none absolute top-2 left-2 rounded-md border border-(--skyra-border-strong) bg-(--skyra-bg-canvas)/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-(--skyra-text-primary) shadow-sm backdrop-blur-sm">
            {panel.label}
          </span>
        </div>
      ))}
    </div>
  );
}
