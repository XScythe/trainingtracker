// React's development build creates an Error for each element, to say in a warning which line rendered it. It stops after
// 10,000 a second; here it never starts. That was a quarter of the screen tests' time. Warnings still name the components.
// REACT_OWNER_STACKS=1 turns the stacks back on.
const React = require("react");

if (!process.env.REACT_OWNER_STACKS) {
  // oxlint-disable-next-line no-underscore-dangle -- React offers no other way to turn them off.
  Object.defineProperty(React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE, "recentlyCreatedOwnerStacks", {
    get: () => Infinity,
    set: () => {},
  });
}
