import { randomUUID } from 'node:crypto';
import { createWorkflow } from './operations-workflow.generated.mjs';

const present = value => value !== '' && value != null;

function columnNumber(letters) {
  return [...letters].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0);
}

class DataRange {
  constructor(dataset, row, column, rows, columns) {
    Object.assign(this, { dataset, row, column, rows, columns });
  }

  getValues() {
    return Array.from({ length: this.rows }, (_, y) =>
      Array.from({ length: this.columns }, (_, x) =>
        this.dataset.records.get(this.row + y)?.[this.column + x - 1] ?? ''));
  }

  getValue() { return this.getValues()[0][0]; }
  setValue(value) { return this.setValues([[value]]); }

  setValues(values) {
    if (values.length !== this.rows || values.some(row => row.length !== this.columns)) {
      throw new Error('Ukuran data tidak cocok.');
    }
    values.forEach((valuesRow, offset) => {
      const position = this.row + offset;
      const previous = this.dataset.records.get(position) ?? [];
      const row = previous.slice();
      valuesRow.forEach((value, index) => { row[this.column + index - 1] = value ?? ''; });
      const encoded = JSON.stringify(row);
      if (encoded !== JSON.stringify(previous)) {
        this.dataset.records.set(position, row);
        this.dataset.changed.set(position, encoded);
      }
    });
    return this;
  }

  clearContent() {
    return this.setValues(Array.from({ length: this.rows }, () => Array(this.columns).fill('')));
  }

  setBackground() { return this; }
  setFontColor() { return this; }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }

  createTextFinder(query) {
    let regular = false;
    let exact = false;
    const matches = () => {
      const pattern = regular ? new RegExp(exact ? '^(?:' + query + ')$' : query) : null;
      const result = [];
      this.getValues().forEach((row, index) => {
        for (const value of row) {
          const text = String(value);
          if (pattern ? pattern.test(text) : exact ? text === query : text.includes(query)) {
            const position = this.row + index;
            result.push({ getRow: () => position });
            break;
          }
        }
      });
      return result;
    };
    return {
      useRegularExpression(enabled) { regular = enabled; return this; },
      matchEntireCell(enabled) { exact = enabled; return this; },
      findAll: matches,
      findNext: () => matches()[0] ?? null,
    };
  }
}

class Dataset {
  records = new Map();
  changed = new Map();

  constructor(name) { this.name = name; }
  getName() { return this.name; }
  getLastRow() {
    let last = 0;
    for (const [position, row] of this.records) {
      if (position > last && row.some(present)) last = position;
    }
    return last;
  }
  getMaxRows() { return Math.max(1000, this.getLastRow()); }
  getMaxColumns() { return 64; }
  getDataRange() {
    let width = 1;
    for (const cells of this.records.values()) width = Math.max(width, cells.length);
    return this.getRange(1, 1, Math.max(1, this.getLastRow()), width);
  }

  getRange(row, column, rows = 1, columns = 1) {
    if (typeof row === 'string') {
      const match = /^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(row);
      if (!match) throw new Error('Rentang data tidak valid.');
      const [, firstColumn, firstRow, lastColumn, lastRow] = match;
      const start = Number(firstRow || 1);
      return new DataRange(this, start, columnNumber(firstColumn),
        Number(lastRow || firstRow || this.getMaxRows()) - start + 1,
        columnNumber(lastColumn || firstColumn) - columnNumber(firstColumn) + 1);
    }
    return new DataRange(this, row, column, rows, columns);
  }

  clear() {
    for (const position of this.records.keys()) this.changed.set(position, '[]');
    this.records.clear();
  }
  insertColumnAfter() {}
  insertColumnsAfter() {}
  insertRowsAfter() {}
  setFrozenRows() {}
  setColumnWidth() {}
  autoResizeColumns() {}
}

const planSources = { inbound: 'Sheet1', outbound: '2026' };

