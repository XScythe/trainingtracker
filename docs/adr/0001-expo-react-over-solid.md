# Expo + React instead of SolidJS

We wanted SolidJS 2, but no production-ready Solid renderer exists for native mobile UI. Expo (React Native) only works with React. We chose Expo + React + TypeScript on Bun, with expo-sqlite + Drizzle for local data and TanStack libraries where useful. In exchange we get native Android UI, reliable background rest timers and notifications, and a path to iOS.

## Considered Options

- **Solid 2 + Capacitor**: Solid web UI inside an Android WebView. Rejected because it feels less native and its background timers and notifications are weaker.
- **Solid 2 + Tauri 2 mobile**: Rejected because Tauri is the least mature option on mobile and needs a Rust toolchain.
