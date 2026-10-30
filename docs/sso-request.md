# Request draft — Entra ID app registration for admin SSO

Send this to the Identity / Azure AD team when ready to add "Sign in with Microsoft"
to the signage admin page. Fill in the bracketed blanks first.

---

**Subject:** Request: Entra ID app registration for internal digital-signage admin SSO

**To:** [Identity / Azure AD team]

Hi team,

I've built an internal digital-signage web application (runs on our network, used by HR to
manage content on office TVs). I'd like to add **"Sign in with Microsoft" SSO** to its admin
page so users authenticate with their Sysco accounts instead of a shared password. Could you
create an **Entra ID app registration** for it?

**What the app needs:**

- **App type:** Web application, OpenID Connect / OAuth 2.0 **authorization code flow**
- **Supported account types:** Accounts in this organizational directory only (single tenant — Sysco)
- **Redirect URI (reply URL):** `https://[signage-server-hostname]/auth/callback`
  - Note: this must be **HTTPS**. I may need help with an internal **DNS name and/or a certificate**
    for the server (currently reachable at `10.25.182.71:8080` over HTTP on VLAN90). Open to whatever
    you recommend — a cert on the host, or fronting it with a reverse proxy / Azure App Proxy.
- **Delegated permissions (minimal, sign-in only):** `openid`, `profile`, `email` (and `User.Read` if needed)
- **Token claims:** please ensure the ID token includes the user's **email / UPN** — the app uses that to authorize access.
- **Client secret:** please generate one (and let me know its expiry so I can plan rotation).

**Access restriction:**
Access will be limited to a small set of specific users (3 to start). I can enforce that inside the app
via an email allowlist, but if you'd also like to **require assignment** and scope it to a specific
group/users at the Entra level, that's welcome as an extra layer.

**What I'd need back from you (shared securely):**

- Application (client) ID
- Directory (tenant) ID
- Client secret value
- Confirmation of the configured redirect URI
- Any Conditional Access considerations I should know about

It's a low-risk internal tool — basic sign-in only, no access to company data. Happy to hop on a quick
call if that's easier.

Thanks,
[Your name] · [Site 078 — West Texas] · [contact]

---

## Notes (internal — not part of the email)

- The **HTTPS / DNS requirement** is the real prerequisite; surface it to the team early.
- Keep the current password login for the pilot. SSO is a clean phase-2 add-on once they return the
  client ID / secret.
- Planned enforcement in-app: an **email allowlist of 3 users**, optionally mapped one-per-site
  (078 West Texas, 059 Denver, 066 New Mexico) so each user only manages their own site.
- The `/screen` player pages stay public (no SSO); only `/admin` is protected.
