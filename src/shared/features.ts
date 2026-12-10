// Feature flags, set on the server with environment variables (FEATURE_<NAME>=1)
// and sent to the client by GET /api/features. Everything is off by default.
export interface Features {
  faaah: boolean; // "Mode faaah" match setting
}

export const NO_FEATURES: Features = { faaah: false };
