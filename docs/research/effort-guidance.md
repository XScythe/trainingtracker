# Effort guidance: what the user's answers may change

Status: **not yet approved by the human**. The evidence behind **Set Guidance** (`src/domain/set-guidance.ts`) and **Plan Advice** (`src/domain/plan-advice.ts`), which turn "how many more reps could you have done?" and "how hard was it?" into a next step for someone who does not know the terms.

> **Verification note.** Read on 2026-12-25. "Full text" means the open-access article was read, at least the part cited. "Abstract" means only its abstract or a search summary was. Rows marked **[editorial]** are judgement calls: the literature gives no number.

## What the evidence says

| Finding                                                                                                                                                                               | Source                         | Read                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ----------------------------- |
| People new to lifting (under 6 months) predicted about 4 to 5 reps fewer than they then did; the most experienced (over 3 years) 1 to 2 fewer                                         | Steele 2017                    | Full text                     |
| Across studies lifters guess about 1 rep too few, and guess better close to failure                                                                                                   | Halperin 2022                  | Abstract                      |
| Picking the load by RIR or bar speed gave strength gains similar to a load planned ahead (difference 2.07 kg, 95% CI -0.32 to 4.46). Only one study measured muscle growth            | Hickmott 2022                  | Full text, in part            |
| One question after a session, "How was your workout?", on a 0 to 10 scale with words, is a usable measure of its load. Most of the evidence is from other sports                      | Haddad 2017                    | Full text                     |
| Drop sets built as much muscle as normal sets (difference 0.155, p = 0.392) in a half to a third of the time in some studies. Too few studies of untrained people to judge them apart | Sødal 2023                     | Full text                     |
| More weekly sets build more muscle, with less from each set added                                                                                                                     | Schoenfeld 2017b, Pelland 2025 | See `goal-profile-targets.md` |

## Rules

| Rule                                                                                                                                                        | Basis                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A set is light from 2 reps above the RIR of the **Set Prescription**, else from the top of the **Goal Profile**'s RIR range for the **Training Experience** | `goal-profile-targets.md`; the margin is the one **Double Progression** uses [editorial] |
| After a light set: more reps, or more load at the top of the rep range                                                                                      | [editorial]                                                                              |
| Fewer reps left than the aim, but not zero: the same again                                                                                                  | Steele 2017: a beginner's "one left" is likely more, so it is no reason to do less       |
| Zero left and short of the range: less load. Zero left inside the rep range: stop sooner, unless the RIR range allows zero                                  | [editorial]                                                                              |
| Two **Sessions** in a row up to "hard" (5), and a muscle under its weekly range: one set more                                                               | The range from `goal-profile-targets.md`; the step and the two **Sessions** [editorial]  |
| Two in a row from "very hard" (7): one set less where the muscle stays in its range, else less load                                                         | [editorial]                                                                              |
| No **Exercise** that fell short gets a set more; none goes under 2 sets or over 5                                                                           | [editorial]                                                                              |
| Drop sets and sets to failure are explained, never suggested                                                                                                | Sødal 2023; Refalo 2023 found no clear benefit of failure                                |

## Sources

- **Haddad 2017**: Haddad M, Stylianides G, Djaoui L, Dellal A, Chamari K. Session-RPE method for training load monitoring: validity, ecological usefulness, and influencing factors. Front Neurosci 11:612. doi:10.3389/fnins.2017.00612
- **Halperin 2022**, **Pelland 2025**, **Refalo 2023**, **Schoenfeld 2017b**: see `goal-profile-targets.md`.
- **Hickmott 2022**: Hickmott LM, Chilibeck PD, Shaw KA, Butcher SJ. The effect of load and volume autoregulation on muscular strength and hypertrophy: a systematic review and meta-analysis. Sports Med Open 8:9. doi:10.1186/s40798-021-00404-9
- **Steele 2017**: Steele J, Endres A, Fisher J, Gentil P, Giessing J. Ability to predict repetitions to momentary failure is not perfectly accurate, though improves with resistance training experience. PeerJ 5:e4105. doi:10.7717/peerj.4105
- **Sødal 2023**: Sødal LK, Kristiansen E, Larsen S, van den Tillaar R. Effects of drop sets on skeletal muscle hypertrophy: a systematic review and meta-analysis. Sports Med Open 9:66. doi:10.1186/s40798-023-00620-5
