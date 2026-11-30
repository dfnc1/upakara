import { z } from "zod";

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const EnvironmentVariableSchema = z.object({
  name: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "Invalid environment variable name")
    .refine((n) => !FORBIDDEN_OBJECT_KEYS.has(n), "Reserved key name"),
  description: z.string().optional(),
  isRequired: z.boolean().optional().default(false),
  isSecret: z.boolean().optional().default(false),
  format: z.string().optional(),
});

export type EnvironmentVariable = z.infer<typeof EnvironmentVariableSchema>;

export const ArgumentVariableSchema = z.object({
  description: z.string().optional(),
  format: z.string().optional(),
  isRequired: z.boolean().optional(),
  isSecret: z.boolean().optional(),
  default: z.string().optional(),
  value: z.string().optional(),
});

export type ArgumentVariable = z.infer<typeof ArgumentVariableSchema>;

export const ArgumentItemSchema = z.union([
  z.string(),
  z.object({
    type: z.string().optional(),
    value: z.string().optional(),
    valueHint: z.string().optional(),
    description: z.string().optional(),
    isRequired: z.boolean().optional(),
    isSecret: z.boolean().optional(),
    name: z.string().optional(),
    variables: z.record(z.string(), ArgumentVariableSchema).optional(),
  }),
]);

export type ArgumentItem = z.infer<typeof ArgumentItemSchema>;

export const PackageTransportSchema = z.object({
  type: z.string(),
  url: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
});

export type PackageTransport = z.infer<typeof PackageTransportSchema>;

export const PackageSchema = z.object({
  registryType: z.string().optional(),
  registryBaseUrl: z.string().optional(),
  identifier: z.string(),
  version: z.string().optional(),
  transport: PackageTransportSchema.optional(),
  runtimeHint: z.string().optional(),
  packageArguments: z.array(ArgumentItemSchema).optional(),
  runtimeArguments: z.array(ArgumentItemSchema).optional(),
  environmentVariables: z.array(EnvironmentVariableSchema).optional(),
});

export type Package = z.infer<typeof PackageSchema>;

export const RemoteHeaderItemSchema = z.object({
  name: z
    .string()
    .regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/, "Invalid HTTP header name")
    .refine((n) => !FORBIDDEN_OBJECT_KEYS.has(n), "Reserved key name"),
  description: z.string().optional(),
  isRequired: z.boolean().optional(),
  isSecret: z.boolean().optional(),
  value: z.string().optional(),
});

export type RemoteHeaderItem = z.infer<typeof RemoteHeaderItemSchema>;

export const RemoteHeadersSchema = z.union([
  z.record(z.string(), z.string()),
  z.array(RemoteHeaderItemSchema),
]);

export type RemoteHeaders = z.infer<typeof RemoteHeadersSchema>;

export const RemoteSchema = z.object({
  type: z.enum(["streamable-http", "sse"]).or(z.string()),
  url: z.string().url(),
  headers: RemoteHeadersSchema.optional(),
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
  publishedAt: z.string().optional(),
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
