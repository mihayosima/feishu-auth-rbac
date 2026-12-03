# Security policy

## Reporting a vulnerability

Please do not open a public issue for a vulnerability that could expose sessions,
credentials or user data.

Use GitHub's private vulnerability reporting for this repository, or contact the
maintainer directly. Include:

- affected version or commit;
- a minimal reproduction;
- impact and any known mitigation;
- whether the issue is already public.

## Scope

This module handles authentication and authorization. Treat the following as
security-sensitive:

- `FEISHU_APP_SECRET` and any other credentials;
- session and CSRF tokens;
- cookies and reverse-proxy configuration;
- role assignment endpoints;
- the contact sync endpoint.

Never commit real credentials, `.env` files or production databases. The
`.env.example` file contains placeholders only.

## Deployment expectations

- Serve the application over HTTPS.
- Set `cookieSecure: true` in production.
- Terminate TLS at a trusted reverse proxy and keep the app server private.
- Do not expose `/api/feishu/sync` without an authenticated admin and CSRF check.
- Back up and protect the session/user database.
