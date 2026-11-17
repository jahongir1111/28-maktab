import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Layers, Pencil, Plus, Split, Trash2, Users } from 'lucide-react';
import { Async, Button, Empty, Field, ListSkeleton, Modal, errorText } from './ui';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';

const DEFAULT_DIVISION = 'Asosiy';

/**
 * Groups of one class («1-guruh», «2-guruh»…) in divisions («Asosiy», «Texnologiya»…). A student
 * is in at most one group per division; moving someone from another group of the division is
 * confirmed first — nothing is moved silently. Groups of different divisions never share a lesson
 * time (the server checks it).
 */
export function ClassGroupsModal({ cls, onClose }) {
  const qc = useQueryClient();
  const key = ['class-groups', cls.id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/api/admin/classes/${cls.id}/groups`) });
  // A division the director just named exists only here until its first group is created.
  const [drafts, setDrafts] = useState([]);
  const [division, setDivision] = useState(null);
  const [addingDivision, setAddingDivision] = useState(false);
  const [renamingDivision, setRenamingDivision] = useState(false);
  // A draft division is dropped once the server has it (so a later rename does not bring it back).
  useEffect(() => {
    const known = q.data?.divisions;
    if (known) setDrafts((xs) => xs.filter((x) => !known.some((k) => k.toLowerCase() === x.toLowerCase())));
  }, [q.data]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['classes'] });
    void qc.invalidateQueries({ queryKey: ['assignments'] });
  };
  const renameDivision = useMutation({
    mutationFn: ({ from, to }) => api.patch(`/api/admin/classes/${cls.id}/divisions`, { from, to }),
    onSuccess: (r) => {
      setDivision(r.to);
      setRenamingDivision(false);
      refresh();
    },
  });

  return (
    <Modal title={`${cls.name} — guruhlar`} onClose={onClose} wide footer={<Button onClick={onClose}>Yopish</Button>}>
      <p className="small muted">
        Guruh — sinfning alohida o‘qitiladigan qismi (chet tili, informatika…): guruh fanining darslari, vazifalari, baholari va davomati faqat shu guruh o‘quvchilariga tegishli.
      </p>
      <details className="small muted division-help">
        <summary>Bo‘linish nima?</summary>
        Sinfni bir necha xil bo‘lish mumkin: masalan, «Asosiy» (1-guruh, 2-guruh) va «Texnologiya» (o‘g‘il bolalar, qiz bolalar). O‘quvchi har bir bo‘linishda bitta guruhda bo‘ladi; turli bo‘linish
        guruhlari bir vaqtda dars o‘tmaydi (o‘quvchi ikkala guruhda bo‘lishi mumkin).
      </details>
      <Async q={q} skeleton={<ListSkeleton rows={4} />}>
        {(d) => {
          const known = d.divisions.length ? d.divisions : [DEFAULT_DIVISION];
          const divisions = [...known, ...drafts.filter((x) => !known.some((k) => k.toLowerCase() === x.toLowerCase()))];
          // Case-insensitive: the server stores «texnologiya» as «Texnologiya».
          const active = divisions.find((dv) => dv.toLowerCase() === (division ?? '').toLowerCase()) ?? divisions[0];
          const saved = d.divisions.includes(active);
          return (
            <div className="stack">
              <div className="division-bar">
                <div className="group-tabs" role="tablist" aria-label="Bo‘linishlar">
                  {divisions.map((dv) => (
                    <button key={dv} type="button" role="tab" aria-selected={dv === active} className="group-tab division-tab" onClick={() => setDivision(dv)}>
                      <strong>
                        <Layers size={14} aria-hidden /> {dv}
                      </strong>
                      <span className="tiny muted">{d.items.filter((g) => g.division === dv).length ? `${d.items.filter((g) => g.division === dv).length} guruh` : 'guruh yo‘q'}</span>
                    </button>
                  ))}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {saved && !renamingDivision && (
                    <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => setRenamingDivision(true)}>
                      Bo‘linish nomi
                    </Button>
                  )}
                  {!addingDivision && (
                    <Button size="sm" icon={<Plus size={15} />} onClick={() => setAddingDivision(true)}>
                      Bo‘linish qo‘shish
                    </Button>
                  )}
                </div>
              </div>
              {renameDivision.error && (
                <div className="alert alert-error" role="alert">
                  {errorText(renameDivision.error)}
                </div>
              )}
              {renamingDivision && (
                <NameForm
                  label="Bo‘linish nomi"
                  initial={active}
                  maxLength={40}
                  loading={renameDivision.isPending}
                  onCancel={() => setRenamingDivision(false)}
                  onSave={(to) => renameDivision.mutate({ from: active, to })}
                />
              )}
              {addingDivision && (
                <NameForm
                  label="Yangi bo‘linish nomi"
                  hint="Masalan: Texnologiya — keyin uning guruhlarini yarating"
                  initial=""
                  maxLength={40}
                  submitText="Qo‘shish"
                  onCancel={() => setAddingDivision(false)}
                  onSave={(name) => {
                    setDrafts((xs) => [...xs, name]);
                    setDivision(name);
                    setAddingDivision(false);
                  }}
                />
              )}
              <DivisionPanel key={active} cls={cls} division={active} divisions={divisions} groups={d.items.filter((g) => g.division === active)} students={d.students} onChanged={refresh} />
            </div>
          );
        }}
      </Async>
    </Modal>
  );
}

/** Small inline form for a name (division or group). */
function NameForm({ label, hint, initial, maxLength, loading, submitText = 'Saqlash', onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  // The form opens after a button press: move the keyboard focus into it.
  const input = useRef(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="row"
      style={{ alignItems: 'flex-end' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSave(value.trim());
      }}
    >
      <Field label={label} htmlFor="name-form" hint={hint}>
        <input id="name-form" className="input" value={value} onChange={(e) => setValue(e.target.value)} maxLength={maxLength} autoComplete="off" ref={input} />
      </Field>
      <Button type="submit" size="sm" variant="primary" loading={loading} disabled={!value.trim()} style={{ marginBottom: 6 }}>
        {submitText}
      </Button>
      <Button size="sm" onClick={onCancel} style={{ marginBottom: 6 }}>
        Bekor
      </Button>
    </form>
  );
}

/** One division: its groups as tabs, the chosen group's members, and adding groups. */
function DivisionPanel({ cls, division, divisions, groups, students, onChanged }) {
  const toast = useToast();
  const [active, setActive] = useState(null);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState(false);
  const current = groups.find((g) => g.id === active) ?? groups[0] ?? null;

  const split = useMutation({
    mutationFn: (parts) => api.post(`/api/admin/classes/${cls.id}/groups/split`, { parts, division }),
    onSuccess: (r, parts) => {
      toast(`${cls.name} ${parts} guruhga bo‘lindi («${division}») — ro‘yxatni tekshirib, kerak bo‘lsa o‘zgartiring`);
      setActive(r.items[0]?.id ?? null);
      onChanged();
    },
  });
  const create = useMutation({
    mutationFn: () => api.post(`/api/admin/classes/${cls.id}/groups`, { name: newName.trim(), division }),
    onSuccess: (r) => {
      toast(`«${r.item.name}» qo‘shildi`);
      setNewName('');
      setActive(r.item.id);
      onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: (g) => api.del(`/api/admin/groups/${g.id}`),
    onSuccess: (_r, g) => {
      toast(`«${g.name}» o‘chirildi`);
      setActive(null);
      onChanged();
    },
  });
  const update = useMutation({
    mutationFn: ({ g, body }) => api.patch(`/api/admin/groups/${g.id}`, body),
    onSuccess: (_r, { g, body }) => {
      setEditing(false);
      if (body.division && body.division !== g.division) toast(`«${g.name}» «${body.division}» bo‘linishiga o‘tkazildi`);
      onChanged();
    },
  });
  const error = split.error ?? create.error ?? remove.error ?? update.error;

  return (
    <div className="stack">
      {error && (
        <div className="alert alert-error" role="alert">
          {errorText(error)}
        </div>
      )}
      {groups.length === 0 ? (
        <Empty
          icon={<Users size={26} />}
          title={`«${division}» bo‘linishida guruhlar yo‘q`}
          text={students.length ? `Sinfni ro‘yxat bo‘yicha teng bo‘lish (${students.length} o‘quvchi) yoki guruhlarni pastda o‘zingiz yaratish mumkin.` : 'Avval sinfga o‘quvchilarni qo‘shing.'}
          action={
            <div className="row" style={{ justifyContent: 'center' }}>
              {[2, 3].map((n) => (
                <Button key={n} icon={<Split size={16} />} loading={split.isPending && split.variables === n} disabled={students.length < n} onClick={() => split.mutate(n)}>
                  {n} guruhga bo‘lish
                </Button>
              ))}
            </div>
          }
        />
      ) : (
        <>
          <div className="group-tabs" role="tablist" aria-label={`«${division}» guruhlari`}>
            {groups.map((g) => (
              <button key={g.id} type="button" role="tab" aria-selected={current?.id === g.id} className="group-tab" onClick={() => setActive(g.id)}>
                <strong>{g.name}</strong>
                <span className="tiny muted">
                  {g.memberCount} o‘quvchi{g.assignmentCount ? ` · ${g.assignmentCount} fan` : ''}
                </span>
              </button>
            ))}
          </div>
          {current && (
            <div className="group-head">
              {editing ? (
                <GroupEditForm group={current} divisions={divisions} loading={update.isPending} onCancel={() => setEditing(false)} onSave={(body) => update.mutate({ g: current, body })} />
              ) : (
                <div className="row">
                  <Button size="sm" icon={<Pencil size={15} />} onClick={() => setEditing(true)}>
                    Nomini o‘zgartirish
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={15} />}
                    loading={remove.isPending}
                    onClick={() => remove.mutate(current)}
                    title={current.assignmentCount ? 'Bu guruhga fan biriktirilgan — o‘chirilmaydi' : undefined}
                  >
                    O‘chirish
                  </Button>
                </div>
              )}
            </div>
          )}
          {current && <GroupMembers key={current.id} group={current} students={students} onSaved={onChanged} />}
        </>
      )}
      <form
        className="row"
        style={{ alignItems: 'flex-end' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (newName.trim()) create.mutate();
        }}
      >
        <Field label="Yangi guruh" htmlFor="g-new" hint={division === DEFAULT_DIVISION ? 'Masalan: 3-guruh' : `«${division}» bo‘linishiga, masalan: O‘g‘il bolalar`}>
          <input id="g-new" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} autoComplete="off" />
        </Field>
        <Button type="submit" icon={<Plus size={16} />} loading={create.isPending} disabled={!newName.trim()} style={{ marginBottom: 6 }}>
          Qo‘shish
        </Button>
      </form>
    </div>
  );
}

/** Rename a group and/or move it to another division (the server checks members and lesson times). */
function GroupEditForm({ group, divisions, loading, onSave, onCancel }) {
  const [name, setName] = useState(group.name);
  const [division, setDivision] = useState(group.division);
  const changed = name.trim() !== group.name || division !== group.division;
  return (
    <form
      className="row"
      style={{ alignItems: 'flex-end' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!changed || !name.trim()) return;
        onSave({ ...(name.trim() !== group.name ? { name: name.trim() } : {}), ...(division !== group.division ? { division } : {}) });
      }}
    >
      <Field label="Guruh nomi" htmlFor="g-name">
        <input id="g-name" name="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} style={{ maxWidth: 220 }} />
      </Field>
      {divisions.length > 1 && (
        <Field label="Bo‘linishi" htmlFor="g-div">
          <select id="g-div" className="select" value={division} onChange={(e) => setDivision(e.target.value)}>
            {divisions.map((dv) => (
              <option key={dv} value={dv}>
                {dv}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Button type="submit" size="sm" variant="primary" loading={loading} disabled={!changed || !name.trim()} style={{ marginBottom: 6 }}>
        Saqlash
      </Button>
      <Button size="sm" onClick={onCancel} style={{ marginBottom: 6 }}>
        Bekor
      </Button>
    </form>
  );
}

/** Checklist of the class's students for one group; students of another group of the division are moved only after confirmation. */
function GroupMembers({ group, students, onSaved }) {
  const toast = useToast();
  // Each student's group in this group's division (other divisions are independent).
  const inDivision = useMemo(() => new Map(students.map((s) => [s.id, s.groups.find((g) => g.division === group.division) ?? null])), [students, group.division]);
  const initial = useMemo(() => new Set(students.filter((s) => inDivision.get(s.id)?.id === group.id).map((s) => s.id)), [students, inDivision, group.id]);
  const [picked, setPicked] = useState(initial);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => setPicked(initial), [initial]);
  const moving = students.filter((s) => picked.has(s.id) && inDivision.get(s.id) && inDivision.get(s.id).id !== group.id);
  const changed = picked.size !== initial.size || [...picked].some((id) => !initial.has(id));
  const save = useMutation({
    mutationFn: (move) => api.put(`/api/admin/groups/${group.id}/members`, { studentIds: [...picked], move }),
    onSuccess: (r) => {
      const c = r.change;
      toast(`«${group.name}»: ${c.added.length} qo‘shildi, ${c.moved.length} o‘tkazildi, ${c.removed.length} chiqarildi`);
      setConfirm(null);
      onSaved();
    },
  });
  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="stack" style={{ gap: 10 }}>
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      {students.length === 0 ? (
        <p className="muted small">Sinfda o‘quvchilar yo‘q.</p>
      ) : (
        <ul className="member-list" aria-label={`${group.name} a’zolari`}>
          {students.map((s) => {
            const mine = inDivision.get(s.id);
            const elsewhere = mine && mine.id !== group.id;
            return (
              <li key={s.id}>
                <label className="member">
                  <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} />
                  <span className="member-name">{s.fullName}</span>
                  {elsewhere ? (
                    <span className={`badge ${picked.has(s.id) ? 'badge-orange' : ''}`}>{picked.has(s.id) ? `${mine.name} → ${group.name}` : mine.name}</span>
                  ) : !mine ? (
                    <span className="tiny muted">guruhsiz</span>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {confirm ? (
        <div className="alert alert-gold" role="alertdialog" aria-label="O‘tkazishni tasdiqlash">
          <div className="stack" style={{ gap: 8 }}>
            <span>
              Boshqa guruhdan o‘tkaziladi: <strong>{moving.map((s) => `${s.fullName} (${inDivision.get(s.id)?.name})`).join(', ')}</strong>. Ularning eski guruhdagi baholari va vazifalari saqlanib
              qoladi.
            </span>
            <div className="row">
              <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate(true)}>
                Ha, o‘tkazish
              </Button>
              <Button size="sm" onClick={() => setConfirm(null)}>
                Bekor qilish
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="row-between">
          <span className="tiny muted">
            Belgilangan: {picked.size} / {students.length}
          </span>
          <Button variant="primary" icon={<Check size={16} />} disabled={!changed} loading={save.isPending} onClick={() => (moving.length ? setConfirm(true) : save.mutate(false))}>
            Saqlash
          </Button>
        </div>
      )}
    </div>
  );
}
