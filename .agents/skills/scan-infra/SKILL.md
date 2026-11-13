---
name: scan-infra
description: >-
  Perform comprehensive scan of the infrastructure and configuration files in the repo
  (firewall, SSH, DNS, web/TLS, systemd services, deploy scripts) and its code. Detect security
  misconfigurations, hardcoded secrets, existing bugs, and security best practice violations.
---

# Scan Infrastructure

## Ground rules (read first)

- Read-only: never change files, never run commands on the server. If a finding needs server output, write the exact command for the owner under Evidence ("Not confirmed").
- Read the KI index and the security module of each domain you scan (`docs/ki/<domain>/README.md`, `docs/ki/<domain>/03-security*.md`) before flagging anything; a setting the KIs describe as intentional is not a finding unless you show a concrete way to abuse it.
- Threat model: `docs/ki/conventions.md` → Threat model (who can reach the system and from where, what protects it, what is open on purpose). If it is still `TODO`, ask the owner for it before scanning; without a threat model, severities are guesses. A service that is not reachable from outside is not judged as if it were.
- Web application domains (API, frontend): scan them as a web application: login and sessions, privilege boundaries between the app user and anything it runs with higher rights, dependencies (audit output from the owner or the lock file), HTTP headers and CORS. A domain marked Planned, or with no code in the repo, gets no findings.
- Skip every step below that has no matching files in the repo, and do not mention skipped steps in the report.
- Never quote a secret value in the report or chat (tokens, passwords, keys, anything under `docs/ki/conventions.md` → Secrets): give file:line and the variable name, value masked.
- The checklists below are prompts, not requirements. Do not report a generic item as a finding just because it is missing; report it only with a concrete risk in this setup. Do not recommend obsolete options (e.g. `Protocol 2` in sshd, `MemoryLimit=`; use `MemoryMax=`).

## Procedure

