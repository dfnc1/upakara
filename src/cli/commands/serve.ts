import { type McpServerContext, startMcpStdioServer } from "../../mcp/server.js";

export async function serveCommand(context: McpServerContext = {}): Promise<number> {
  await startMcpStdioServer(context);
  return 0;
}
