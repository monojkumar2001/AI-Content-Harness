import { z } from 'zod';

export const qualityReportSchema = z.object({
  passed: z.boolean(),
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      detail: z.string(),
    }),
  ),
  durationSec: z.number().nonnegative().optional(),
  resolution: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
});

export type QualityReport = z.infer<typeof qualityReportSchema>;

export function validateQualityReport(raw: unknown): QualityReport {
  return qualityReportSchema.parse(raw);
}
