import {
  isLocalHostname,
  PayloadSizeLimitError,
  readResponseJsonSafe,
} from "../install/security.js";
import {
  type RegistryListResponse,
  RegistryListResponseSchema,
  type RegistrySearchOptions,
  type ServerManifest,
  ServerManifestSchema,
} from "../types.js";

export const DEFAULT_REGISTRY_BASE_URL = "https://registry.modelcontextprotocol.io";
export const DEFAULT_TIMEOUT_MS = 10000;

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryError";
  }
}

export class RegistryConnectionError extends RegistryError {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "RegistryConnectionError";
  }
}

export class RegistryNotFoundError extends RegistryError {
  constructor(public readonly serverName: string) {
    super(`Server '${serverName}' not found in registry.`);
    this.name = "RegistryNotFoundError";
  }
}

export class InvalidRegistryDataError extends RegistryError {
  constructor(message: string, public readonly validationErrors?: unknown) {
    super(message);
    this.name = "InvalidRegistryDataError";
  }
}

export interface ClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

function assertSafeRegistryBaseUrl(baseUrl: string): URL {
  const parsed = new URL(baseUrl);
  if (parsed.protocol === "https:") return parsed;
  if (parsed.protocol === "http:" && isLocalHostname(parsed.hostname)) return parsed;
  throw new RegistryConnectionError(
    `Refusing non-HTTPS registry base URL "${parsed.origin}". Use https:// or localhost.`
  );
}

/**
 * Fetches servers from the official MCP registry with validation and timeout.
 */
export async function fetchServers(
  options: RegistrySearchOptions = {},
  clientOptions: ClientOptions = {}
): Promise<RegistryListResponse> {
  const baseUrl = clientOptions.baseUrl || process.env.MCP_REGISTRY_BASE_URL || DEFAULT_REGISTRY_BASE_URL;
  assertSafeRegistryBaseUrl(baseUrl);
  const timeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = clientOptions.fetchFn || globalThis.fetch;

  const url = new URL("/v0/servers", baseUrl);
  // Default to version=latest as recommended by registry specs
  url.searchParams.set("version", options.version || "latest");

  if (options.search) {
    url.searchParams.set("search", options.search);
  }
  if (options.cursor) {
    url.searchParams.set("cursor", options.cursor);
  }
  if (options.limit !== undefined) {
    url.searchParams.set("limit", options.limit.toString());
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url.toString(), {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "upakara/0.1.0",
      },
    });

    if (!res.ok) {
      if (res.status === 404) {
        return { servers: [] };
      }
      throw new RegistryConnectionError(
        `Failed to fetch servers from registry: HTTP ${res.status} ${res.statusText}`
      );
    }

    const rawData = await readResponseJsonSafe(res);
    const parsed = RegistryListResponseSchema.safeParse(rawData);

    if (!parsed.success) {
      throw new InvalidRegistryDataError(
        "Registry response failed schema validation",
        parsed.error.issues
      );
    }

    return parsed.data;
  } catch (err: unknown) {
    if (err instanceof RegistryError) {
      throw err;
    }
    if (err instanceof PayloadSizeLimitError) {
      throw new InvalidRegistryDataError(err.message);
    }
    if (err instanceof SyntaxError) {
      throw new InvalidRegistryDataError(`Registry returned invalid JSON: ${err.message}`);
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new RegistryConnectionError(`Request to registry timed out after ${timeoutMs}ms`, err);
    }
    throw new RegistryConnectionError(
      `Network error communicating with MCP registry: ${err instanceof Error ? err.message : String(err)}`,
      err
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches single server manifest details from the registry.
 */
export async function fetchServerDetails(
  serverName: string,
  version: string = "latest",
  clientOptions: ClientOptions = {}
): Promise<ServerManifest> {
  const baseUrl = clientOptions.baseUrl || process.env.MCP_REGISTRY_BASE_URL || DEFAULT_REGISTRY_BASE_URL;
  assertSafeRegistryBaseUrl(baseUrl);
  const timeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = clientOptions.fetchFn || globalThis.fetch;

  const encodedName = encodeURIComponent(serverName);
  const encodedVersion = encodeURIComponent(version);
  const url = new URL(`/v0/servers/${encodedName}/versions/${encodedVersion}`, baseUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url.toString(), {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "upakara/0.1.0",
      },
    });

    if (res.status === 404) {
      throw new RegistryNotFoundError(serverName);
    }

    if (!res.ok) {
      throw new RegistryConnectionError(
        `Failed to fetch server details: HTTP ${res.status} ${res.statusText}`
      );
    }

    const rawData = await readResponseJsonSafe(res);
    // Some endpoints wrap the manifest in { "server": { ... } } or return { ...manifest }
    const manifestCandidate =
      typeof rawData === "object" && rawData !== null && "server" in rawData
        ? (rawData as { server: unknown }).server
        : rawData;

    const parsed = ServerManifestSchema.safeParse(manifestCandidate);
    if (!parsed.success) {
      throw new InvalidRegistryDataError(
        `Server manifest for '${serverName}' failed schema validation`,
        parsed.error.issues
      );
    }

    return parsed.data;
  } catch (err: unknown) {
    if (err instanceof RegistryError) {
      throw err;
    }
    if (err instanceof PayloadSizeLimitError) {
      throw new InvalidRegistryDataError(err.message);
    }
    if (err instanceof SyntaxError) {
      throw new InvalidRegistryDataError(`Server manifest returned invalid JSON: ${err.message}`);
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new RegistryConnectionError(`Request to registry timed out after ${timeoutMs}ms`, err);
    }
    throw new RegistryConnectionError(
      `Network error communicating with MCP registry: ${err instanceof Error ? err.message : String(err)}`,
      err
    );
  } finally {
    clearTimeout(timer);
  }
}
