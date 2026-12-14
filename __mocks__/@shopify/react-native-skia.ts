// Skia draws on a native canvas that Jest has none of. Jest applies this to every screen test (a `__mocks__` folder at the root).
export const useFont = () => null;
