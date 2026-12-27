# Firebase security deployment

This repository is hosted as a static site on GitHub Pages. The archive authorization backend is a separate Firebase deployment for project `ashour-pos`.

## What this adds

- Callable Cloud Functions: `setArchivePin`, `archiveRecord`, `replaceInvoice`, `saveCompanyProducts`, `beginMaintenance` and `endMaintenance`.
- Server-side PIN hashing with scrypt, attempt throttling and a temporary lock after repeated failures.
- Firestore rules that reject client-side archive flags and invoice cancellation for protected collections, and block direct client writes to embedded company product arrays, and require a server-issued temporary maintenance lock for physical cloud deletes during backup replacement or full wipe.
- Offline archive requests and company-product edits are stored locally without storing the PIN. Archive requests remain pending until the device reconnects, the user enters the PIN, and the callable function confirms the operation. Company-product updates are merged on the server by stable product ID and update timestamp.

## Deploy

Run from the repository root using an account that has deployment access to the Firebase project:

```bash
npm --prefix functions install
firebase deploy --only functions,firestore:rules --project ashour-pos
```

The Functions deployment requires a Firebase project with Cloud Functions enabled and may require the Blaze billing plan. The deployer must be authenticated with Firebase CLI and have permission to deploy Functions and Firestore rules.

## Important rollout order

1. Deploy Functions and Firestore rules first.
2. Confirm all six callable functions are deployed in `us-central1`.
3. Only then publish the updated static app on GitHub Pages.

Do not publish the updated app before the backend and rules are deployed: the new archive buttons intentionally refuse to make local archive changes when the server cannot authorize them.

## PIN setup

Open Store Settings, enter the current local PIN and a new four-digit PIN, then save while online. This registers the archive PIN on the server. The first successful setup migrates the existing legacy PIN check when a legacy hash is available. A server archive PIN is not initialized to `1234`. Full backup replacement and cloud wipe also require the server PIN and a temporary maintenance lock.

## Testing boundary

JavaScript syntax checks do not replace Firebase Emulator tests or a real deployment test. Before using this on live data, test allowed and denied writes with the Firebase Emulator, then test invoice archive/cancel/replacement, client payment archive, company payment archive, company product edits/archives, returns, purchases, expenses and offline queue replay using a backup or test account.
