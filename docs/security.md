# Security Model & Threat Assessment

## 1. Threat Model for Tool Installation

Installing MCP servers and agent skills gives AI agents new executable tools or direct access to external services. Listings in registries and marketplaces are **NOT** safety endorsements.

### Primary Threat Vectors

1. **Malicious or Vulnerable MCP Packages (Supply Chain Risk)**:
   - *Attack*: A malicious actor publishes an MCP server to npm/PyPI or the MCP Registry that contains obfuscated malware or executes unauthorized commands (e.g. reverse shells, data exfiltration).
   - *Impact*: Compromise of the developer's workstation and environment.
2. **Untrusted Registry Manifests & Data Injection**:
   - *Attack*: A compromised registry or man-in-the-middle attacker injects malicious commands, prototype pollution payloads, or unsafe arguments into `server.json`.
   - *Impact*: Injected shell arguments execute when the agent starts the MCP server.
3. **Secret Leakage & Accidental Exposure**:
   - *Attack*: Upakara logs or prints API keys, database connection strings (containing passwords), or auth tokens to stdout, disk logs, or cache files.
   - *Impact*: Credential theft.
4. **Agent Configuration Corruption or Overwrite**:
   - *Attack*: Bugs or race conditions overwrite user configuration files (`~/.gemini/config/mcp_config.json`), deleting existing servers or invalidating JSON syntax.
   - *Impact*: Loss of user tool configurations and agent disruption.

---

## 2. Concrete Security Controls

### 2.1 Explicit Human Confirmation Flow
- **No Silent Installs**: `upakara install` will **never** write to configuration files or run commands without an interactive, explicit prompt (`y/N`).
- **Default Rejection**: The default answer on prompt is always **No** (pressing Enter rejects the action).
- **Dry Run Support**: Full `--dry-run` flag outputs the exact JSON diff and commands without touching the filesystem.

### 2.2 Pre-Install Configuration Backup
- Before writing any modification to an agent configuration file (e.g. `mcp_config.json`), Upakara creates a timestamped copy:
  `mcp_config.json.<YYYYMMDD_HHMMSS>.bak`
- If write fails mid-process, the original configuration remains untouched.

### 2.3 Strict Suspicious Pattern Checks
Before prompting the user to install a tool, Upakara inspects the manifest and flags high-risk indicators:
- **Piped Shell Execution**: Commands containing `curl | sh`, `wget | bash`, `eval`, or base64 decoding.
- **Obfuscated Paths**: References to `/tmp/`, hidden dotfiles, or encoded binaries.
- **Overly Broad System Permissions**: Stdio commands asking for root/sudo or unrestricted filesystem access.
- Any flagged indicator displays a prominent warning: `[WARNING: High-Risk Execution Pattern Detected]`.

### 2.4 Credential & Secret Protection
- **No Plaintext Secret Storage**: Upakara never stores actual secret values (tokens, passwords) in `cache.json` or config files.
- **Environment Variable Referencing**: When a server requires a secret (e.g. `DATABASE_URL` or `API_KEY`), Upakara guides the user to reference an environment variable (e.g. `"${DATABASE_URL}"`), rather than pasting the raw secret.
- **Sanitized Logging**: All output to terminal or cache redacts sensitive values matching token/password patterns.

### 2.5 Input Validation & Resource Limits
- **Strict Zod v4 Schema Parsing**: Every payload from `https://registry.modelcontextprotocol.io` or GitHub is strictly validated. Unknown or malformed properties are stripped.
- **Payload Size Limits**: HTTP responses are capped (maximum 2MB per fetch) to prevent memory exhaustion / denial of service.
- **Path Sanitization**: Names and paths are checked against directory traversal (`../`) before creating skill directories.
