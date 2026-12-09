// In-memory supabase client mock implementing the query-builder surface
// used by server/models/*.js: select/insert/update/delete + eq/in/or filters,
// order, single/maybeSingle. Good enough to boot the real server and exercise
// full request flows without network or credentials.

function deepClone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function matchesFilters(row, filters) {
    for (const f of filters) {
        if (f.type === 'eq' && row[f.col] !== f.val) return false;
        if (f.type === 'in' && !f.val.includes(row[f.col])) return false;
        if (f.type === 'lt' && !(row[f.col] < f.val)) return false;
        if (f.type === 'lte' && !(row[f.col] <= f.val)) return false;
        if (f.type === 'gt' && !(row[f.col] > f.val)) return false;
        if (f.type === 'gte' && !(row[f.col] >= f.val)) return false;
        if (f.type === 'neq' && !(row[f.col] !== f.val)) return false;
        if (f.type === 'or') {
            // parse simple "col.eq.val" clauses
            const clauses = f.val.split(',');
            const any = clauses.some(c => {
                const [col, op, val] = c.split('.');
                if (op === 'eq') return String(row[col]) === val;
                if (op === 'cs') {
                    // array-contains: value formatted as {a,b}
                    const arr = Array.isArray(row[col]) ? row[col] : [];
                    const wanted = val.replace(/[{}]/g, '').split(',').filter(Boolean);
                    return wanted.some(w => arr.includes(w));
                }
                return false;
            });
            if (!any) return false;
        }
    }
    return true;
}

class Query {
    constructor(store, table) {
        this.store = store;
        this.table = table;
        this.filters = [];
        this._op = 'select';
        this._payload = null;
        this._single = false;
        this._maybeSingle = false;
        this._orderCol = null;
        this._orderAsc = true;
        this._selectCols = null;
    }

    _rows() {
        if (!this.store[this.table]) this.store[this.table] = [];
        return this.store[this.table];
    }

    select(cols) {
        // supabase-js: select() after insert/update/delete returns affected rows;
        // standalone select(cols) starts a read
        if (this._op === 'select') this._selectCols = cols || '*';
        return this;
    }
    insert(rows) { this._op = 'insert'; this._payload = rows; return this; }
    update(obj) { this._op = 'update'; this._payload = obj; return this; }
    delete() { this._op = 'delete'; return this; }
    upsert(rows) { this._op = 'upsert'; this._payload = rows; return this; }
    eq(col, val) { this.filters.push({ type: 'eq', col, val }); return this; }
    neq(col, val) { this.filters.push({ type: 'neq', col, val }); return this; }
    lt(col, val) { this.filters.push({ type: 'lt', col, val }); return this; }
    lte(col, val) { this.filters.push({ type: 'lte', col, val }); return this; }
    gt(col, val) { this.filters.push({ type: 'gt', col, val }); return this; }
    gte(col, val) { this.filters.push({ type: 'gte', col, val }); return this; }
    in(col, val) { this.filters.push({ type: 'in', col, val }); return this; }
    or(expr) { this.filters.push({ type: 'or', val: expr }); return this; }
    order(col, opts) { this._orderCol = col; this._orderAsc = !(opts && opts.ascending === false); return this; }
    single() { this._single = true; return this; }
    maybeSingle() { this._maybeSingle = true; return this; }

    _execute() {
        const rows = this._rows();
        let resultRows = [];
        let error = null;

        if (this._op === 'insert') {
            const list = Array.isArray(this._payload) ? this._payload : [this._payload];
            resultRows = list.map(r => {
                const row = deepClone(r);
                if (row.id === undefined) row.id = require('crypto').randomUUID();
                rows.push(row);
                return deepClone(row);
            });
        } else if (this._op === 'upsert') {
            const list = Array.isArray(this._payload) ? this._payload : [this._payload];
            resultRows = list.map(r => {
                const existing = rows.find(x => x.id === r.id);
                if (existing) Object.assign(existing, deepClone(r));
                else rows.push(deepClone(r));
                return deepClone(r);
            });
        } else if (this._op === 'update') {
            for (const row of rows) {
                if (matchesFilters(row, this.filters)) {
                    Object.assign(row, deepClone(this._payload));
                    resultRows.push(deepClone(row));
                }
            }
        } else if (this._op === 'delete') {
            const kept = [];
            for (const row of rows) {
                if (matchesFilters(row, this.filters)) resultRows.push(deepClone(row));
                else kept.push(row);
            }
            this.store[this.table] = kept;
        } else {
            resultRows = rows.filter(r => matchesFilters(r, this.filters)).map(deepClone);
        }

        if (this._orderCol) {
            resultRows.sort((a, b) => {
                const av = a[this._orderCol], bv = b[this._orderCol];
                if (av === bv) return 0;
                return (av < bv ? -1 : 1) * (this._orderAsc ? 1 : -1);
            });
        }

        if (this._single) {
            if (resultRows.length !== 1) {
                return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
            }
            return { data: resultRows[0], error: null };
        }
        if (this._maybeSingle) {
            if (resultRows.length > 1) {
                return { data: null, error: { message: 'multiple rows returned', code: 'PGRST116' } };
            }
            return { data: resultRows[0] || null, error: null };
        }
        return { data: resultRows, error };
    }

    then(resolve, reject) {
        return Promise.resolve(this._execute()).then(resolve, reject);
    }
}

function createInMemorySupabase(seed = {}) {
    const store = deepClone(seed);
    return {
        store,
        from(table) {
            return new Query(store, table);
        },
    };
}

module.exports = { createInMemorySupabase };
