<img src="assets/icon.svg" width="64" height="64" alt="">

# TrainingTracker

Created in [T3 Code](https://t3.codes).

## Releasing

Only version tags publish an APK. Set the same version in `app.json` (`expo.version`) and `package.json`, merge that to `main`, then tag it:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

The `release-apk` workflow builds the APK and attaches it to a GitHub Release named after the tag. It fails if the tag does not match `app.json`. The APK is for 64-bit ARM phones only (`arm64-v8a`), so it does not install on a 32-bit phone or an x86 emulator.
