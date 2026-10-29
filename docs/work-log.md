## [2026-10-29 13:27] [nxd] [main] Plan user-level domain allow/deny filtering

**Objective & Rationale**: Design CLI tools (`allow-domain`, `deny-domain`) allowing users to whitelist or block domains per account/user with dynamic Pi-hole group provisioning. (<50w)

**Implementation Plan Summary**:
- Implement `allow-domain` and `deny-domain` CLI scripts using Pi-hole REST API (`http://127.0.0.1:8080/api`) pattern established in `pihole-client.sh`.
- Automatically provision dedicated user/account groups in Pi-hole if absent and bind profile ECS client IPs.
- Use `gravity.db` sqlite3 queries strictly for fast read validation.

**Walkthrough Summary**:
- Formulated architecture approach matching existing Pi-hole API authentication and ECS routing model.
- Documented feature plan and pending TODOs.

**Current Status / TODOs**:
- [ ] Implement `allow-domain` and `deny-domain` scripts under `dns/scripts/users/`
- [ ] Add dynamic Pi-hole group creation helper in `dns/scripts/lib/`
- [ ] Update `dns/manifest` and `dns/links` for deployment
- [ ] Add future domains (`api`, `frontend`) when implemented

**Blockers**: None
