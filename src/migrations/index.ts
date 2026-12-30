import * as migration_20261230_133514_init from './20261230_133514_init';
import * as migration_20261230_220000_m10_engagement from './20261230_220000_m10_engagement';

export const migrations = [
  {
    up: migration_20261230_133514_init.up,
    down: migration_20261230_133514_init.down,
    name: '20261230_133514_init'
  },
  {
    up: migration_20261230_220000_m10_engagement.up,
    down: migration_20261230_220000_m10_engagement.down,
    name: '20261230_220000_m10_engagement'
  },
];
