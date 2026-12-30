import * as migration_20261230_133514_init from './20261230_133514_init';

export const migrations = [
  {
    up: migration_20261230_133514_init.up,
    down: migration_20261230_133514_init.down,
    name: '20261230_133514_init'
  },
];
