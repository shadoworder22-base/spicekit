# spicekit agent instructions

## Update routine (mandatory, applies to ALL themes)

Whenever the user says to do an "update routine" (or asks to update, publish or
release a change to any theme, plugin, runtime or doc), you MUST:

1. **Show the update requirement every time.** Start the reply with an
   **Update requirement** block and repeat it in the final summary:
   - Bump the version everywhere it is read.
   - Commit and push to `shadoworder22-base/spicekit` `main`.
   - Verify the published `package.json` version is higher than the previous
     release.
   - Update this PC and verify the live client version.
2. **Apply the routine to all themes.** Any release goes through the same
   routine for the whole spicekit bundle, not only the theme that changed. The
   **Update required** lock pauses spicekit itself (active theme removed,
   plugins stopped, Shop closed), so it covers every theme on older installs.
3. **Bump the version everywhere:** `package.json`, `package-lock.json` (both
   `version` fields), `assets/runtime/inject.js` (`api.version`), and the
   `SpiceKit.version` example in `README.md`. Never publish without a higher
   version: other PCs only see the update and the **Update required** screen
   when the published `package.json` version increases.
4. **Publish and verify:** commit and push `main`, confirm the remote
   `package.json` (raw.githubusercontent.com / jsDelivr) shows the new version,
   then update this PC (`spicekit update --force` or apply) and verify the live
   version matches, the lock is gone on the current build, and older builds
   would get the lock.
5. Never commit `photo.png` or `.zip/` (they are gitignored local files).
