import { useState } from 'react';
import { KeyRound, UserPlus } from 'lucide-react';
import { api, useApi } from '../lib.js';
import { Badge, Button, ErrorText, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, useAction } from '../ui.jsx';
import { useAuth } from '../App.jsx';

export default function Users() {
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useApi('/users');
  const [editing, setEditing] = useState(null);
  const [changingOwn, setChangingOwn] = useState(false);
  const toggle = async (u) => {
    await api(`/users/${u._id}`, { method: 'PATCH', body: { isActive: !u.isActive } }).catch((e) => alert(e.message));
    reload();
  };
  return (
    <div>
      <PageHeader title="Staff & logins" subtitle="Who can sign in, and what they can see.">
        <Button variant="outline" icon={KeyRound} onClick={() => setChangingOwn(true)}>Change my password</Button>
        <Button icon={UserPlus} onClick={() => setEditing({})}>Add user</Button>
      </PageHeader>
      <ErrorText>{error}</ErrorText>
      {loading && !data ? <Loading /> : (
        <Table head={['Name', 'Username', 'Role', 'Status', '']}>
          {data?.map((u) => (
            <tr key={u._id}>
              <Td className="font-medium">{u.name}</Td>
              <Td>{u.username}</Td>
              <Td><Badge tone={u.role === 'ADMIN' ? 'gold' : 'green'}>{u.role === 'ADMIN' ? 'Admin' : 'Sales operator'}</Badge></Td>
              <Td>{u.isActive ? 'Active' : <Badge tone="red">Disabled</Badge>}</Td>
              <Td className="space-x-3 whitespace-nowrap text-sm">
                <button type="button" className="text-brand-700 underline" onClick={() => setEditing(u)}>Edit / reset password</button>
                {u._id !== me._id && <button type="button" className="text-stone-600 underline" onClick={() => toggle(u)}>{u.isActive ? 'Disable' : 'Enable'}</button>}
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
  const [form, setForm] = useState({ name: user.name || '', username: user.username || '', role: user.role || 'SALES', password: '' });
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { name: form.name, username: form.username, role: form.role };
      if (form.password) body.password = form.password;
      if (user._id) await api(`/users/${user._id}`, { method: 'PATCH', body });
      else await api('/users', { method: 'POST', body: { ...body, password: form.password } });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={user._id ? `Edit ${user.name}` : 'Add user'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
        <Field label="Username (mobile number)"><Input inputMode="tel" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required minLength={3} /></Field>
        <Field label="Role">
          <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="SALES">Sales operator (Quick Sale only)</option>
            <option value="ADMIN">Admin (full access)</option>
          </Select>
        </Field>
        <Field label={user._id ? 'New password (leave blank to keep)' : 'Password'}>
          <Input type="text" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!user._id} minLength={6} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save'}</Button>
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
