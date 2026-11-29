export const Path = {
  HEALTHCHECK: '/health',
} as const;

export type Path = (typeof Path)[keyof typeof Path];
