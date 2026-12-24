import type { PlateSolveSolution } from "@skyra/astro-core";
import { ExternalLink } from "lucide-react";

export interface ExternalSurveyLinksProps {
  readonly solution: PlateSolveSolution;
}

interface SurveyLinkItem {
  readonly label: string;
  readonly href: string;
  readonly tip: string;
}

export function ExternalSurveyLinks({ solution }: ExternalSurveyLinksProps) {
  const raDeg = (((solution.centerRaHours * 15) % 360) + 360) % 360;
  const decDeg = solution.centerDecDeg;
  const raStr = raDeg.toFixed(4);
  const decStr = decDeg.toFixed(4);
  const fovStr = Math.max(0.2, solution.fovWidthDeg).toFixed(2);
  const narrowField = solution.fovWidthDeg < 2.2;

  const links: SurveyLinkItem[] = [
    {
      label: "Aladin Lite",
      href: `https://aladin.cds.unistra.fr/AladinLite/?target=${raStr}%20${encodeURIComponent(decDeg >= 0 ? `+${decStr}` : decStr)}&fov=${fovStr}&survey=P%2FDSS2%2Fcolor`,
      tip: "Open solved field center in CDS Aladin Lite"
    },
    {
      label: "Legacy Survey",
      href: `https://www.legacysurvey.org/viewer?ra=${raStr}&dec=${decStr}&layer=ls-dr10`,
      tip: "Inspect sky coordinates in Legacy Survey viewer"
    },
    {
      label: "WWT",
      href: `https://worldwidetelescope.org/webclient/?ra=${solution.centerRaHours.toFixed(5)}&dec=${decStr}&fov=${fovStr}`,
      tip: "Open field coordinates in WorldWideTelescope"
    },
    {
      label: "SIMBAD",
      href: `https://simbad.u-strasbg.fr/simbad/sim-coo?Coord=${raStr}+${encodeURIComponent(decDeg >= 0 ? `+${decStr}` : decStr)}&Radius=${String(Math.min(180, Math.round(solution.fovHeightDeg * 15)))}&Radius.unit=arcmin`,
      tip: "Query SIMBAD astronomical objects around solved center"
    }
  ];

  if (narrowField) {
    links.push(
      {
        label: "SDSS",
        href: `https://skyserver.sdss.org/dr18/VisualTools/navi?ra=${raStr}&dec=${decStr}&scale=0.8`,
        tip: "Inspect narrow field in SDSS SkyServer"
      },
      {
        label: "unWISE",
        href: `https://www.legacysurvey.org/viewer?ra=${raStr}&dec=${decStr}&layer=unwise-neo6`,
        tip: "Inspect infrared field in unWISE NEO6 viewer"
      }
    );
  }

  return (
    <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-2.5">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
        External Survey Links (On Click Only)
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {links.map((item) => (
          <a
            key={item.label}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            data-tip={item.tip}
            className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md bg-(--skyra-bg-canvas)/50 px-2 py-1.5 text-[10.5px] font-medium text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover) hover:text-(--skyra-accent)"
          >
            {item.label}
            <ExternalLink size={10} strokeWidth={1.6} aria-hidden="true" />
          </a>
        ))}
      </div>
    </div>
  );
}
