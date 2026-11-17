import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  fetchServerDetails,
  fetchServers,
  InvalidRegistryDataError,
  RegistryConnectionError,
  RegistryNotFoundError,
} from "../../../src/core/sources/registry.js";

const FIXTURES_DIR = path.resolve(__dirname, "../../fixtures");

describe("registry source client", () => {
  it("fetches servers and parses response with Zod schema", async () => {
    const rawFixture = await fs.readFile(
      path.join(FIXTURES_DIR, "registry/search-postgres.json"),
      "utf-8"
    );
    const mockJson = JSON.parse(rawFixture);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockJson,
    });

    const res = await fetchServers(
      { search: "postgres", limit: 10 },
      { fetchFn: mockFetch as unknown as typeof fetch }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = mockFetch.mock.calls[0][0] as string;
    expect(calledUrl).toContain("/v0/servers");
    expect(calledUrl).toContain("search=postgres");
    expect(calledUrl).toContain("version=latest");
    expect(calledUrl).toContain("limit=10");

    expect(res.servers).toHaveLength(1);
    expect(res.servers[0].server.name).toBe("io.github.contextflo/postgres-mcp");
    expect(res.metadata?.count).toBe(30);
  });

  it("returns empty servers array on HTTP 404 for search", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
    });

    const res = await fetchServers(
      { search: "non-existent" },
      { fetchFn: mockFetch as unknown as typeof fetch }
    );

    expect(res.servers).toEqual([]);
  });

  it("throws RegistryConnectionError on HTTP 500 error", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    });

    await expect(
      fetchServers({}, { fetchFn: mockFetch as unknown as typeof fetch })
    ).rejects.toThrow(RegistryConnectionError);
  });

  it("throws InvalidRegistryDataError when API returns invalid JSON structure", async () => {
    const rawInvalid = await fs.readFile(
      path.join(FIXTURES_DIR, "manifests/invalid-server.json"),
      "utf-8"
    );
    const mockJson = JSON.parse(rawInvalid);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockJson,
    });

    await expect(
      fetchServers({}, { fetchFn: mockFetch as unknown as typeof fetch })
    ).rejects.toThrow(InvalidRegistryDataError);
  });

  it("throws RegistryConnectionError when fetch aborts or times out", async () => {
    const abortError = new Error("The operation was aborted");
    abortError.name = "AbortError";

    const mockFetch = vi.fn().mockRejectedValue(abortError);

    await expect(
      fetchServers({}, { fetchFn: mockFetch as unknown as typeof fetch, timeoutMs: 100 })
    ).rejects.toThrow(RegistryConnectionError);
  });

  it("fetches single server details successfully", async () => {
    const rawFixture = await fs.readFile(
      path.join(FIXTURES_DIR, "registry/server-details.json"),
      "utf-8"
    );
    const mockJson = JSON.parse(rawFixture);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockJson,
    });

    const manifest = await fetchServerDetails(
      "io.github.contextflo/postgres-mcp",
      "latest",
      { fetchFn: mockFetch as unknown as typeof fetch }
    );

    expect(manifest.name).toBe("io.github.contextflo/postgres-mcp");
    expect(manifest.version).toBe("0.1.4");
    expect(manifest.packages?.[0].registryType).toBe("npm");
  });

  it("throws RegistryNotFoundError on 404 when fetching server details", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
    });

    await expect(
      fetchServerDetails("unknown-server", "latest", {
        fetchFn: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(RegistryNotFoundError);
  });
});
