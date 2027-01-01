# TrainingTracker

A personal, local-first Android app for planning, performing and analysing weight training, cardio and body weight.

## Planning

**Program**:
A multi-week plan built around one **Goal Profile**, made of one or more **Workout Templates**.
_Avoid_: Routine, plan, split

**Workout Template**:
One planned training day within a **Program**, e.g. "Upper A", made of ordered **Exercise Slots**.
_Avoid_: Workout, routine, day

**Exercise Slot**:
A position in a **Workout Template** that pairs one **Exercise** with a **Set Prescription**.
_Avoid_: Exercise entry, line

**Superset**:
Two or more **Exercise Slots** performed back to back, in rounds of one set of each (both sides of a unilateral **Exercise**); the **Rest Timer** starts after the last set of each round.
_Avoid_: Circuit, giant set, pairing

**Set Prescription**:
The target for an **Exercise Slot**: number of sets, rep range, target effort and rest duration.
_Avoid_: Scheme, protocol

**Program Builder**:
The part of the app where a user creates and edits **Programs** and **Workout Templates**.
_Avoid_: Plan creator, workout builder

**Next Up**:
The **Workout Template** that follows the last one performed in the active **Program**'s rotation. The order alone decides which it is; its **Planned Day** only says when.
_Avoid_: Scheduled workout, today's workout

**Training Days**:
The weekdays, with one time of day, on which a **Program** is trained, e.g. Monday, Wednesday and Friday at 18:00. A **Program** can go without.
_Avoid_: Training schedule, workout days, timetable

**Planned Day**:
The day the **Next Up** is due by the **Training Days**: today while nothing was trained on it, else the next of them, or the day it was pushed back to.
_Avoid_: Due date, workout date

**Push back**:
To move the **Next Up** alone to a later **Planned Day**. The workouts after it keep to the **Training Days** that follow, and none is doubled up.
_Avoid_: Postpone, snooze, reschedule

**Reminder**:
The notification that comes a chosen time before the **Next Up** on its **Planned Day**.
_Avoid_: Workout alarm, workout notification

**Deload**:
A planned lighter week, suggested by the **Weekly Review** when **Exercises** stall or fatigue accumulates.
_Avoid_: Recovery week, rest week

## Performing

**Session**:
One training occasion actually performed, either following a **Workout Template** or freestyle.
_Avoid_: Workout, training, log

**Set Log**:
One performed set of an **Exercise** within a **Session**: load, reps, **Set Type**, and optionally **RIR** and a note.
_Avoid_: Set entry, rep log

**Set Type**:
The role of a **Set Log**: warm-up, working, drop or failure.

