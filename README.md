# Bevatel Grandstream DID creation, stage 1

## Files
- ADD `src/modules/grandstream/grandstream-did-provisioning.service.ts`
- ADD `scripts/create-grandstream-did.ts`
- No existing files are replaced. No Prisma migration, queue worker, or API route is changed.

## IMPORTANT
The real UCM6301 GUI sent `addInboundRoute` as a POST to `/cgi`, while the current `GrandstreamClient.authenticatedRequest()` sends a JSON POST to `/api`. The captured GUI request does **not** prove that `/api` accepts the same write command. Accordingly, this package is dry-run by default and requires explicit opt-in for the experimental write. Do not run the write on production until endpoint compatibility has been verified with a nonproduction route or vendor documentation.

The captured GUI `applyChanges` request uses GET `/cgi?action=applyChanges&settings=&_...&session_name=...`, and the API session's cookie is not necessarily the same as the GUI's `session_name`. **No automatic Apply Changes is implemented.** After a verified create, use the GUI to Apply Changes, and rerun read-only verification. Do not set DB syncStatus=SYNCED just because a create returned status 0.

## Install
Copy both files preserving directory structure into `/var/www/apps/bevatel`.

## Commands
```bash
cd /var/www/apps/bevatel
npx tsc --noEmit
npx tsx scripts/create-grandstream-did.ts +966114885181 3000 STC_SIP
```
The existing 181 route should report `EXACT_ROUTE_EXISTS` and do no writes.

For a **new authorized DID**, run dry-run first:
```bash
npx tsx scripts/create-grandstream-did.ts +966114885182 4000 STC_SIP
```

**Only after approving a real configuration change, backing up PBX, verifying API write compatibility, and ensuring the DID belongs to the intended business**, explicitly opt in:
```bash
GRANDSTREAM_DID_CREATE_ENABLED=true npx tsx scripts/create-grandstream-did.ts +966114885182 4000 STC_SIP --execute --confirm=+966114885182
```
Then click **Apply Changes** in Grandstream GUI and rerun the dry-run verification. This is not a production-ready fully automatic workflow.

## Safety
- Never delete or edit an existing route.
- Block on active DID collisions or active wildcard routes.
- Refuse paginated/incomplete route snapshots.
- Read back route list and details after successful API response.
- No automatic retries after an uncertain write, because a duplicate route could be created.
- Does not verify STC delivery, SIP traffic, or end-to-end calling.
