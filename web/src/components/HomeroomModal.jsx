import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { School, UserCheck, UserMinus } from 'lucide-react';
import { Async, Button, Field, Modal, errorText } from './ui';
import { api } from '../lib/api';
import { useClasses } from '../lib/queries';
import { useToast } from '../lib/toast';

/**
 * «Sinf rahbari» from the teacher's card («Foydalanuvchilar» → the teacher): the classes this teacher leads,
 * and making them the homeroom teacher of a class. A class that already has one is never taken over
 * silently — the card says who leads it and the button becomes «Almashtirish»; both teachers are told on the
 * website, in the app and on Telegram (services/homeroom.ts). The server checks everything again.
 */
export function HomeroomModal({ teacher, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const card = useQuery({ queryKey: ['teacher-homeroom', teacher.id], queryFn: () => api.get(`/api/admin/teachers/${teacher.id}/homeroom`) });
  const classes = useClasses();
  const [classId, setClassId] = useState('');
  const [releasing, setReleasing] = useState(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['teacher-homeroom', teacher.id] });
    void qc.invalidateQueries({ queryKey: ['classes'] });
    void qc.invalidateQueries({ queryKey: ['users'] });
  };
  const led = new Set((card.data?.classes ?? []).map((c) => c.id));
  const options = (classes.data ?? []).filter((c) => !led.has(c.id));
  const chosen = options.find((c) => c.id === classId);
  const takenBy = chosen?.homeroomTeacherId ? (chosen.homeroomTeacherName ?? 'boshqa o‘qituvchi') : null;
  const active = card.data?.teacher.isActive ?? teacher.isActive;

  const assign = useMutation({
    mutationFn: () => api.post(`/api/admin/teachers/${teacher.id}/homeroom`, { classId, replace: Boolean(takenBy) }),
    onSuccess: (d) => {
      refresh();
      setClassId('');
      toast(d.changed ? `${teacher.fullName} endi ${d.class.name} sinf rahbari` : `${teacher.fullName} allaqachon ${d.class.name} sinf rahbari`);
    },
    // Someone else chose a homeroom teacher for this class meanwhile: the list shows who, the button asks to confirm.
    onError: (e) => {
      if (e.code === 'homeroom_taken') void qc.invalidateQueries({ queryKey: ['classes'] });
    },
  });
  const release = useMutation({
    mutationFn: (cid) => api.del(`/api/admin/teachers/${teacher.id}/homeroom/${cid}`),
    onSuccess: (d) => {
      refresh();
      setReleasing(null);
      toast(`${teacher.fullName} ${d.class.name} sinfi rahbarligidan ozod qilindi`);
    },
  });

  return (
    <Modal title="Sinf rahbari" onClose={onClose} footer={<Button onClick={onClose}>Yopish</Button>}>
      <p className="small muted">
        <strong style={{ color: 'var(--ink)' }}>{teacher.fullName}</strong> · O‘qituvchi · <span className="num">{teacher.login}</span>
      </p>
      {(assign.error || release.error) && (
        <div className="alert alert-error" role="alert">
          {errorText(assign.error ?? release.error)}
        </div>
      )}

      <div className="stack" style={{ gap: 8 }}>
        <span className="label">Rahbarlik qilayotgan sinflari</span>
        <Async q={card} skeleton={<p className="small muted">Yuklanmoqda…</p>}>
          {(d) =>
            d.classes.length === 0 ? (
              <p className="small muted" data-testid="homeroom-none">
                Hali hech bir sinfning sinf rahbari emas.
              </p>
            ) : (
              <ul className="lesson-list" data-testid="homeroom-led">
                {d.classes.map((c) => (
                  <li key={c.id} className="lesson" style={{ flexWrap: 'wrap' }}>
                    <School size={18} aria-hidden />
                    <div className="lesson-body" style={{ flex: 1 }}>
                      <strong>{c.name} sinfi</strong>
                      <span className="tiny muted">{c.studentCount} ta o‘quvchi</span>
                    </div>
                    {releasing === c.id ? (
                      <span className="row" style={{ gap: 6 }}>
                        <Button size="sm" variant="danger" loading={release.isPending} onClick={() => release.mutate(c.id)}>
                          Ha, ozod qilish
                        </Button>
                        <Button size="sm" onClick={() => setReleasing(null)}>
                          Yo‘q
                        </Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="ghost" icon={<UserMinus size={15} />} onClick={() => setReleasing(c.id)} aria-label={`${c.name} sinfi rahbarligidan ozod qilish`}>
                        Ozod qilish
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Async>
      </div>

      <hr className="divider" />

      {!active ? (
        <div className="alert alert-gold small">Bu hisob faol emas. Sinf rahbari qilish uchun avval «Tahrirlash» → «Hisob faol» belgisini qo‘ying.</div>
      ) : classes.data?.length === 0 ? (
        <div className="alert alert-gold small">
          Hali sinflar yo‘q. Avval <Link to="/app/classes">«Sinflar»</Link> bo‘limida sinf yarating.
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <Field label="Sinfga biriktirish" htmlFor="hr-class" hint="Tanlangan sinfga shu o‘qituvchi sinf rahbari bo‘ladi">
            <select
              id="hr-class"
              className="select"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                assign.reset();
              }}
              disabled={classes.isLoading}
            >
              <option value="">— Sinfni tanlang —</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.homeroomTeacherName ? `sinf rahbari: ${c.homeroomTeacherName}` : 'sinf rahbari yo‘q'}
                </option>
              ))}
            </select>
          </Field>
          {takenBy && (
            <div className="alert alert-gold small" role="status">
              {chosen.name} sinfining sinf rahbari hozir — <strong>{takenBy}</strong>. Almashtirsangiz, u bu vazifadan ozod qilinadi va ikkalasiga xabar boradi.
            </div>
          )}
          <div className="row">
            <Button variant="primary" icon={<UserCheck size={16} />} loading={assign.isPending} disabled={!classId} onClick={() => assign.mutate()}>
              {takenBy ? 'Almashtirish' : 'Sinf rahbari qilish'}
            </Button>
          </div>
        </div>
      )}
      <p className="tiny muted">
        O‘qituvchiga sayt, ilova va Telegram orqali xabar boradi. Sinf rahbari o‘z sinfining hisobotini, ota-onalar majlisini va «Hududdan chiqishlar»ni (HA / YO‘Q) ko‘radi.
      </p>
    </Modal>
  );
}
