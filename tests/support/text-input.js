// React Native's stand-in for TextInput leaves out `setSelection`, which the real one has. A test that mocks TextInput itself
// still gets its own.
jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => {
  const { default: TextInput } = jest.requireActual("@react-native/jest-preset/jest/mocks/TextInput");
  TextInput.prototype.setSelection = jest.fn();
  return { __esModule: true, default: TextInput };
});
