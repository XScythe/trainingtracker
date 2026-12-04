---
labels:
  excellent: 1
  good: 0.75
  needs-work: 0.4
  poor: 0
passingScore: 0.6
samplingRate: 20
---

# Code quality

Grades the merged diff against `CODING_STANDARDS.md` and `GLOSSARY.md`.

- **excellent**: glossary names throughout, domain logic pure and tested through its interface, no finding a reviewer should have caught.
- **good**: minor slips (a weak test name, a small duplication) that do not change behaviour.
- **needs-work**: a standards violation reached main: an _Avoid_ term in code, logic outside the domain layer, a test bound to internals, or missing tests for new behaviour.
- **poor**: a bug, a data-loss risk, personal data in a fixture, or a schema change without a migration test.
