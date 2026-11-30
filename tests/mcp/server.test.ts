import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  handleMcpMessage,
  MCP_PROTOCOL_VERSION,
  startMcpStdioServer,
  UPAKARA_VERSION,
} from "../../src/mcp/server.js";

describe("Upakara embedded MCP server", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-mcp-server-test-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("handles initialize, ping, notifications, and tools/list", async () => {
    const initRaw = await handleMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
    );
    const initRes = JSON.parse(initRaw!);
    expect(initRes.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(initRes.result.serverInfo).toEqual({
      name: "upakara",
      version: UPAKARA_VERSION,
    });

    const notif = await handleMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })
    );
    expect(notif).toBeNull();

    const pingRes = JSON.parse(
      (await handleMcpMessage(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" })))!
    );
    expect(pingRes.result).toEqual({});

    const listRes = JSON.parse(
      (await handleMcpMessage(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" })))!
    );
    const toolNames = listRes.result.tools.map((t: { name: string }) => t.name);
    expect(toolNames).toEqual([
      "upakara_scan",
      "upakara_search",
      "upakara_info",
      "upakara_doctor",
      "upakara_audit",
    ]);
  });

  it("executes upakara_scan, upakara_search, upakara_info, and upakara_doctor via tools/call", async () => {
    await fs.writeFile(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.11.0" } }),
      "utf-8"
    );

    const mockFetch = async (url: string) => {
      if (url.includes("/v0/servers/")) {
        return new Response(
          JSON.stringify({
            server: {
              name: "io.github.contextflo/postgres-mcp",
              version: "0.1.4",
              description: "Read-only Postgres",
              packages: [
                {
                  registryType: "npm",
                  identifier: "@contextflo/postgres-mcp",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/v0/servers")) {
        return new Response(
          JSON.stringify({
            servers: [
              {
                server: {
                  name: "io.github.contextflo/postgres-mcp",
                  version: "0.1.4",
                  description: "Read-only Postgres",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ total_count: 0, items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const configPath = path.join(tmpDir, "mcp_config.json");
    const cachePath = path.join(tmpDir, "cache.json");
    const ctx = {
      workspaceDir: tmpDir,
      configPath,
      cachePath,
      fetchFn: mockFetch as unknown as typeof fetch,
      commandExistsFn: async () => true,
    };

    const scanRes = JSON.parse(
      (await handleMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name: "upakara_scan", arguments: { workspaceDir: tmpDir } },
        }),
        ctx
      ))!
    );
    const scanPayload = JSON.parse(scanRes.result.content[0].text);
    expect(
      scanPayload.signals.some((s: { identifier: string }) => s.identifier === "io.github.contextflo/postgres-mcp")
    ).toBe(true);

    const searchRes = JSON.parse(
      (await handleMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: { name: "upakara_search", arguments: { query: "postgres", type: "all" } },
        }),
        ctx
      ))!
    );
    const searchPayload = JSON.parse(searchRes.result.content[0].text);
    expect(searchPayload.mcpServers).toHaveLength(1);

    const infoRes = JSON.parse(
      (await handleMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: { name: "upakara_info", arguments: { name: "skill:database-architect" } },
        }),
        ctx
      ))!
    );
    const infoPayload = JSON.parse(infoRes.result.content[0].text);
    expect(infoPayload.type).toBe("skill");
    expect(infoPayload.manifest.name).toBe("database-architect");
    expect(infoPayload.securityFindings).toEqual([]);

    const doctorRes = JSON.parse(
      (await handleMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: { name: "upakara_doctor", arguments: { agent: "agy" } },
        }),
        ctx
      ))!
    );
    const doctorPayload = JSON.parse(doctorRes.result.content[0].text);
    expect(doctorPayload.agent).toBe("agy");
    expect(doctorPayload.summary.error).toBe(0);

    const auditRes = JSON.parse(
      (await handleMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 14,
          method: "tools/call",
          params: {
            name: "upakara_audit",
            arguments: { agent: "agy", target: "skill:database-architect", offline: true },
          },
        }),
        ctx
      ))!
    );
    const auditPayload = JSON.parse(auditRes.result.content[0].text);
    expect(auditPayload.agent).toBe("agy");
    expect(auditPayload.summary.critical).toBe(0);
    expect(auditPayload.summary.high).toBe(0);
  });

  it("returns JSON-RPC error codes for invalid JSON, invalid request, and unknown method", async () => {
    const parseErr = JSON.parse((await handleMcpMessage("{bad"))!);
    expect(parseErr.error.code).toBe(-32700);

    const invalidReq = JSON.parse((await handleMcpMessage(JSON.stringify({ id: 1 })))!);
    expect(invalidReq.error.code).toBe(-32600);

    const unknownMethod = JSON.parse(
      (await handleMcpMessage(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "nope/test" })))!
    );
    expect(unknownMethod.error.code).toBe(-32601);
  });

  it("streams newline-delimited JSON-RPC frames over stdio streams", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on("data", (d) => chunks.push(d.toString("utf-8")));

    const serverPromise = startMcpStdioServer({}, input, output);
    input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) + "\n");
    input.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    input.end();

    await serverPromise;

    const lines = chunks.join("").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
  });
});
