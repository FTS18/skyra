import { fetchGalleryFeed, type GalleryPlateView } from "../../lib/galleryClient.ts";

const PAGE_SIZE = 48;
const MAX_PAGES = 10;

export interface AllSkyFeedResult {
  readonly available: boolean;
  readonly items: readonly GalleryPlateView[];
  readonly truncated: boolean;
}

// Paginates the existing public gallery feed so the coverage map works without a new Worker route.
export async function fetchAllPublicPlates(): Promise<AllSkyFeedResult> {
  const byId = new Map<string, GalleryPlateView>();
  let available = true;
  let offset = 0;
  let truncated = false;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await fetchGalleryFeed({ limit: PAGE_SIZE, offset, sort: "newest" });
    if (!res.available) {
      available = false;
      break;
    }
    for (const plate of res.items) {
      if (plate.visibility === "public" && !byId.has(plate.id)) {
        byId.set(plate.id, plate);
      }
    }
    if (!res.hasMore || res.items.length < PAGE_SIZE) {
      truncated = false;
      break;
    }
    offset += PAGE_SIZE;
    if (page === MAX_PAGES - 1) truncated = true;
  }

  return { available, items: Array.from(byId.values()), truncated };
}