1. **Discover Infrastructure Components**:
   - Scan project root for infrastructure and code directories (the domains in `docs/ki/README.md`)
   - Identify configuration files by type:
     - Firewall: ufw/*.rules, iptables*, nftables*
     - SSH: ssh/sshd_config, ssh/ssh_config
     - DNS: dnsdist/*.conf, unbound/*.conf, bind/*.conf
     - Web/TLS: caddy/Caddyfile, nginx/*.conf, apache/*.conf
     - System: systemd/*.service, systemd/*.timer, system/*
     - Secrets: .env, *.env, config.env, secrets/
   - Identify code files that may contain bugs:
     - Shell scripts: *.sh, deploy.sh
     - Configuration parsers: *.py, *.js, *.go (for infra tooling)
     - Service implementations: the code of each domain
   - Note which components are present for targeted scanning

2. **Scan Firewall Rules (UFW/iptables)**:
   - Check for overly permissive rules (allow 0.0.0.0/0 or ::/0 without justification)
   - Verify default policy is DROP or REJECT (not ACCEPT)
   - Check for SSH access restrictions (should not be world-open)
   - Look for unnecessary port exposures
   - Verify rate limiting rules exist for critical services
   - Check for logging enabled on dropped packets

3. **Scan SSH Configuration**:
   - Verify root login is disabled (PermitRootLogin no)
   - Check password authentication is disabled (PasswordAuthentication no)
   - Verify key-based authentication is enabled (PubkeyAuthentication yes)
   - Check for non-standard SSH port (not 22, or firewall-restricted)
   - Verify allowed users/groups are restricted
   - Verify X11 forwarding is disabled
   - Check for unused SSH features disabled (AgentForwarding, etc.)

4. **Scan DNS Configuration (if the repo configures a DNS server)**:
   - Check for rate limiting on queries
   - Verify recursion is restricted to trusted clients
   - Check for DNSSEC validation enabled
   - Query logging matches what the KIs and the Threat model say about privacy and retention (logging they say must be off is the finding; logs that are off on purpose are not)
   - Verify cache limits are reasonable
   - Check for response rate limiting (RRL)
   - Verify access control lists (ACLs) are defined
   - Check for monitoring/metrics endpoints are secured

5. **Scan Web/TLS Configuration (Caddy/nginx/Apache)**:
   - Verify TLS 1.2+ minimum (no TLS 1.0/1.1)
   - Check for strong cipher suites
   - Verify HSTS is enabled with appropriate max-age
   - Check for secure headers (X-Frame-Options, X-Content-Type-Options, etc.)
   - Verify automatic HTTPS is enabled (Caddy)
   - Check for certificate validation
   - Look for exposed admin interfaces with weak auth

6. **Scan Systemd Services**:
   - Check for service isolation (PrivateTmp, NoNewPrivileges, etc.)
   - Verify services run as non-root users
   - Check for resource limits (MemoryMax, CPUQuota)
   - Look for exposed service sockets (should be restricted)
   - Verify services don't have unnecessary capabilities
   - Check for file system read-only mounts where appropriate

7. **Scan for Secrets Exposure**:
   - Search for hardcoded passwords, API keys, tokens
   - Check .env files for sensitive data
   - Look for PEM/KEY files in repo
   - Check for database credentials in configs
   - Search for base64-encoded secrets
   - Verify no secrets in git history (using git log -p if available)

8. **Scan for Existing Bugs in Code**:
   - Check shell scripts for common issues:
     - Unquoted variables leading to word splitting
     - A command whose failure goes unnoticed and causes harm (missing `set -e` alone is not a finding when the script handles failures another way, e.g. explicit `|| exit`)
     - Insecure temporary file usage
     - Command injection risks
   - Check configuration parsers for:
     - Null/undefined reference errors
     - Unhandled exceptions
     - Incorrect error handling
     - Resource leaks (file handles, connections)
   - Check service implementations for:
     - Race conditions in concurrent code
     - Memory leaks
     - Missing input validation
     - Incorrect error propagation
   - Focus on existing code, not recent changes (use verify-changes for that)

9. **Scan File Permissions**:
   - Check config files have restrictive permissions (600/640)
   - Verify private keys are not world-readable
   - Check for executable permissions on scripts that shouldn't be
   - Verify sensitive directories have restricted access

10. **Scan Deployment Scripts**:
   - Check deploy.sh for security issues
   - Verify validation steps exist before applying changes
   - Check for rollback mechanisms
   - Look for hardcoded credentials in scripts

11. **Verify Findings**:
   - For each potential finding, re-read the relevant configuration files or code
   - Check for mitigating factors that weren't initially considered:
     - System-level configurations not in the repo (e.g., files under /etc the repo does not manage)
     - Overriding configurations in systemd service drops
     - Default behaviors of the software that address the concern
     - Related security measures that compensate for the finding
     - Error handling or validation elsewhere in the call chain
   - Search for related files that might address the issue (e.g., if checking SSH, search for all ssh_config.d/* files)
   - Consult documentation or search the web if uncertain about a finding's validity
   - Remove or downgrade findings that are false positives or already mitigated
   - Adjust severity if the risk is lower than initially assessed
   - Ensure findings are specific and actionable, not speculative
   - **CRITICAL**: For actionable findings, attempt to verify where possible:
     - Test configuration syntax only against the repo file (e.g. `bash -n <script>`, `nginx -t -c <file>`). The local machine's own config (`sshd -t` without `-f`) says nothing about the server
     - Check if the finding is actually exploitable in the operational context
     - Verify that proposed remediation would not break functionality
     - Only report findings that represent real security concerns or bugs, not theoretical ones

12. **Generate Security Report**:
    - Create markdown file `.agents/reports/security-scan-findings.md` (create the folder if missing; git-ignored; never commit it)
    - Structure report as:

    ```markdown
    # Infrastructure Scan Report

    ## Summary
    - Components scanned: <list of components>
    - Total findings: <number>
    - Critical: <number> | High: <number> | Medium: <number> | Low: <number> | Info: <number>

    ## Critical Findings
    ### <Finding Title>
    - **Component**: <firewall/ssh/dns/tls/system/secrets/code>
    - **File**: <file path>
    - **Severity**: Critical
    - **Type**: <misconfiguration/hardcoded secret/weak crypto/weak access control/bug>
    - **Description**: <detailed explanation>
    - **Risk**: <what could happen>
    - **Evidence**: <Confirmed: file:line or command + output | Not confirmed: what is missing (e.g. server-side config not in repo) and how the owner can check>
    - **Remediation**: <minimal, simple fix steps - keep it concise>
    - **Code Reference**: <ref_snippet>

    ## High Severity Findings
    <same format as above>

    ## Medium Severity Findings
    <same format as above>

    ## Low Severity Findings
    <same format as above>

    ## Informational Notes
    ### <Note Title>
    - **Component**: <component>
    - **File**: <file path>
    - **Description**: <security best practice recommendation or code improvement>
    - **Suggestion**: <optional improvement>

    ## Controls Confirmed
    - <control read this session> — <file:line> (facts only, one line each, no praise; omit the section if empty)
    ```

13. **Severity Guidelines**:
    - **Critical**: Remote code execution, world-open critical ports, hardcoded secrets, disabled security controls, exploitable bugs
    - **High**: Weak authentication, unnecessary exposures, missing critical hardening, weak crypto, serious bugs
    - **Medium**: Suboptimal configurations, missing security logging (not logging the KIs or the Threat model say is off on purpose), overly permissive rules, minor bugs
    - **Low**: Minor hardening opportunities, documentation gaps, code quality issues
    - **Info**: Best practice recommendations, optional improvements

14. **Output Confirmation**:
    - Report number of findings by severity
    - Provide path to findings file
    - Highlight most critical issues
    - Ask if user wants remediation suggestions or a separate fix skill

## Notes

- Always read the actual configuration files to understand context before flagging issues
- Use ref_snippet tags to reference specific problematic lines
- Consider the threat model in Ground rules
- Distinguish between requirements and recommendations
- If no security issues found, still generate a report stating "No critical or high severity issues found". A short report is a valid result: never pad it with generic checklist items to look thorough
- Focus on actionable findings with clear remediation steps
- Respect the operational context - some "insecure" settings may be intentional
- ALWAYS verify findings before reporting to avoid false positives
- Check for system-level configs, defaults, and compensating controls
- When suggesting fixes, keep them minimal and simple - avoid over-engineering solutions
- This skill scans for EXISTING bugs and security issues in infrastructure code and configs
- Use verify-changes to check only NEWLY introduced bugs from recent git changes
