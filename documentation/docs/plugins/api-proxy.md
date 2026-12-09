---
title: API Proxy (removed)
editLink: true
---
# `@qelos/plugin-netlify-api` — Removed

This package has been removed. The host-header forwarding it provided is now
built into every framework integrator (`@qelos/integrator-nuxt`,
`@qelos/integrator-express`, `@qelos/integrator-next`, `@qelos/integrator-fastify`,
`@qelos/integrator-nest`).

No extra Netlify plugin or `postbuild` script is needed. Install the integrator
for your framework, set `appUrl`, and the integrator automatically forwards the
original browser host to the Qelos gateway so the correct tenant is resolved
regardless of whether your CDN (Netlify, Vercel, CloudFront, etc.) adds an
`x-forwarded-host` header.