function createRuntime(records, settings) {
  const datasets = new Map();
  const changedSettings = new Map();
  function dataset(name) {
    if (!datasets.has(name)) datasets.set(name, new Dataset(name));
    return datasets.get(name);
  }
  for (const row of records) dataset(row.dataset).records.set(row.position, row.cells);
  const values = new Map(settings.map(({ key, value }) => [key, value]));
  const properties = {
    getProperty: key => values.get(key) ?? null,
    setProperty(key, value) {
      const text = String(value);
      if (values.get(key) !== text) changedSettings.set(key, text);
      values.set(key, text);
    },
    deleteProperty(key) { values.delete(key); changedSettings.set(key, null); },
  };
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const environment = {
    SpreadsheetApp: {
      openById(id) {
        const prefix = id === 'operations' ? '' : id + ':';
        return {
          getSheetByName(name) { return datasets.get(prefix + name) ?? null; },
          getSheets() { return [...datasets.values()].filter(value => !value.name.includes(':')); },
          insertSheet(name) { return dataset(prefix + name); },
          deleteSheet(sheet) { sheet.clear(); datasets.delete(sheet.name); },
        };
      },
      flush() {},
    },
    PropertiesService: { getScriptProperties: () => properties },
    // PostgreSQL holds the transaction lock for the entire workflow.
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: randomUUID,
      formatDate(value, zone, pattern) {
        if (zone !== 'Asia/Bangkok') throw new Error('Zona waktu tidak didukung.');
        const { day, month, year, hour, minute } = Object.fromEntries(
          format.formatToParts(value).map(part => [part.type, part.value]),
        );
        if (pattern === 'yyyy-MM-dd') return [year, month, day].join('-');
        if (pattern === 'dd MMM yyyy, HH:mm') return day + ' ' + months[Number(month) - 1] + ' ' + year + ', ' + hour + ':' + minute;
        throw new Error('Format waktu tidak didukung.');
      },
    },
  };

  return { datasets, changedSettings, environment, dataset };
}

export async function withOperations(database, userId, run) {
  await database.query('BEGIN');
  try {
    await database.query('SELECT pg_advisory_xact_lock(810, 1)');
    const records = await database.query('SELECT dataset, position, cells FROM daily_activity.operation_records');
    const settings = await database.query('SELECT key, value FROM daily_activity.operation_settings');
    const runtime = createRuntime(records.rows, settings.rows);
    const workflow = createWorkflow(runtime.environment, userId);
    const result = await run(workflow, {
      seedApprover(user) {
        runtime.dataset('Master').getRange('M2:S2').setValues([
          [user.id, user.name, '', 'SEMUA DC', 'Super User', 'SEMUA', ''],
        ]);
      },
      setHours(dc, hours) {
        if (!Number.isFinite(hours) || hours <= 0) throw new Error('Jam kerja DC tidak valid.');
        const master = runtime.dataset('Master');
        const index = master.getRange(2, 33, master.getLastRow() - 1, 1).getValues().findIndex(row => row[0] === dc);
        if (index < 0) throw new Error('DC tidak terdaftar: ' + dc);
        master.getRange(2 + index, 34).setValue(hours);
      },
      replacePlanSource(kind, rows) {
        const source = runtime.dataset(kind + ':' + planSources[kind]);
        source.clear();
        rows.forEach((row, position) => source.getRange(position + 1, 1, 1, row.length).setValues([row]));
      },
    });
    const changes = [...runtime.datasets.values()].flatMap(dataset =>
      [...dataset.changed].map(([position, cells]) => ({ dataset: dataset.name, position, cells: JSON.parse(cells) })));
    if (changes.length) {
      await database.query(`
        INSERT INTO daily_activity.operation_records (dataset, position, cells)
        SELECT dataset, position, cells FROM jsonb_to_recordset($1::jsonb)
        AS data(dataset text, position integer, cells jsonb)
        ON CONFLICT (dataset, position) DO UPDATE SET cells = excluded.cells
      `, [JSON.stringify(changes)]);
      await database.query("DELETE FROM daily_activity.operation_records WHERE cells = '[]'::jsonb");
    }
    if (runtime.changedSettings.size) {
      for (const [key, value] of runtime.changedSettings) {
        if (value === null) await database.query('DELETE FROM daily_activity.operation_settings WHERE key = $1', [key]);
        else await database.query(`
          INSERT INTO daily_activity.operation_settings (key, value) VALUES ($1, $2)
          ON CONFLICT (key) DO UPDATE SET value = excluded.value
        `, [key, value]);
      }
    }
    await database.query('COMMIT');
    return result;
  } catch (error) {
    await database.query('ROLLBACK');
    throw error;
  }
}
