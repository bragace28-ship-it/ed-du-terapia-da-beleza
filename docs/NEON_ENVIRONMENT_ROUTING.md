# Neon endpoint routing by deployment environment

The ED & DU Master must never hardcode a QA Neon branch into the browser bundle or server API defaults.

## Public endpoints

- Production Neon Auth: `https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth`
- Production Neon Data API: `https://ep-sweet-meadow-b43jne0i.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1`
- QA Neon Auth: `https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth`
- QA Neon Data API: `https://ep-royal-tooth-b42x1lhg.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1`

These URLs identify public Neon service endpoints. They are not credentials. Never expose `NEON_DATABASE_URL`, which remains a Cloudflare secret.

## Cloudflare Pages bindings

The browser loads `GET /api/app-config` before creating the Neon SDK client. The Pages Function returns only `authUrl` and `dataApiUrl`, using environment variables with production-safe defaults.

Configure the following plain-text variables in each environment:

| Pages project | Environment | `NEON_AUTH_URL` / `NEON_DATA_API_URL` |
|---|---|---|
| `ed-du-terapia-da-beleza` | production | Production endpoints |
| `ed-du-terapia-da-beleza-master-v46-qa` | production | Production endpoints |
| `ed-du-terapia-da-beleza-master-v46-qa` | preview | QA endpoints |

Preview deployments must use the QA Auth and Data API endpoints to avoid authenticating against a different branch from their test database. Production deployments must use production endpoints.

## Runtime verification

- Production: `https://ed-du-terapia-da-beleza.pages.dev/api/app-config`
- QA preview: `https://<preview-id>.ed-du-terapia-da-beleza-master-v46-qa.pages.dev/api/app-config`

The preview response must contain `ep-royal-tooth-b42x1lhg`; production must contain `ep-sweet-meadow-b43jne0i`. Both endpoints must return HTTPS Neon URLs with the expected `/neondb/auth` and `/neondb/rest/v1` paths.

Never promote a preview or merge an auth-routing change unless these responses match the intended environment and the 86-case release gate passes.
