import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { Payments } from './paystack.ts';

export interface Deps {
  config: Config;
  db: Db;
  payments: Payments;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}
