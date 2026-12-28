// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_long_stryfe.sql';
import m0001 from './0001_gym_profiles.sql';
import m0002 from './0002_exercise_library_edits.sql';
import m0003 from './0003_programs.sql';
import m0004 from './0004_exercise_slots.sql';
import m0005 from './0005_supersets.sql';
import m0006 from './0006_sessions.sql';
import m0007 from './0007_session_plan_changes.sql';
import m0008 from './0008_load_types_cardio_logs.sql';
import m0009 from './0009_rest_timer.sql';
import m0010 from './0010_weigh_ins.sql';
import m0011 from './0011_lyfta_import.sql';
import m0012 from './0012_goal_profile_training_experience.sql';
import m0013 from './0013_set_log_note.sql';
import m0014 from './0014_live_rest.sql';
import m0015 from './0015_session_effort.sql';
import m0016 from './0016_rest_pause.sql';
import m0017 from './0017_training_days.sql';
import m0018 from './0018_deleted_custom_exercise.sql';
import m0019 from './0019_favorite_exercises.sql';
import m0020 from './0020_session_length.sql';
import m0021 from './0021_week-start.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006,
m0007,
m0008,
m0009,
m0010,
m0011,
m0012,
m0013,
m0014,
m0015,
m0016,
m0017,
m0018,
m0019,
m0020,
m0021
    }
  }
  