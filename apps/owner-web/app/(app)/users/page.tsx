'use client';

import { createUserRequest, SYSTEM_ROLES } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Dialog, EmptyState, ErrorAlert, ErrorState, Field, Input, Loading, PageHeader, Select, table } from '@/components/ui';
import { type TeamMember, usersApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';

const ROLE_LABELS: Record<string, { label: string; hint: string }> = {
  BUSINESS_OWNER: { label: 'Owner', hint: 'Full access, including accounting and users' },
  ADMIN: { label: 'Admin', hint: 'Everything except accounting setup' },
  ACCOUNTANT: { label: 'Accountant', hint: 'Bills, payments, ledgers and reports' },
  SALES: { label: 'Sales', hint: 'Customers, bills and payments; cannot cancel or reverse' },
  WAREHOUSE_MANAGER: { label: 'Warehouse manager', hint: 'Stock and dispatch; no prices or ledgers' },
  WAREHOUSE_WORKER: { label: 'Warehouse worker', hint: 'Stock handling only; no prices, customers or money' },
};
const roleLabel = (r: string) => ROLE_LABELS[r]?.label ?? r;

function AddUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ name: '', email: '', password: '', role: 'ADMIN' });
  const [fieldError, setFieldError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  const m = useMutation({
    mutationFn: () => {
      const parsed = createUserRequest.safeParse(v);
      if (!parsed.success) {
        const i = parsed.error.issues[0];
        throw new Error(i.path[0] === 'password' ? 'Password must be at least 10 characters' : i.path[0] === 'email' ? 'Enter a valid email address' : i.message);
      }
      return usersApi.create(parsed.data);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); setV({ name: '', email: '', password: '', role: 'ADMIN' }); setFieldError(null); onClose(); },
    onError: (e) => setFieldError(e instanceof Error && !('status' in e) ? e.message : null),
  });
  const submit = () => { setFieldError(null); m.mutate(); };

  return (
    <Dialog open={open} onClose={onClose} title="Add user"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} onClick={submit}>Add user</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }} autoComplete="off">
        <Field label="Full name" required htmlFor="user-name"><Input id="user-name" value={v.name} onChange={set('name')} /></Field>
        <Field label="Email" required htmlFor="user-email" hint="They sign in with this email"><Input id="user-email" type="email" value={v.email} onChange={set('email')} /></Field>
        <Field label="Password" required htmlFor="user-password" hint="At least 10 characters. Share it with them privately.">
          <Input id="user-password" type="text" value={v.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
        <Field label="Role" required htmlFor="user-role" hint={ROLE_LABELS[v.role]?.hint}>
          <Select id="user-role" value={v.role} onChange={set('role')}>
            {SYSTEM_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </Select>
        </Field>
        {fieldError ? <p className="text-[13px] text-red-700">{fieldError}</p> : <ErrorAlert error={m.error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function RoleCell({ u, self }: { u: TeamMember; self: boolean }) {
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: (role: string) => usersApi.update(u.userId, { role }), onSettled: () => qc.invalidateQueries({ queryKey: ['users'] }) });
  if (self) return <span>{roleLabel(u.role)}</span>;
  return (
    <div>
      <Select aria-label={`Role for ${u.name}`} value={u.role} disabled={m.isPending} onChange={(e) => m.mutate(e.target.value)} className="h-8 w-48">
        {SYSTEM_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
      </Select>
      {m.isError && <div className="mt-1"><ErrorAlert error={m.error} /></div>}
    </div>
  );
}

export default function UsersPage() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['users'], queryFn: usersApi.list });
  const [adding, setAdding] = useState(false);
  const toggle = useMutation({
    mutationFn: (u: TeamMember) => usersApi.update(u.userId, { isActive: !u.isActive }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });

  return (
    <div className="max-w-4xl">
      <PageHeader title="Users" subtitle="People who can sign in to this business, and what they can do."
        actions={<Button variant="primary" onClick={() => setAdding(true)}>Add user</Button>} />
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Card>
          {q.data!.length === 0 ? <EmptyState title="No users yet." /> : (
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr><th className={table.th}>Name</th><th className={table.th}>Email</th><th className={table.th}>Role</th><th className={table.th}>Status</th><th className={table.th} /></tr>
                </thead>
                <tbody>
                  {q.data!.map((u) => {
                    const self = u.userId === session?.user.id;
                    return (
                      <tr key={u.userId} className={table.tr}>
                        <td className={`${table.td} font-medium text-zinc-900`}>{u.name}{self && <span className="ml-1.5 text-[12px] font-normal text-zinc-500">(you)</span>}</td>
                        <td className={table.td}>{u.email}</td>
                        <td className={table.td}><RoleCell u={u} self={self} /></td>
                        <td className={table.td}>{u.isActive ? <Badge tone="green">Active</Badge> : <Badge>Deactivated</Badge>}</td>
                        <td className={`${table.td} text-right`}>
                          {!self && <Button size="sm" loading={toggle.isPending && toggle.variables?.userId === u.userId} onClick={() => toggle.mutate(u)}>{u.isActive ? 'Deactivate' : 'Reactivate'}</Button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {toggle.isError && <div className="mt-3"><ErrorAlert error={toggle.error} /></div>}
      <p className="mt-3 text-[12px] text-zinc-500">Deactivating someone signs them out immediately. Their past bills and payments stay in the records.</p>
      <AddUserDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
