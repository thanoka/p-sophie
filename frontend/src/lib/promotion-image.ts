import type { Campaign } from "./demo";
import { prepareLocalImage } from "./local-image";

const mealsWithPhotos = new Set(["rib-eye", "beef-burger", "salmon-plate", "caesar", "lamb-rack", "ragu", "fries", "vegetables", "tea", "extra-butter"]);

export function promotionImage(campaign: Pick<Campaign, "image" | "menuIds">) {
  if (campaign.image) return campaign.image;
  const dish = campaign.menuIds.find(id => mealsWithPhotos.has(id));
  return `/meals/${dish ?? "rib-eye"}.webp`;
}

export function preparePromotionImage(file: File) {
  return prepareLocalImage(file, [1280, 960, 720, 480], 250_000);
}
