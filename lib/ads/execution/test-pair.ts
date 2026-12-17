const ID = /^\d{10}$/;

function plain(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function own(o: Record<string, unknown>, k: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
}

function keysOk(o: Record<string, unknown>, required: string[]): boolean {
  // Q.customer y Q.customerClients devuelven otros campos descriptivos que no conceden permisos.
  return required.every(k => own(o,k) !== undefined);
}

function inner(row: unknown, wrapper: string, required: string[]): Record<string, unknown> | null {
  if (!plain(row) || !keysOk(row, [wrapper])) return null;
  const c = own(row, wrapper);
  return plain(c) && keysOk(c, required) ? c : null;
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && ID.test(id) && id !== '0000000000';
}

function customerOk(rows: unknown[], id: string, manager: boolean): boolean {
  if (!Array.isArray(rows) || rows.length !== 1) return false;
  const c = inner(rows[0], 'customer', ['id', 'manager', 'testAccount', 'status']);
  return !!c && own(c, 'id') === id && own(c, 'manager') === manager
    && own(c, 'testAccount') === true && own(c, 'status') === 'ENABLED';
}

export function verifiedTestManager(id:string,rows:unknown[]){
  return validId(id) && customerOk(rows,id,true);
}

export function verifiedTestPair(managerId: string, customerId: string, managerRows: unknown[],
  customerRows: unknown[], linkRows: unknown[]): boolean {
  try {
    if (!validId(managerId) || !validId(customerId) || managerId === customerId) return false;
    if (!customerOk(managerRows, managerId, true) || !customerOk(customerRows, customerId, false)) return false;
    if (!Array.isArray(linkRows) || linkRows.length === 0) return false;
    const fields = ['id', 'manager', 'testAccount', 'status', 'level'];
    let matches = 0;
    for (const row of linkRows) {
      if (!plain(row)) return false;
      const c = own(row, 'customerClient');
      if (!plain(c) || !validId(own(c, 'id'))) return false;
      if (own(c, 'id') !== customerId) continue;
      const m = inner(row, 'customerClient', fields);
      if (!m) return false;
      const level = own(m, 'level');
      if (own(m, 'manager') !== false || own(m, 'testAccount') !== true || own(m, 'status') !== 'ENABLED') return false;
      if (level !== 1 && level !== '1') return false;
      matches++;
    }
    return matches === 1;
  } catch {
    return false;
  }
}

export function directTestChildren(managerId: string, rows: unknown[]): string[] {
  if (typeof managerId !== 'string' || !ID.test(managerId) || /^0+$/.test(managerId) || !Array.isArray(rows)) return [];
  const count = new Map<string, number>(), ok = new Set<string>();
  for (const row of rows) {
    const c = plain(row) ? own(row, 'customerClient') : undefined;
    if (!plain(c)) continue;
    const id = own(c, 'id');
    if (typeof id !== 'string') continue;
    count.set(id, (count.get(id) ?? 0) + 1);
    const level = own(c, 'level');
    if (ID.test(id) && !/^0+$/.test(id) && id !== managerId && (level === 1 || level === '1')
      && own(c, 'manager') === false && own(c, 'testAccount') === true && own(c, 'status') === 'ENABLED') ok.add(id);
  }
  return [...ok].filter(id => count.get(id) === 1).sort();
}
