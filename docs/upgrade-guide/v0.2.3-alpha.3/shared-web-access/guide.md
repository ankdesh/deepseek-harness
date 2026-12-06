---
kind: upgrade-guide
description: The fork’s default Web profile replaces the token exchange with a shared browser identity.
---

# Shared Web access

English | [中文](guide.zh.md)

## Change

The ankdesh-dsh Web bundle now prints a plain entry URL. Browsers and Web API clients share one identity after the Host and Origin checks. The default profile no longer issues a sign-in cookie or provides the token exchange at `/connect`. Custom downstream Web bundles can load the same provider from `@ankdesh/ankdesh-web-runtime/shared-access`.

## Migration

1. Update browser bookmarks and Web clients to use the printed URL. Remove the token and cookie exchange from clients that use shared access.
2. If a deployment requires token sign-in or uses `/connect`, apply the [token provider patch](../../../../packages/bundle/web-app/README.md#use-this-package) before upgrading.
3. Restart the Web process. Open the printed URL in a fresh browser and confirm that access matches the selected provider.
