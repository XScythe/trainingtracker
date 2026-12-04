---
labels:
  excellent: 1
  good: 0.75
  needs-work: 0.4
  poor: 0
passingScore: 0.6
samplingRate: 20
---

# Efficiency

Grades how directly the factory got the ticket to merge.

- **excellent**: one review round, checks green on first push, no escalation.
- **good**: two review rounds or one red check, each fixed quickly.
- **needs-work**: findings a lint rule or test could have caught, repeated exploration for facts a navigation pointer would give, or a third review round.
- **poor**: escalated to a human, abandoned, or reworked findings that were the ticket's own ambiguity.
