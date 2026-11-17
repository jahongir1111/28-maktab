import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { Button, Field, Modal, errorText } from './ui';
import { api, qs } from '../lib/api';
import { useClasses } from '../lib/queries';
import { useToast } from '../lib/toast';

/** Columns the server can put into the list (passwords are never among them). */
const COLUMNS = [
  ['lastName', 'Familiya'],
  ['firstName', 'Ism'],
  ['middleName', 'Otasining ismi'],
  ['fullName', 'F.I.Sh. (to‘liq)'],
  ['className', 'Sinf'],
  ['groups', 'Guruh'],
  ['login', 'Login'],
  ['phone', 'Telefon'],
  ['parents', 'Ota-ona (ism, telefon)'],
  ['status', 'Holat (faol / o‘chirilgan)'],
  ['verified', 'Tasdiqlangan'],
  ['lastLogin', 'Oxirgi kirish'],
];
const DEFAULT = ['lastName', 'firstName', 'className', 'groups', 'login'];

/**
 * «O‘quvchilar ro‘yxati (PDF)»: everyone, a class, a group or a search, with the chosen columns.
 * The file is made on the server from the database — nothing on this page is printed as-is.
 */
export function StudentExportModal({ initial, onClose }) {
  const toast = useToast();
  const classes = useClasses();
  const [f, setF] = useState({ classId: initial.classId ?? '', groupId: '', q: initial.q ?? '', inactive: false });
  const [cols, setCols] = useState(DEFAULT);
  const groups = useQuery({ queryKey: ['class-groups', f.classId], queryFn: () => api.get(`/api/admin/classes/${f.classId}/groups`), enabled: Boolean(f.classId) });
  const download = useMutation({
    mutationFn: async () => {
      const url = `/api/admin/students/export.pdf${qs({ classId: f.classId || undefined, groupId: f.groupId || undefined, q: f.q.trim() || undefined, inactive: f.inactive ? '1' : undefined, columns: cols.join(',') })}`;
      const res = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/pdf' } });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? 'Ro‘yxatni tayyorlab bo‘lmadi');
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'oquvchilar.pdf';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      return name;
    },
    onSuccess: (name) => toast(`«${name}» yuklab olindi`),
  });
  const toggle = (key) => setCols((c) => (c.includes(key) ? c.filter((x) => x !== key) : [...COLUMNS.map(([k]) => k).filter((k) => c.includes(k) || k === key)]));
  return (
    <Modal
      title="O‘quvchilar ro‘yxati (PDF)"
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Yopish</Button>
          <Button variant="primary" icon={<FileDown size={18} />} loading={download.isPending} disabled={cols.length === 0} onClick={() => download.mutate()}>
            PDF yuklab olish
          </Button>
        </>
      }
    >
      {download.error && (
        <div className="alert alert-error" role="alert">
          {errorText(download.error)}
        </div>
      )}
      <div className="form-grid cols-2">
        <Field label="Sinf" htmlFor="ex-class">
          <select id="ex-class" className="select" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value, groupId: '' })}>
            <option value="">Barcha sinflar</option>
            {classes.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Guruh" htmlFor="ex-group" hint={f.classId ? undefined : 'Avval sinfni tanlang'}>
          <select id="ex-group" className="select" value={f.groupId} disabled={!f.classId || !groups.data?.items.length} onChange={(e) => setF({ ...f, groupId: e.target.value })}>
            <option value="">Butun sinf</option>
            {groups.data?.items.map((g) => (
              <option key={g.id} value={g.id}>
                {groups.data.divisions.length > 1 ? `${g.division}: ${g.name}` : g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Qidiruv (ixtiyoriy)" htmlFor="ex-q" hint="Ism yoki login bo‘yicha">
          <input id="ex-q" className="input" value={f.q} maxLength={100} onChange={(e) => setF({ ...f, q: e.target.value })} />
        </Field>
        <label className="row" style={{ cursor: 'pointer', alignSelf: 'end', minHeight: 44 }}>
          <input type="checkbox" checked={f.inactive} onChange={(e) => setF({ ...f, inactive: e.target.checked })} style={{ width: 20, height: 20 }} />
          <span className="small">O‘chirilgan (faol bo‘lmagan) o‘quvchilar ham</span>
        </label>
      </div>
      <fieldset className="export-cols">
        <legend className="label">Ustunlar</legend>
        {COLUMNS.map(([key, label]) => (
          <label key={key} className="member">
            <input type="checkbox" checked={cols.includes(key)} onChange={() => toggle(key)} />
            <span className="member-name">{label}</span>
          </label>
        ))}
      </fieldset>
      <p className="tiny muted">
        Ro‘yxat maktab nomi, sana va sahifa raqamlari bilan tayyorlanadi. Parollar va kirish kodlari hech qachon eksport qilinmaydi; har bir eksport audit jurnaliga yoziladi.
      </p>
    </Modal>
  );
}
