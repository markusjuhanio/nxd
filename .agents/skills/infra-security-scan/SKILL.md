---
name: infra-security-scan
description: >-
  Perform comprehensive security scan of server infrastructure including DNS, firewall,
  SSH, TLS, systemd services, and configuration files. Detect misconfigurations,
  hardcoded secrets, and security best practice violations.
---

# Infrastructure Security Scan

## Procedure

1. **Discover Infrastructure Components**:
   - Scan project root for infrastructure directories (dns/, api/, frontend/, etc.)
   - Identify configuration files by type:
     - Firewall: ufw/*.rules, iptables*, nftables*
     - SSH: ssh/sshd_config, ssh/ssh_config
     - DNS: dnsdist/*.conf, unbound/*.conf, bind/*.conf
     - Web/TLS: caddy/Caddyfile, nginx/*.conf, apache/*.conf
     - System: systemd/*.service, systemd/*.timer, system/*
     - Secrets: .env, *.env, config.env, secrets/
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
   - Check for protocol 2 only (no legacy SSH-1)
   - Verify X11 forwarding is disabled
   - Check for unused SSH features disabled (AgentForwarding, etc.)

4. **Scan DNS Configuration (dnsdist/unbound)**:
   - Check for rate limiting on queries
   - Verify recursion is restricted to trusted clients
   - Check for DNSSEC validation enabled
   - Look for query logging enabled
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
   - Check for resource limits (MemoryLimit, CPUQuota)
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

8. **Scan File Permissions**:
   - Check config files have restrictive permissions (600/640)
   - Verify private keys are not world-readable
   - Check for executable permissions on scripts that shouldn't be
   - Verify sensitive directories have restricted access

9. **Scan Deployment Scripts**:
   - Check deploy.sh for security issues
   - Verify validation steps exist before applying changes
   - Check for rollback mechanisms
   - Look for hardcoded credentials in scripts
   - Verify shell scripts use safe practices (set -euo pipefail)

10. **Verify Findings**:
   - For each potential finding, re-read the relevant configuration files
   - Check for mitigating factors that weren't initially considered:
     - System-level configurations not in the repo (e.g., /etc/unbound/unbound.conf.d/*)
     - Overriding configurations in systemd service drops
     - Default behaviors of the software that address the concern
     - Related security measures that compensate for the finding
   - Search for related files that might address the issue (e.g., if checking SSH, search for all ssh_config.d/* files)
   - Consult documentation or search the web if uncertain about a finding's validity
   - Remove or downgrade findings that are false positives or already mitigated
   - Adjust severity if the risk is lower than initially assessed
   - Ensure findings are specific and actionable, not speculative
   - **CRITICAL**: For actionable findings, attempt to verify where possible:
     - Test configuration syntax if tools are available (e.g., `sshd -t`, `unbound-checkconf`, `caddy validate`)
     - Check if the finding is actually exploitable in the operational context
     - Verify that proposed remediation would not break functionality
     - Only report findings that represent real security concerns, not theoretical ones

11. **Generate Security Report**:
    - Create markdown file named `security-scan-findings.md` in project root
    - Structure report as:

    ```markdown
    # Infrastructure Security Scan Report

    ## Summary
    - Components scanned: <list of components>
    - Total findings: <number>
    - Critical: <number> | High: <number> | Medium: <number> | Low: <number> | Info: <number>

    ## Critical Findings
    ### <Finding Title>
    - **Component**: <firewall/ssh/dns/tls/system/secrets>
    - **File**: <file path>
    - **Severity**: Critical
    - **Type**: <misconfiguration/hardcoded secret/weak crypto/weak access control>
    - **Description**: <detailed explanation>
    - **Risk**: <what could happen>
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
    - **Description**: <security best practice recommendation>
    - **Suggestion**: <optional improvement>

    ## Positive Security Practices
    - <good security practices observed>
    - <properly hardened components>
    ```

12. **Severity Guidelines**:
    - **Critical**: Remote code execution, world-open critical ports, hardcoded secrets, disabled security controls
    - **High**: Weak authentication, unnecessary exposures, missing critical hardening, weak crypto
    - **Medium**: Suboptimal configurations, missing logging, overly permissive rules
    - **Low**: Minor hardening opportunities, documentation gaps
    - **Info**: Best practice recommendations, optional improvements

13. **Output Confirmation**:
    - Report number of findings by severity
    - Provide path to findings file
    - Highlight most critical issues
    - Ask if user wants remediation suggestions or a separate fix skill

## Notes

- Always read the actual configuration files to understand context before flagging issues
- Use ref_snippet tags to reference specific problematic lines
- Consider the threat model (this appears to be a public DNS server)
- Distinguish between requirements and recommendations
- If no security issues found, still generate a report stating "No critical or high severity issues found"
- Focus on actionable findings with clear remediation steps
- Respect the operational context - some "insecure" settings may be intentional
- ALWAYS verify findings before reporting to avoid false positives
- Check for system-level configs, defaults, and compensating controls
- When suggesting fixes, keep them minimal and simple - avoid over-engineering solutions