**Hard Set**:
A **Set Log** whose **Set Type** is working, drop or failure; the unit of training volume. History and the Session Report count each **Set Log**. A count per muscle (Analytics, and what stands against a **Goal Profile**'s range) counts one side of a unilateral **Exercise** as half, so a set done on both sides counts once.
_Avoid_: Effective set, counted set

**RIR**:
Reps in reserve: the reps a lifter estimates they could still have done at the end of a set (0–5).
_Avoid_: RPE, effort score

**Session Effort**:
How hard the user says a finished **Session** was as a whole, from easy to maximal, on the session RPE scale.
_Avoid_: Feeling, mood, rating

**Expected Length**:
How many minutes a **Session** should take: set on its **Workout Template** or for one **Session**, else worked out from its sets and rests.
_Avoid_: Time limit, target duration

**Pace**:
How a live **Session**'s time stands against its **Expected Length**: on pace, taking long or going fast.
_Avoid_: Tempo

**Rest Timer**:
The countdown between sets, started automatically when a **Set Log** is recorded, lasting the **Set Prescription**'s rest duration, made longer or shorter by how the set went. The user can pause it and let it run on, or end it early.

**Cardio Log**:
A record of a cardio **Exercise** within a **Session**: duration, optional distance and intensity.
_Avoid_: Cardio set, run

## Progress and analysis

**Double Progression**:
The progression rule: reach the top of the rep range on all **Hard Sets**, then increase load by the smallest increment the active **Gym Profile** allows; otherwise aim for more reps.
_Avoid_: Linear progression, overload rule

**Progression Suggestion**:
The load and reps **Double Progression** would try next for an **Exercise**, from its last **Session**. It fills no set: a set starts from last time's numbers.
_Avoid_: Target, recommendation

**Estimated 1RM**:
The predicted maximum load for one rep, calculated from a **Set Log**.
_Avoid_: Max, e1RM

**Personal Record**:
The best result ever achieved for an **Exercise** in a given measure (load, reps at a load, **Estimated 1RM**, volume).
_Avoid_: PB, best

**Records**:
The **Personal Records** in load and in reps of every **Exercise** together, the newest first.
_Avoid_: Achievement, award, hall of fame

**Best-Practice Check**:
A rule from a **Goal Profile**, with a cited source, evaluated against **Programs** or performed **Sessions** to produce **Insights**.
_Avoid_: Rule, guideline, lint

**Insight**:
One result of a **Best-Practice Check**, e.g. "chest: 6 **Hard Sets** this week, Hypertrophy target 10–20".
_Avoid_: Warning, tip, feedback

**Session Report**:
The summary shown after a **Session** ends, with comparisons, **Personal Records** and **Insights**.
_Avoid_: Workout summary

**Set Guidance**:
What the app says of the next set from the **RIR** of the one just logged: more load, less load, more reps or the same. It changes nothing until accepted.
_Avoid_: Coaching, tip

**Plan Advice**:
One change to the sets of an **Exercise Slot**, offered in the **Session Report** from the **Session Effort** of the last two **Sessions** of its **Workout Template**.
_Avoid_: Recommendation

**Weekly Review**:
The summary of one training week: volume per muscle, cardio, body weight trend and **Insights**.
_Avoid_: Weekly report

## Import and export

**Import Source**:
An external app whose exported history can be turned into **Sessions**, e.g. Lyfta's xlsx export.
_Avoid_: Integration, connector

**Exercise Mapping**:
A remembered link from an **Import Source**'s exercise name to an **Exercise**, so later imports match automatically.
_Avoid_: Alias, name match

**Backup**:
A complete versioned JSON file of all user data that the app can export and restore; distinct from the CSV export of **Set Logs**.
_Avoid_: Export file, dump

## Body weight

**Weigh-in**:
One recorded body weight measurement with date and time.
_Avoid_: Weight entry, measurement

**Trend Weight**:
The smoothed body weight (7-day moving average of **Weigh-ins**) used for comparison with the **Goal Profile**.
_Avoid_: Average weight, smoothed weight

## Exercises and equipment

**Exercise**:
A distinct movement with instructions and demonstration images, defined by its **Movement Pattern**, muscles, required **Equipment** and **Load Type**; either bundled or a **Custom Exercise**.
_Avoid_: Movement, lift

**Custom Exercise**:
An **Exercise** created by the user rather than bundled with the app. Once deleted it is in no **Workout Template** and offered nowhere, and the **Sessions** it was done in keep it.

**Favorite Exercise**:
An **Exercise** the user has marked with a star, to have it first wherever an **Exercise** is looked for.
_Avoid_: Starred, bookmarked

**Excluded Exercise**:
An **Exercise** the user has marked as disliked; it is never offered as an **Alternative** or suggestion.
_Avoid_: Blacklisted, hidden, disliked

**Load Type**:
How an **Exercise** is measured: external weight, bodyweight (with added or assisted load), time held, or distance (external, bodyweight, assisted, time or distance in code); unilateral **Exercises** are logged per side.
_Avoid_: Exercise type, metric

**Movement Pattern**:
The fundamental motion an **Exercise** trains, one of horizontal push, horizontal pull, vertical push, vertical pull, squat, hinge, lunge, carry, rotation, anti-rotation, isolation, cardio or mobility.
_Avoid_: Style, category

**Equipment**:
A category of gear an **Exercise** may require, one of barbell, dumbbell, kettlebell, machine, cable, bodyweight, band, ball, pull-up bar or other.
_Avoid_: Gear, apparatus

**Gym Profile**:
A named set of available **Equipment** (with plate and dumbbell increments) at one training location; exactly one is active.
_Avoid_: Gym, location, equipment builder

**Alternative**:
An **Exercise** offered in place of another, either **Same Pattern** or **Same Muscles**, restricted to the active **Gym Profile**.
_Avoid_: Substitute, swap option, similar exercise

**Same Pattern**:
An **Alternative** sharing the **Movement Pattern** and primary muscle but using different **Equipment**.

**Same Muscles**:
An **Alternative** sharing primary muscles regardless of **Movement Pattern**.

## Goals

**Goal Profile**:
A named training goal with cited, evidence-based target ranges (reps, **Hard Sets** per muscle per week, rest, cardio, weekly **Trend Weight** change): Strength, Hypertrophy, Muscular Endurance, Fat Loss, General Fitness.
_Avoid_: Objective, mode

**Training Experience**:
The user's level (beginner, intermediate, advanced), which scales a **Goal Profile**'s targets and progression increments.
_Avoid_: Fitness level, skill level

**Starter Program**:
A **Program** suggested at onboarding from the chosen **Goal Profile**, **Training Experience** and **Gym Profile**.
_Avoid_: Template program, default plan
