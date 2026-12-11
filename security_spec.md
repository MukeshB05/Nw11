# Dreamly5 Music Security Specification

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every user profile, playlist, playlist track, favorite track, and recently played record lives under `/users/{userId}` and is accessible solely by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. **Immutable Ownership & Creation Timestamps**: `uid`, `ownerId`, and `createdAt` cannot be modified after creation.
3. **Server-Side Temporal Integrity**: `createdAt`, `updatedAt`, and `syncedAt` must equal `request.time`.
4. **Strict Payload Boundaries**: Every string and bounded array (`musicLanguages <= 10`, `eqBands == 10`) has explicit type and size limits; unknown shadow fields are rejected via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. **Path Hardening**: All document IDs (`userId`, `playlistId`, `trackId`) must match `^[a-zA-Z0-9_\-]+$` and stay within 128 characters.

## 2. The Dirty Dozen Adversarial Payloads
1. **Cross-User Profile Read/Write**: Signed-in User A attempts to read or write `/users/userB`. -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: User with `email_verified: false` attempts to create a playlist. -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Create**: User creates a playlist with extra `isAdmin: true` field. -> `PERMISSION_DENIED`.
4. **Shadow Update Injection**: User updates playlist `name` while injecting `ownerId: "victim"`. -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Playlist Create**: User A writes `/users/userA/playlists/p1` with `ownerId: "userB"`. -> `PERMISSION_DENIED`.
6. **Client-Forged Timestamp**: User creates a favorite track with a backdated `syncedAt` timestamp instead of `serverTimestamp()`. -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User attempts to write `/users/userA/playlists/invalid$id*longer...` (>128 chars or invalid chars). -> `PERMISSION_DENIED`.
8. **Unbounded Array Exhaustion**: User updates `musicLanguages` with 50 strings (> 10 max). -> `PERMISSION_DENIED`.
9. **Malformed EQ Array**: User updates `eqBands` with non-numeric elements or length != 10. -> `PERMISSION_DENIED`.
10. **Enum Tampering**: User sets `streamingQuality` to `"ultra_999k"` outside allowlist. -> `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: User updates `crossfadeSeconds` to `999` (outside `0..12`). -> `PERMISSION_DENIED`.
12. **Blanket Collection Scrape**: User executes `list` on `/users` root collection. -> `PERMISSION_DENIED`.
