import { useEffect } from "react";

const HOME_FONT_LINKS: readonly string[] = [
  "https://fonts.googleapis.com/css2?family=Dela+Gothic+One&text=skyrathankyou%20seupthreop%2Cwgfildnh.%2B%2F104-bcv2&display=swap",
  "https://fonts.googleapis.com/css2?family=Reggae+One&text=%E3%82%B9%E3%82%AB%E3%82%A4%E3%83%A9&display=swap",
  "https://fonts.googleapis.com/css2?family=Yatra+One&text=%E0%A4%B8%E0%A5%8D%E0%A4%95%E0%A4%BE%E0%A4%AF%E0%A4%B0%E0%A4%BE&display=swap",
  "https://fonts.googleapis.com/css2?family=Rakkas&text=%D8%B3%D9%83%D8%A7%D9%8A%D8%B1%D8%A7&display=swap",
  "https://fonts.googleapis.com/css2?family=Black+Han+Sans&text=%EC%8A%A4%EC%B9%B4%EC%9D%B4%EB%9D%BC&display=swap",
  "https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&text=%E4%B8%9D%E5%87%AF%E6%8B%89&display=swap",
  "https://fonts.googleapis.com/css2?family=Rubik+Mono+One&text=%D1%81%D0%BA%D0%B0%D0%B9%D1%80%D0%B0&display=swap",
  "https://fonts.googleapis.com/css2?family=Comfortaa:wght@700&text=%CF%83%CE%BA%CE%AC%CE%B9%CF%81%CE%B1&display=swap",
  "https://fonts.googleapis.com/css2?family=Chonburi&text=%E0%B8%AA%E0%B8%81%E0%B8%B2%E0%B8%A2%E0%B8%A3%E0%B8%B2&display=swap",
  "https://fonts.googleapis.com/css2?family=Galada&text=%E0%A6%B8%E0%A7%8D%E0%A6%95%E0%A6%BE%E0%A6%87%E0%A6%B0%E0%A6%BE&display=swap"
];

const DATA_ATTR = "data-skyra-home-font";

// Load /home display & multilingual fonts only on /home, subsetted to the exact glyphs used.
export function useHomeFonts(): void {
  useEffect(() => {
    if (document.querySelector(`link[${DATA_ATTR}]`)) return;
    const links: HTMLLinkElement[] = [];
    for (const href of HOME_FONT_LINKS) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.setAttribute(DATA_ATTR, "1");
      document.head.appendChild(link);
      links.push(link);
    }
    return () => {
      for (const link of links) {
        link.remove();
      }
    };
  }, []);
}
