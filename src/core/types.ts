import { z } from "zod";

export const EnvironmentVariableSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  isRequired: z.boolean().optional().default(false),
  isSecret: z.boolean().optional().default(false),
  format: z.string().optional(),
});

export type EnvironmentVariable = z.infer<typeof EnvironmentVariableSchema>;

export const PackageTransportSchema = z.object({
  type: z.enum(["stdio", "streamable-http", "sse"]).or(z.string()),
});

export type PackageTransport = z.infer<typeof PackageTransportSchema>;

export const PackageSchema = z.object({
  registryType: z.string(),
  identifier: z.string(),
  version: z.string(),
  transport: PackageTransportSchema.optional(),
  runtimeHint: z.string().optional(),
  packageArguments: z.array(z.string()).optional(),
  environmentVariables: z.array(EnvironmentVariableSchema).optional(),
});

export type Package = z.infer<typeof PackageSchema>;

export const RemoteSchema = z.object({
  type: z.enum(["streamable-http", "sse"]).or(z.string()),
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).optional(),
});

export type Remote = z.infer<typeof RemoteSchema>;

export const RepositorySchema = z.object({
  url: z.string().optional(),
  source: z.string().optional(),
});

export type Repository = z.infer<typeof RepositorySchema>;

export const ServerManifestSchema = z.object({
  $schema: z.string().optional(),
  name: z.string().min(1),
  description: z.string(),
  title: z.string().optional(),
  version: z.string().min(1),
  websiteUrl: z.string().optional(),
  repository: RepositorySchema.optional(),
  packages: z.array(PackageSchema).optional(),
  remotes: z.array(RemoteSchema).optional(),
});

export type ServerManifest = z.infer<typeof ServerManifestSchema>;

export const OfficialMetaSchema = z.object({
  status: z.string().optional(),
  statusChangedAt: z.string().optional(),
  publishedAt: z.string().optional(),
  updatedAt: z.string().optional(),
  isLatest: z.boolean().optional(),
});

export type OfficialMeta = z.infer<typeof OfficialMetaSchema>;

export const RegistryServerEntrySchema = z.object({
  server: ServerManifestSchema,
  _meta: z.record(z.string(), z.unknown()).optional(),
});

export type RegistryServerEntry = z.infer<typeof RegistryServerEntrySchema>;

export const RegistryListResponseSchema = z.object({
  servers: z.array(RegistryServerEntrySchema),
  metadata: z
    .object({
      nextCursor: z.string().optional(),
      count: z.number().optional(),
    })
    .optional(),
});

export type RegistryListResponse = z.infer<typeof RegistryListResponseSchema>;

export const CacheServerEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  manifest: ServerManifestSchema,
  firstSeenAt: z.string(),
  updatedAt: z.string().optional(),
});

export type CacheServerEntry = z.infer<typeof CacheServerEntrySchema>;

export const CacheDataSchema = z.object({
  version: z.number().default(1),
  lastSyncedAt: z.string(),
  servers: z.array(CacheServerEntrySchema),
});

export type CacheData = z.infer<typeof CacheDataSchema>;

export interface RegistrySearchOptions {
  search?: string;
  cursor?: string;
  limit?: number;
  version?: string;
}
