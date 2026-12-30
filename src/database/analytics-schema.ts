// Derived data only. Dirtiness is committed or rolled back with the original mutation.
export const analyticsSchema = `
  CREATE TABLE IF NOT EXISTS analytics_dirty(month TEXT PRIMARY KEY NOT NULL);
  CREATE TABLE IF NOT EXISTS analytics_meta(id INTEGER PRIMARY KEY CHECK(id=1), currency TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS analytics_totals(
    month TEXT NOT NULL, day TEXT NOT NULL, type TEXT NOT NULL, account TEXT NOT NULL,
    category TEXT NOT NULL, amount INTEGER NOT NULL, operations INTEGER NOT NULL,
    PRIMARY KEY(month,type,account,category,day)
  ) WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS analytics_missing AFTER DELETE ON analytics_totals BEGIN
    INSERT INTO analytics_dirty VALUES(OLD.month) ON CONFLICT DO NOTHING;
  END;
  CREATE TRIGGER IF NOT EXISTS analytics_insert AFTER INSERT ON entries BEGIN
    INSERT INTO analytics_dirty VALUES(substr(NEW.date_time,1,7)) ON CONFLICT DO NOTHING;
  END;
  CREATE TRIGGER IF NOT EXISTS analytics_delete AFTER DELETE ON entries BEGIN
    INSERT INTO analytics_dirty VALUES(substr(OLD.date_time,1,7)) ON CONFLICT DO NOTHING;
  END;
  CREATE TRIGGER IF NOT EXISTS analytics_edit AFTER UPDATE OF
    date_time,amount_minor,account_sync_id,category_sync_id,type ON entries BEGIN
    INSERT INTO analytics_dirty VALUES(substr(OLD.date_time,1,7)) ON CONFLICT DO NOTHING;
    INSERT INTO analytics_dirty VALUES(substr(NEW.date_time,1,7)) ON CONFLICT DO NOTHING;
  END;
  CREATE TRIGGER IF NOT EXISTS analytics_currency AFTER UPDATE OF currency_code ON accounts
    WHEN OLD.currency_code <> NEW.currency_code BEGIN
    DELETE FROM analytics_meta;
  END;
`;
