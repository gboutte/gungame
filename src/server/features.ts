import { NO_FEATURES, type Features } from "../shared/features";

const on = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

export const FEATURES: Features = {
  ...NO_FEATURES,
  faaah: on(process.env.FEATURE_FAAAH),
};
