import { useState } from 'react';
import { KeyRound, Pencil, UserPlus } from 'lucide-react';
import { api, useApi } from '../lib.js';
import { Badge, Button, ErrorState, ErrorText, Field, Input, Modal, PageHeader, Select, Table, TableSkeleton, Td, useAction, useConfirm, useToast } from '../ui.jsx';
import { useAuth, useShop } from '../App.jsx';

export default function Users() {
  const { user: me } = useAuth();
  const { name: shopName } = useShop();
  const { data, error, loading, reload } = useApi('/users');
  const [editing, setEditing] = useState(null);
  const [changingOwn, setChangingOwn] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const toggle = async (u) => {
    if (u.isActive && !(await confirm({
      title: `Disable ${u.name}?`, body: `${u.username} will be signed out and cannot log in until you enable the account again. Their past sales stay as they are.`,
      confirmLabel: 'Disable login', danger: true,
    }))) return;
    try {
      await api(`/users/${u._id}`, { method: 'PATCH', body: { isActive: !u.isActive } });
      toast(u.isActive ? `${u.name} can no longer sign in` : `${u.name} can sign in again`);
    } catch (e) { toast(e.message, 'error'); }
    reload();
  };
  return (
    <div>
      <PageHeader title="Staff & logins" subtitle="Who can sign in, and what they can see.">
        <Button variant="outline" icon={KeyRound} onClick={() => setChangingOwn(true)}>Change my password</Button>
        <Button icon={UserPlus} onClick={() => setEditing({})}>Add user</Button>
      </PageHeader>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton rows={2} cols={4} /> : (
        <Table head={['Name', 'Mobile / username', 'Role', 'Works at', 'Status', '']}>
          {data?.map((u) => (
            <tr key={u._id}>
              <Td className="whitespace-nowrap font-medium">{u.name}{u._id === me._id && <span className="ml-2 text-xs font-normal text-stone-500">(you)</span>}</Td>
              <Td className="whitespace-nowrap text-stone-600">{u.username}</Td>
              <Td className="whitespace-nowrap"><Badge tone={u.role === 'ADMIN' ? 'gold' : 'green'}>{u.role === 'ADMIN' ? 'Admin, full access' : 'Sales, Quick Sale only'}</Badge></Td>
              <Td className="whitespace-nowrap text-xs text-stone-600">{u.defaultShop ? shopName(u.defaultShop) : '—'}</Td>
              <Td>{u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>}</Td>
              <Td className="whitespace-nowrap text-right">
                <div className="inline-flex gap-1">
                  <Button variant="ghost" icon={Pencil} onClick={() => setEditing(u)}>Edit</Button>
                  {u._id !== me._id && <Button variant={u.isActive ? 'dangerGhost' : 'outline'} onClick={() => toggle(u)}>{u.isActive ? 'Disable' : 'Enable'}</Button>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {editing && <UserModal user={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {changingOwn && <ChangePasswordModal onClose={() => setChangingOwn(false)} />}
    </div>
  );
}

function UserModal({ user, onClose, onDone }) {
  const { shops } = useShop();
  const [form, setForm] = useState({ name: user.name || '', username: user.username || '', role: user.role || 'SALES', defaultShop: user.defaultShop || '', password: '' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { name: form.name, username: form.username, role: form.role, defaultShop: form.defaultShop || null };
      if (form.password) body.password = form.password;
      if (user._id) await api(`/users/${user._id}`, { method: 'PATCH', body });
      else await api('/users', { method: 'POST', body: { ...body, password: form.password } });
      toast(user._id ? (form.password ? `${form.name} saved; new password is set` : `${form.name} saved`) : `${form.name} can now sign in`);
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={user._id ? `Edit ${user.name}` : 'Add user'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
        <Field label="Mobile number" required hint="Used to sign in"><Input inputMode="tel" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required minLength={3} /></Field>
        <Field label="Role">
          <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="SALES">Sales operator (Quick Sale only)</option>
            <option value="ADMIN">Admin (full access)</option>
          </Select>
        </Field>
        <Field label="Works at" hint="The shop the app opens on for this login. They can still switch.">
          <Select value={form.defaultShop} onChange={(e) => setForm({ ...form, defaultShop: e.target.value })}>
            <option value="">{form.role === 'ADMIN' ? 'Both shops' : 'Not set (first shop)'}</option>
            {shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label={user._id ? 'New password' : 'Password'} required={!user._id} hint={user._id ? 'Leave blank to keep the current password. At least 6 characters.' : 'At least 6 characters. Share it with them in person.'}>
          <Input type="text" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!user._id} minLength={6} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : user._id ? 'Save changes' : 'Add user'}</Button>
      </form>
    </Modal>
  );
}

export function ChangePasswordModal({ onClose }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Modal title="Change my password" onClose={onClose}>
      {done ? <div className="space-y-3"><p>Password changed.</p><Button onClick={onClose}>Close</Button></div> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/auth/password', { method: 'POST', body: form }); setDone(true); }); }}>
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required /></Field>
          <Field label="New password (6+ characters)"><Input type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required minLength={6} /></Field>
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Change password'}</Button>
        </form>
      )}
    </Modal>
  );
}
