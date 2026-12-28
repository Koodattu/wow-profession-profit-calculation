import { cleanCounts, createSaved } from "./saved";

export const MAX_OWNED = 1_000_000;

/** Units of materials the visitor already has, by item. */
export const ownedMaterials = createSaved("owned-materials-v1", cleanCounts(MAX_OWNED));
